import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DocWard — Calm Document Intelligence",
  description: "AI-powered invoice document processing, validation and search.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
