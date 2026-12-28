import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./components/design-system/system.css";
import "./components/design-system/motion/motion.css";

export const metadata: Metadata = {
  title: "Aurels Community",
  description: "Self-hosted authorization for agent actions.",
  icons: { icon: "/favicon.svg" },
  robots: { index: false, follow: false },
};

const theme = `try {
  const light = localStorage.getItem("aurel-theme") === "light";
  document.documentElement.classList.toggle("aurel-light", light);
  document.documentElement.style.colorScheme = light ? "light" : "dark";
} catch {}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
    <body className="aurel-bg antialiased">{children}</body>
  </html>;
}
