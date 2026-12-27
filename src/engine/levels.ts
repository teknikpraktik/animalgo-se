import { toLocal, type LatLon } from "@/geo/geometry";
import type { Reserve } from "@/geo/reserves/reserves";
import type { Rarity } from "./species";

/**
 * Reservatsnivåer (spec: Reservat → Reservatsnivåer). Nivån bestäms av reservatets totala areal och gäller inne i reservatet och i en zon runt
 * det. Nivån påverkar sällsynthet, inte antal möten.
 */
export type Level = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** Högsta nivån. Nivå 7 (500 ha) väcker det hemliga djuret; vanliga djur lottas där som på nivå 6. */
export const MAX_LEVEL = 7;
export const LEVELS = {
  /**
   * Undre gräns (m²) för nivå 1–7. Per 2026-12-05: 20 ha var för lite som högsta nivå. Gränserna är höjda (förut 1, 5 och 20 ha), och
   * två nivåer är tillagda, 50 och 100 ha, för att man ska behöva gå längre. Per 2026-12-27: 250 ha är en egen nivå (6) mellan 100 och
   * 500 ha, och guldarterna är fördelade på 100 ha (lodjur, regnbågsöring) och 250 ha (varg, björn).
   */
  minAreaM2: [20_000, 80_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000] as const,
  zoneM: 100,
  /** Klassvikter per nivå. Nivå 0 = utan reservat (samma som RARITY_WEIGHT). */
  rarity: [
    { common: 1, uncommon: 0.3, rare: 0.04, very_rare: 0, legendary: 0 },
    { common: 1, uncommon: 0.6, rare: 0.06, very_rare: 0, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.25, very_rare: 0, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.3, very_rare: 0, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.35, very_rare: 0, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.35, very_rare: 0.08, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.35, very_rare: 0.12, legendary: 0 },
    { common: 1, uncommon: 0.7, rare: 0.35, very_rare: 0.12, legendary: 0 },
  ] as Record<Rarity, number>[],
} as const;

/** Där det hemliga djuret (den ullhåriga noshörningen, internt id `mammoth`) flyttar in: nivå 7, i ett enskilt reservat. Talet finns bara i LEVELS.minAreaM2. */
export const SECRET_RESERVE_M2: number = LEVELS.minAreaM2[MAX_LEVEL - 1];

export function levelForArea(m2: number): Level {
  let l = 0;
  for (const min of LEVELS.minAreaM2) if (m2 >= min) l++;
  return l as Level;
}

/** Areal (m²) som saknas till nästa nivå, eller null på högsta nivån. */
export function toNextLevelM2(m2: number): number | null {
  const l = levelForArea(m2);
  return l >= MAX_LEVEL ? null : (LEVELS.minAreaM2 as readonly number[])[l] - m2;
}

interface Indexed { r: Reserve; level: Level; s: number; n: number; w: number; e: number; rings: LatLon[][] }

/** Uppslag av nivå på en plats bland en profils reservat. */
export class LevelIndex {
  private items: Indexed[];
  constructor(reserves: Reserve[]) {
    this.items = reserves.map((r) => {
      const rings = r.rings.map((ring) => ring.map(([lon, lat]) => ({ lat, lon })));
      let s = 90, n = -90, w = 180, e = -180;
      for (const p of rings[0] ?? []) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon); }
      return { r, level: levelForArea(r.areaM2), s, n, w, e, rings };
    }).filter((x) => x.level > 0 && x.rings.length);
  }

  get empty(): boolean { return this.items.length === 0; }

  /** Högsta nivån för ett reservat som innehåller p eller ligger inom zonen (100 m) från p. */
  levelAt(p: LatLon): Level {
    let best: Level = 0;
    const dLat = LEVELS.zoneM / 111_320, dLon = LEVELS.zoneM / (111_320 * Math.cos((p.lat * Math.PI) / 180));
    for (const x of this.items) {
      if (x.level <= best || p.lat < x.s - dLat || p.lat > x.n + dLat || p.lon < x.w - dLon || p.lon > x.e + dLon) continue;
      if (inside(p, x.rings) || nearRings(p, x.rings, LEVELS.zoneM)) best = x.level;
    }
    return best;
  }

  /** Ligger p i reservatet `id`, eller högst `m` meter utanför dess kant? (Mammuten finns när spelaren är där.) */
  nearReserve(p: LatLon, id: string, m: number): boolean {
    const x = this.items.find((i) => i.r.id === id);
    return !!x && (inside(p, x.rings) || nearRings(p, x.rings, m));
  }

  /** Reservatet som innehåller p (för inflyttning), eller null. */
  reserveAt(p: LatLon): Reserve | null {
    for (const x of this.items) if (inside(p, x.rings)) return x.r;
    return null;
  }
}

function inRing(p: LatLon, ring: LatLon[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) c = !c;
  }
  return c;
}
export function inside(p: LatLon, rings: LatLon[][]): boolean {
  return inRing(p, rings[0]) && !rings.slice(1).some((h) => inRing(p, h));
}
function nearRings(p: LatLon, rings: LatLon[][], r: number): boolean {
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const A = toLocal(p, ring[j]), B = toLocal(p, ring[i]);
    const dx = B.x - A.x, dy = B.y - A.y, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, (-A.x * dx - A.y * dy) / len2)) : 0;
    if (Math.hypot(A.x + t * dx, A.y + t * dy) <= r) return true;
  }
  return false;
}
