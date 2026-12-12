import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Lockdown", template: "%s | Lockdown" },
  description: "Focus sessions that lock every device at once",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { themeColor: "#050b17" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
