import { bearingDeg, type LatLon } from "@/geo/geometry";
import { WATER_CLEARANCE_M, type Environment, type WaterNear } from "@/geo/environment";

/**
 * Fiskeplatser (fiske, steg 1; Per 2026-12-26). Man fiskar från land: minst 12 m från vatten (samma marginal som djuren håller, spec:
 * Säkerhet för barn) och högst 80 m från ett vatten som är stort nog. Kastet når vattnet, så ingen behöver gå ner till strandkanten.
 * Storleken avgör vilka fiskar som kan nappa: minst 1, 5 eller 10 ha (Per: "gör det till 1, 5, 10"). Havet räknas bara längs
 * Östersjökusten (bräckt vatten); de svenska sötvattensfiskarna finns inte på västkusten.
 */
export const FISHING = {
  minM: WATER_CLEARANCE_M,
  maxM: 80,
  /** Ytgränserna för nivå 1, 2 och 3 (m²). */
  tierM2: [10_000, 50_000, 100_000] as const,
  /** Havet öster om denna longitud räknas som Östersjön (Skåne öster om Malmö, ostkusten). Västkusten och Öresund norr därom gör det inte. */
  balticMinLon: 13.0,
} as const;

/** 1: minst 1 ha, 2: minst 5 ha, 3: minst 10 ha eller Östersjökusten. */
export type FishingTier = 1 | 2 | 3;

export interface FishingSpot {
  kind: "spot";
  tier: FishingTier;
  /** Avstånd till vattnet (m) och närmaste punkten där, och bäringen dit (dit kastet går). */
  distM: number;
  at: LatLon;
  bearingDeg: number;
  water: "lake" | "river" | "sea";
}
/** `tooClose`: ett vatten finns, men spelaren står närmare än 12 m vatten eller ett vattendrag. `onWater`: positionen ligger i vatten (is, brygga, båt eller GPS-fel). */
export type FishingCheck = FishingSpot | { kind: "tooClose" } | { kind: "onWater" } | { kind: "none" };

/** Nivån för ett vatten, eller null om man inte kan fiska där. */
export function fishingTier(w: Pick<WaterNear, "areaM2" | "cls" | "at">): FishingTier | null {
  if (w.cls === "ocean") return w.at.lon >= FISHING.balticMinLon ? 3 : null;
  const [t1, t2, t3] = FISHING.tierM2;
  return w.areaM2 >= t3 ? 3 : w.areaM2 >= t2 ? 2 : w.areaM2 >= t1 ? 1 : null;
}

/** Kan man fiska här? Det närmaste vattnet som är stort nog (inom 80 m) gäller. */
export function fishingAt(env: Environment, p: LatLon): FishingCheck {
  const waters = env.watersNear(p, FISHING.maxM);
  if (waters.some((w) => w.distM === 0)) return { kind: "onWater" };
  const w = waters.find((x) => fishingTier(x) !== null);
  if (!w) return { kind: "none" };
  if (env.waterDistM(p, FISHING.minM, 0, true) < FISHING.minM) return { kind: "tooClose" };
  return { kind: "spot", tier: fishingTier(w)!, distM: w.distM, at: w.at, bearingDeg: bearingDeg(p, w.at), water: w.cls === "ocean" ? "sea" : w.cls === "river" ? "river" : "lake" };
}
