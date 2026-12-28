import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Sidebar from "@/components/layout/Sidebar";
import TopBar from "@/components/layout/TopBar";
import MobileNav from "@/components/layout/MobileNav";
import ThemeProvider from "@/components/layout/ThemeProvider";
import SessionProviderWrapper from "@/components/layout/SessionProviderWrapper";
import DriveSync from "@/components/layout/DriveSync";
import { LayoutProvider } from "@/components/layout/LayoutContext";
import { Analytics } from "@vercel/analytics/next";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FinView",
  description: "Personal finance hub — income, tax, retirement, investment",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#09090d" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){if(localStorage.getItem('fv_theme')!=='light')document.documentElement.classList.add('dark')})()`,
          }}
        />
      </head>
      <body className="h-full bg-bg text-fg flex flex-col">
        <SessionProviderWrapper>
          <DriveSync>
            <ThemeProvider>
              <LayoutProvider>
                <TopBar />
                <div className="flex flex-1 min-h-0 overflow-hidden">
                  <Sidebar />
                  <main className="flex-1 overflow-auto w-0">{children}</main>
                </div>
                <MobileNav />
              </LayoutProvider>
            </ThemeProvider>
          </DriveSync>
        </SessionProviderWrapper>
        <Analytics />
      </body>
    </html>
  );
}
