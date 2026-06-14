import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "91 Poker — Çok Oyunculu Texas Hold'em",
    template: "%s | 91 Poker",
  },
  description: "Arkadaşlarınla gerçek zamanlı Texas Hold'em ve Omaha poker oyna. Ücretsiz, kayıt gerektirmez.",
  keywords: ["poker", "texas holdem", "omaha", "çok oyunculu", "online poker", "ücretsiz poker"],
  authors: [{ name: "91 Poker" }],
  creator: "91 Poker",
  publisher: "91 Poker",
  applicationName: "91 Poker",
  metadataBase: new URL("https://91poker.com"),
  openGraph: {
    type: "website",
    locale: "tr_TR",
    url: "https://91poker.com",
    siteName: "91 Poker",
    title: "91 Poker — Çok Oyunculu Texas Hold'em",
    description: "Arkadaşlarınla gerçek zamanlı Texas Hold'em ve Omaha poker oyna.",
    images: [{ url: "/logo.png", width: 512, height: 512, alt: "91 Poker" }],
  },
  twitter: {
    card: "summary",
    title: "91 Poker",
    description: "Çok Oyunculu Texas Hold'em Poker",
    images: ["/logo.png"],
  },
  manifest: "/manifest.json",
  icons: {
    icon: "/favicon.ico",
    apple: "/logo.png",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
};

export const viewport: Viewport = {
  themeColor: "#166328",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="tr"
      className={`${geistSans.variable} ${geistMono.variable} h-full`}
    >
      <body className="min-h-full bg-[#060d08] text-slate-200 antialiased">
        {children}
        <PwaInstallPrompt />
      </body>
    </html>
  );
}
