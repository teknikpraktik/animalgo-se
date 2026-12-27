import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { PALETTE } from "@/config/palette";
import { LangProvider } from "./_client/i18n";
import { ServiceWorker } from "./_client/ServiceWorker";
import { IosFit } from "./_client/IosFit";
import { SessionProvider } from "./_client/SessionProvider";

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: BRAND.title,
  description: BRAND.description,
  applicationName: BRAND.name,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [16, 32, 48, 192].map((n) => ({ url: `/icons/utter-1-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })),
    apple: { url: "/icons/utter-1-180.png", sizes: "180x180", type: "image/png" },
  },
  appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: "black-translucent" },
  openGraph: { type: "website", siteName: BRAND.name, title: BRAND.title, description: BRAND.description, locale: "sv_SE", alternateLocale: ["en_GB"], images: [{ url: "/brand/delning-1.jpg", width: 862, height: 452, alt: BRAND.name }] },
  twitter: { card: "summary_large_image", title: BRAND.title, description: BRAND.description, images: ["/brand/delning-1.jpg"] },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: PALETTE.blueberry,
  viewportFit: "cover",
};

const IOS_PWA_SCRIPT = `try{var n=navigator,s=(window.matchMedia&&matchMedia("(display-mode: standalone)").matches)||n.standalone===true,i=/iPad|iPhone|iPod/.test(n.userAgent)||(n.platform==="MacIntel"&&n.maxTouchPoints>1);if(s&&i)document.documentElement.classList.add("ios-pwa")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="sv" suppressHydrationWarning>
      <head>
        {/*
          iOS PWA (WebKit bug 301994): en installerad app på iPhone/iPad får klassen ios-pwa före första ritningen, så att globals.css kan
          låta body bära scrollningen (se html.ios-pwa där). Samma test som isIos() och isStandalone() i _client/install.ts. Android,
          desktop och vanlig webbläsare påverkas inte. Tas bort genom att ta bort detta skript och reglerna för html.ios-pwa.
        */}
        <script dangerouslySetInnerHTML={{ __html: IOS_PWA_SCRIPT }} />
        {/* Titelns och rubrikernas typsnitt (självhostat, 55 kB) laddas tidigt så att titeln inte byter form efter första ritningen. */}
        <link rel="preload" href="/fonts/fraunces-soft-latin-1.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <LangProvider>
          <SessionProvider>
            {children}
            <ServiceWorker />
            <IosFit />
          </SessionProvider>
        </LangProvider>
      </body>
    </html>
  );
}
