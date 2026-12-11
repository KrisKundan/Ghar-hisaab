import type { Metadata, Viewport } from "next";
import "react-day-picker/style.css";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: { default: "Ghar Hisab – House Construction Expenses", template: "%s · Ghar Hisab" },
  description: "Track every rupee spent building your house.",
  applicationName: "Ghar Hisab",
  appleWebApp: { capable: true, title: "Ghar Hisab", statusBarStyle: "default" },
  manifest: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/manifest.webmanifest`,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fb" },
    { media: "(prefers-color-scheme: dark)", color: "#0f131b" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <body style={{ ["--font-sans" as string]: "Inter, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif" }}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
