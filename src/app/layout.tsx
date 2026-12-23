import type { Metadata } from "next";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";

export const metadata: Metadata = {
  title: "Signal Desk",
  description: "Human-reviewed business lead discovery and research workspace.",
  icons: {
    icon: [{ url: "/single-desk-fav.png", type: "image/png" }],
  },
};

const themeInitialization = `(()=>{try{const theme=localStorage.getItem("signal-desk-theme")||"system";const dark=theme==="dark"||(theme==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=dark?"dark":"light";document.documentElement.style.colorScheme=dark?"dark":"light"}catch{}})()`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeInitialization }} /></head>
      <body>{children}<Analytics /></body>
    </html>
  );
}
