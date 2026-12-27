/* Origin: teknikpraktik/solosurvival@033a121 public/sw.js */
/* Animal Go service worker – enkel och försiktig.
 * - Cachar bara statiska filer (hashade /_next/static, ikoner, MapLibre-worker) så att appen startar snabbare.
 * - Sidor hämtas nätverk-först med reserv i cachen om nätet saknas en stund. Detta är INTE en offline-garanti.
 * - Kartrutor (OpenFreeMap, annan origin) rörs aldrig här. /version.json och /sw.js cachas aldrig.
 * - Ny version väntar tills spelaren väljer att uppdatera (SKIP_WAITING); aldrig mitt i en promenad.
 */
const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
// Cachenamnen följer produktnamnet. Cacher med andra namn (äldre versioner) raderas vid aktivering.
// Bara cacher för filer från servern raderas; spelarens data ligger i IndexedDB och rörs inte.
const STATIC = "animal-go-static-v3";
const PAGES = "animal-go-pages-" + VERSION;
// Den visuella identiteten (2026-12-27). Filerna har egna, nya namn, så att den statiska cachen (djurbilder, ljud och röst som ska finnas
// utan nät) kan behållas när en äldre installation uppdateras.
const IDENTITY = ["/fonts/fraunces-soft-latin-1.woff2", "/fonts/nunito-sans-latin-1.woff2", "/brand/hem-1.avif", "/brand/logotyp-1.webp", "/brand/fjall-1.webp"];
// Den tidigare identitetens filer tas bort ur cachen vid uppdateringen. Manifestet också: det pekar ut ikonerna och får inte vara gammalt.
const REPLACED = ["/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png", "/fonts/barlow-condensed-latin-700-normal.woff2", "/backgrounds/forest-path.webp", "/backgrounds/lake.webp"];

self.addEventListener("install", (event) => {
  // Ingen skipWaiting här: den nya versionen aktiveras först när appen ber om det.
  // Typsnitten, startsidans illustration och logotypen förcachas, så att de finns utan nät redan efter första besöket. Var för sig: en fil
  // som inte går att hämta ska inte stoppa de andra.
  event.waitUntil(caches.open(STATIC).then((c) => Promise.all(IDENTITY.map((u) => c.add(u).catch(() => undefined)))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) {
        if (k !== STATIC && k !== PAGES) await caches.delete(k);
      }
      const cache = await caches.open(STATIC);
      for (const u of REPLACED) await cache.delete(u, { ignoreSearch: true });
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/maplibre/") || url.pathname.startsWith("/animals/") || url.pathname.startsWith("/sounds/") || url.pathname.startsWith("/fishing/") || url.pathname.startsWith("/voice/") || url.pathname.startsWith("/fonts/") || url.pathname.startsWith("/brand/") || url.pathname === "/favicon.ico" || url.pathname === "/manifest.webmanifest";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/version.json" || url.pathname === "/sw.js") return;

  // Djurbildernas manifest (2026-12-27): nätet först, cachen bara utan nät, så att en ny version av en art (den ullhåriga noshörningen i
  // stället för mammuten) aldrig visas med gamla bilder. Sparas under adressen utan versionsparameter, så att cachen inte växer.
  if (url.pathname === "/animals/manifest.json") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC);
        try {
          const r = await fetch(req);
          if (r.ok) cache.put("/animals/manifest.json", r.clone());
          return r;
        } catch {
          return (await cache.match("/animals/manifest.json")) || Response.error();
        }
      })(),
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC);
        const hit = await cache.match(req);
        const hashed = url.pathname.startsWith("/_next/static/");
        if (hit && hashed) return hit; // innehållshashade filer ändras aldrig
        const net = fetch(req).then((r) => { if (r.ok) cache.put(req, r.clone()); return r; });
        if (hit) { event.waitUntil(net.catch(() => undefined)); return hit; }
        return net;
      })(),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(PAGES);
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 5000);
          const r = await fetch(req, { signal: ctrl.signal });
          clearTimeout(timer);
          if (r.ok) cache.put(req, r.clone());
          return r;
        } catch {
          return (await cache.match(req)) || (await cache.match("/")) || Response.error();
        }
      })(),
    );
  }
});
