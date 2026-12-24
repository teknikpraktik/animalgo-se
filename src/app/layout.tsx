import type { Metadata, Viewport } from "next";
import "./globals.css";
import { BRAND } from "@/config/brand";
import { LangProvider } from "./_client/i18n";
import { ServiceWorker } from "./_client/ServiceWorker";
import { IosFit } from "./_client/IosFit";
import { SessionProvider } from "./_client/SessionProvider";

export const metadata: Metadata = {
  title: BRAND.title,
  description: BRAND.description,
  applicationName: BRAND.name,
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: "black-translucent" },
  openGraph: { type: "website", siteName: BRAND.name, title: BRAND.title, description: BRAND.description, locale: "sv_SE", alternateLocale: ["en_GB"], images: [{ url: "/icons/icon-512.png", width: 512, height: 512, alt: BRAND.name }] },
  twitter: { card: "summary", title: BRAND.title, description: BRAND.description, images: ["/icons/icon-512.png"] },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1f231c",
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
        {/* Logotypens typsnitt (självhostat, 22 kB) laddas tidigt så att logotypen inte byter form efter första ritningen. */}
        <link rel="preload" href="/fonts/barlow-condensed-latin-700-normal.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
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
