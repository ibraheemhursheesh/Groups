import type { Metadata } from "next";
import {
  Geist,
  Geist_Mono,
  Inter,
  IBM_Plex_Sans_Arabic,
} from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { AccountSwitcher } from "@/components/account-switcher";
import { RealtimeProvider } from "@/components/realtime-provider";
import { NotificationsProvider } from "@/app/lib/use-notifications";
import { AppShell } from "@/components/app-shell";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { Analytics } from "@vercel/analytics/next";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Applied only to post content detected as Arabic (see `.font-arabic` in
// globals.css). The latin subset is included so mixed Arabic/Latin posts keep
// consistent Latin glyphs from the same family.
const ibmPlexArabic = IBM_Plex_Sans_Arabic({
  variable: "--font-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Sign in · Groupss",
  description: "Sign in to Groupss with Google",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn("font-sans", inter.variable)}
      suppressHydrationWarning
    >
      <head>
        {/* Runs synchronously during HTML parsing, before first paint, so a
            dark-theme user never sees a flash of the light default. Mirrors the
            resolution in theme-toggle.tsx: explicit stored choice wins, else
            fall back to the OS preference. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("theme");if(t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}})()`,
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${ibmPlexArabic.variable} antialiased`}
      >
        {/* Mounted here so the one SSE connection is opened once and survives
            every client-side navigation, rather than reconnecting per route. */}
        <RealtimeProvider>
          {/* Theme toggle and account button, pinned to the top of the
              viewport on every page and out of the document flow. On mobile
              they sit in opposite corners; from `md` the side nav takes the
              left edge, so the toggle joins the account button on the right.
              The strip itself lets clicks through to the page under it.
              Notifications are in the bottom and side navs. */}
          <div className="pointer-events-none fixed inset-x-4 top-4 z-50 flex items-center gap-2">
            <div className="pointer-events-auto md:ml-auto">
              <ThemeToggle />
            </div>
            <div className="pointer-events-auto ml-auto md:ml-0">
              <AccountSwitcher />
            </div>
          </div>
          {/* One notification feed for the navs' badges and the
              notifications page, so they can never disagree. */}
          <NotificationsProvider>
            <ThemeProvider>
              <AppShell>{children}</AppShell>
            </ThemeProvider>
          </NotificationsProvider>
        </RealtimeProvider>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
