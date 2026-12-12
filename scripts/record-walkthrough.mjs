/**
 * Record the walkthrough video from the real running app.
 *
 * Usage:
 *   npm run build && PORT=3100 npm run start   # in another terminal
 *   BASE_URL=http://127.0.0.1:3100 node scripts/record-walkthrough.mjs
 *
 * Drives headless Chrome over CDP (no extra dependencies), captures real UI
 * scenes (hero, capabilities, workspace, extracted data, validation,
 * semantic search, cross-verification), then assembles docs/walkthrough.mp4
 * (1280x720 H.264, caption overlays) with ffmpeg.
 * CHROME_BIN overrides the Chrome/Chromium binary path.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const PORT = 9223;
const OUT_DIR = path.join(process.cwd(), "screenshots", "walkthrough");
const VIDEO = path.join(process.cwd(), "docs", "walkthrough.mp4");
const FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";

const SCENES = [
  { file: "01-hero.png", caption: "DocWard - AI-Powered Document Intelligence", action: "window.scrollTo(0,0)" },
  { file: "02-capabilities.png", caption: "Extraction, validation and semantic search", action: "document.querySelector('#capabilities').scrollIntoView()" },
  { file: "03-workspace.png", caption: "Upload PDF, image, Excel and CSV documents", action: "document.querySelector('#workspace').scrollIntoView()" },
  {
    file: "04-extracted.png",
    caption: "Structured invoice data extracted automatically",
    action: `[...document.querySelectorAll('.doc')].find(b=>b.textContent.includes('invoice-001.pdf'))?.click();
             document.querySelector('.detail')?.scrollIntoView()`,
  },
  {
    file: "05-validation.png",
    caption: "Validation flags wrong totals for manual review",
    action: `[...document.querySelectorAll('.doc')].find(b=>b.textContent.includes('bad-total'))?.click();
             document.querySelector('.detail')?.scrollIntoView()`,
  },
  {
    file: "06-search.png",
    caption: "Semantic search: 'vendor bill amount payable'",
    action: `(() => {
               const input = document.querySelector('#search-q');
               const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
               setter.call(input, 'vendor bill amount payable');
               input.dispatchEvent(new Event('input', { bubbles: true }));
               const sel = document.querySelector('#search-mode');
               const selSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
               selSetter.call(sel, 'semantic');
               sel.dispatchEvent(new Event('change', { bubbles: true }));
               document.querySelector('#workspace').scrollIntoView();
               [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Search')?.click();
             })()`,
    waitMs: 2500,
  },
  {
    file: "07-cross-verify.png",
    caption: "Cross-verify PDF vs image: field-by-field report",
    action: `(() => {
               const pick = (sel, text) => {
                 const el = document.querySelector(sel);
                 const opt = [...el.options].find(o => o.textContent.includes(text));
                 if (!opt) return;
                 const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
                 setter.call(el, opt.value);
                 el.dispatchEvent(new Event('change', { bubbles: true }));
               };
               pick('#compare-left', 'invoice-001.pdf');
               pick('#compare-right', 'invoice-001.png');
               document.querySelector('#cross-verify').scrollIntoView();
               [...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Cross-verify')?.click();
             })()`,
    waitMs: 3000,
    after: "document.querySelector('#cross-verify').scrollIntoView()",
  },
  { file: "08-workspace-end.png", caption: "Corrections, reprocessing and audit history included", action: "document.querySelector('#workspace').scrollIntoView()" },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const home = process.env.HOME ?? "";
  const candidates = [
    `${home}/.cache/hyperframes/chrome/chrome-headless-shell/linux-158.0.8127.36/chrome-headless-shell-linux64/chrome-headless-shell`,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const c of candidates) {
    try {
      await fs.access(c);
      return c;
    } catch { /* next */ }
  }
  throw new Error("Chrome not found; set CHROME_BIN");
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const chrome = spawn(await findChrome(), [
    "--headless",
    "--no-sandbox",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,720",
    "about:blank",
  ], { stdio: "ignore" });
  try {
    let target;
    for (let i = 0; i < 50 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        target = list.find((t) => t.type === "page");
      } catch { /* not up yet */ }
      if (!target) await sleep(200);
    }
    if (!target) throw new Error("Chrome DevTools endpoint did not start");

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let nextId = 1;
    const pending = new Map();
    ws.onmessage = (msg) => {
      const data = JSON.parse(msg.data);
      if (data.id && pending.has(data.id)) {
        pending.get(data.id)(data);
        pending.delete(data.id);
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const id = nextId++;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => {
      const res = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.result?.exceptionDetails) {
        console.warn("evaluate warning:", JSON.stringify(res.result.exceptionDetails).slice(0, 300));
      }
      return res.result?.result?.value;
    };

    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
    });
    await send("Page.navigate", { url: BASE });
    await sleep(6000); // load + hero video/poster + document list
    // Optional: if the recording sandbox cannot reach the asset CDN, point
    // these at locally served copies of the same poster/icon stills.
    if (process.env.WALKTHROUGH_HERO_POSTER || process.env.WALKTHROUGH_ICON_STILL) {
      await evaluate(`(() => {
        const poster = ${JSON.stringify(process.env.WALKTHROUGH_HERO_POSTER ?? "")};
        const icon = ${JSON.stringify(process.env.WALKTHROUGH_ICON_STILL ?? "")};
        if (poster) document.querySelectorAll('.hero-video').forEach(v => { v.poster = poster; v.style.backgroundImage = 'url(' + poster + ')'; v.style.backgroundSize = 'cover'; });
        if (icon) document.querySelectorAll('.cap-icon').forEach(el => { el.style.backgroundImage = 'url(' + icon + ')'; });
      })()`);
      await sleep(1500);
    }

    for (const scene of SCENES) {
      await evaluate(scene.action);
      await sleep(scene.waitMs ?? 1200);
      if (scene.after) {
        await evaluate(scene.after);
        await sleep(800);
      }
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await fs.writeFile(
        path.join(OUT_DIR, scene.file),
        Buffer.from(shot.result.data, "base64"),
      );
      console.log("captured", scene.file);
    }
    ws.close();
  } finally {
    chrome.kill();
  }

  // Assemble captioned segments, then concat into the final MP4.
  const segDir = path.join(OUT_DIR, "segments");
  await fs.mkdir(segDir, { recursive: true });
  const listLines = [];
  for (let i = 0; i < SCENES.length; i++) {
    const scene = SCENES[i];
    const seg = path.join(segDir, `seg-${i}.mp4`);
    const caption = scene.caption.replace(/'/g, "\\'").replace(/:/g, "\\:");
    await execFileAsync("ffmpeg", [
      "-y", "-loop", "1", "-t", "4",
      "-i", path.join(OUT_DIR, scene.file),
      "-f", "lavfi", "-t", "4", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-vf",
      `scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,` +
        `drawbox=y=656:w=1280:h=64:color=0x100c20@0.88:t=fill,` +
        `drawtext=fontfile=${FONT}:text='${caption}':fontcolor=white:fontsize=27:x=(w-text_w)/2:y=674,` +
        `fade=t=in:st=0:d=0.4,fade=t=out:st=3.6:d=0.4,format=yuv420p`,
      "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "21",
      "-c:a", "aac", "-shortest", seg,
    ]);
    listLines.push(`file '${seg}'`);
  }
  const listFile = path.join(segDir, "list.txt");
  await fs.writeFile(listFile, listLines.join("\n"));
  await execFileAsync("ffmpeg", [
    "-y", "-f", "concat", "-safe", "0", "-i", listFile,
    "-c", "copy", VIDEO,
  ]);
  console.log("video written:", VIDEO);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
