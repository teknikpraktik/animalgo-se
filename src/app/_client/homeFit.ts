/**
 * Startsidans underkant i iOS-appen (Per, iPhone 16e): knapparna hamnar cirka 47 pt för högt, också efter två CSS-försök (PR #71 och
 * efterföljaren, se BESLUT.md). I Chromium syns inte felet, så i stället för ett tredje blint försök mäter sidan själv: slutar startsidans
 * ruta ovanför skärmens underkant (stående, installerad app på iOS), förlängs den nedåt med glappet (`--home-short`). Slutar den redan vid
 * underkanten ändras ingenting. Måtten visas också längst ner i "Så spelar du", så att en skärmbild räcker för att se vad telefonen säger.
 */
export interface HomeFit { screenH: number; innerH: number; homeBottom: number; rowBottom: number; safeBottom: number; short: number }

/** Glappet mellan skärmens underkant och startsidans ruta (0 om inget, eller om skärmens höjd inte går att lita på). */
export function homeShortPx(screenH: number, innerW: number, innerH: number, homeBottom: number): number {
  if (!(screenH > 0) || innerW > innerH) return 0; // bara stående
  const gap = Math.round(screenH - homeBottom);
  return gap >= 4 && gap <= 80 ? gap : 0;
}

export function measureHomeFit(): HomeFit | null {
  if (typeof document === "undefined") return null;
  const home = document.querySelector<HTMLElement>(".home"), row = document.querySelector<HTMLElement>(".homerow");
  if (!home) return null;
  const root = document.documentElement;
  const prev = parseFloat(getComputedStyle(root).getPropertyValue("--home-short")) || 0;
  const homeBottom = home.getBoundingClientRect().bottom - prev; // utan den egna förlängningen
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;height:env(safe-area-inset-bottom,0px)";
  document.body.appendChild(probe);
  const safeBottom = probe.getBoundingClientRect().height;
  probe.remove();
  const short = root.classList.contains("ios-pwa") ? homeShortPx(screen.height, innerWidth, innerHeight, homeBottom) : 0;
  root.style.setProperty("--home-short", `${short}px`);
  return { screenH: screen.height, innerH: innerHeight, homeBottom: Math.round(homeBottom), rowBottom: Math.round(row?.getBoundingClientRect().bottom ?? 0), safeBottom: Math.round(safeBottom), short };
}
