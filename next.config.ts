import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "sharp", "tesseract.js", "pdfjs-dist"],
};
export default nextConfig;
