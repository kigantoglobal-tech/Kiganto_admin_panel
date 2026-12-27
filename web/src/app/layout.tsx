import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist_Mono, Inter } from "next/font/google";
import { THEME_SCRIPT } from "@/components/layout/theme";
import { PushSessionGuard } from "@/components/notifications/PushSessionGuard";
import "./globals.css";

// Inter until the brand font is decided (docs/09 §1). TODO(Q-22)
const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Kiganto OS",
  description: "Internal admin panel of Kiganto Global",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  // A plain K until the brand assets come. TODO(Q-22)
  icons: { icon: "/favicon.ico", apple: "/icons/icon-192.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script sets the class before React hydrates (P1-T08).
    <html
      lang="en"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        {children}
        {/* Push never outlives the session, on any page (P1-T11, security M1). */}
        <Suspense fallback={null}>
          <PushSessionGuard />
        </Suspense>
      </body>
    </html>
  );
}
