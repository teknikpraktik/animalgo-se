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

self.addEventListener("install", (event) => {
  // Ingen skipWaiting här: den nya versionen aktiveras först när appen ber om det.
  // Logotypens typsnitt förcachas, så att det finns offline redan efter första besöket.
  event.waitUntil(caches.open(STATIC).then((c) => c.add("/fonts/barlow-condensed-latin-700-normal.woff2")).catch(() => undefined));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) {
        if (k !== STATIC && k !== PAGES) await caches.delete(k);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/maplibre/") || url.pathname.startsWith("/animals/") || url.pathname.startsWith("/sounds/") || url.pathname.startsWith("/fishing/") || url.pathname.startsWith("/voice/") || url.pathname.startsWith("/fonts/") || url.pathname.startsWith("/backgrounds/") || url.pathname === "/manifest.webmanifest";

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
