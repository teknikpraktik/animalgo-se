import { bearingDeg, type LatLon } from "@/geo/geometry";
import { type Environment, type WaterNear } from "@/geo/environment";
import { BASE_SPECIES, FISH_SPECIES, type SpeciesId } from "./species";

/**
 * Fiskeplatser (fiske, steg 1; Per 2026-12-26). Efter fälttestet (Per 2026-12-26): man fiskar vid strandkanten, högst 10 m från ett
 * vatten som är stort nog (förut 12–80 m). GPS:en hamnar ofta i vattnet när man står vid kanten, så en position i vattnet högst
 * `inWaterM` från stranden räknas som stranden; längre ut (is, båt) går det inte. Storleken avgör vilka fiskar som kan nappa: minst 1, 5 eller 10 ha (Per: "gör det till 1, 5, 10"). Havet räknas bara längs
 * Östersjökusten (bräckt vatten); de svenska sötvattensfiskarna finns inte på västkusten.
 */
export const FISHING = {
  maxM: 10,
  /** En position i vattnet så här nära stranden räknas som stranden (GPS-fel). */
  inWaterM: 10,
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
/** `onWater`: positionen ligger mer än `inWaterM` ut i vattnet (is, brygga, båt). */
export type FishingCheck = FishingSpot | { kind: "onWater" } | { kind: "none" };

/** Nivån för ett vatten, eller null om man inte kan fiska där. */
export function fishingTier(w: Pick<WaterNear, "areaM2" | "cls" | "at">): FishingTier | null {
  if (w.cls === "ocean") return w.at.lon >= FISHING.balticMinLon ? 3 : null;
  const [t1, t2, t3] = FISHING.tierM2;
  return w.areaM2 >= t3 ? 3 : w.areaM2 >= t2 ? 2 : w.areaM2 >= t1 ? 1 : null;
}

/** Kan man fiska här? Det närmaste vattnet som är stort nog (inom 10 m) gäller. */
export function fishingAt(env: Environment, p: LatLon): FishingCheck {
  const waters = env.watersNear(p, FISHING.maxM);
  const inside = waters.find((w) => w.distM === 0);
  if (inside) {
    if (inside.edgeM === undefined || inside.edgeM > FISHING.inWaterM || !inside.edgeAt) return { kind: "onWater" };
    const tier = fishingTier(inside);
    if (tier === null) return { kind: "none" };
    // Kastet går från stranden ut över vattnet, alltså bort från närmaste strandpunkt.
    return { kind: "spot", tier, distM: 0, at: p, bearingDeg: inside.edgeM < 0.5 ? 0 : bearingDeg(inside.edgeAt, p), water: kindOf(inside) };
  }
  const w = waters.find((x) => fishingTier(x) !== null);
  if (!w) return { kind: "none" };
  return { kind: "spot", tier: fishingTier(w)!, distM: w.distM, at: w.at, bearingDeg: bearingDeg(p, w.at), water: kindOf(w) };
}
const kindOf = (w: Pick<WaterNear, "cls">): FishingSpot["water"] => (w.cls === "ocean" ? "sea" : w.cls === "river" ? "river" : "lake");

/**
 * Var fiskarna nappar (fiske steg 3; Per 2026-12-26). Abborre, gädda och mört i allt fiskevatten (1 ha), braxen från 5 ha, gös från 10 ha.
 * Öring (silver) i älvar och sjöar från 5 ha, lax (guld) i älvar och sjöar från 10 ha och, som de andra guldarterna, bara i ett reservat
 * på minst nivå 4. Östersjökusten räknas som nivå 3 och har alla. `weight` är hur ofta arten nappar där den finns, `strength` hur hårt den
 * drar (0–1, fiskevyn).
 */
/**
 * `tempo` (fiskeuppgraderingen 2026-12-27): artens sätt att slåss. Under 1 korta täta ryck (abborre, mört), över 1 långa rusningar (gädda,
 * lax); rusning och paus skalas lika, så att andelen rusning är densamma. `jumpy`: bryter ofta ytan (öring, lax, regnbåge).
 */
export interface FishBite { minTier: FishingTier; riverAnyTier?: boolean; weight: number; strength: number; tempo: number; jumpy?: boolean }
export const FISH_BITE: Record<string, FishBite> = {
  perch: { minTier: 1, weight: 1, strength: 0.35, tempo: 0.65 },
  roach: { minTier: 1, weight: 1, strength: 0.2, tempo: 0.7 },
  pike: { minTier: 1, weight: 0.6, strength: 0.75, tempo: 1.4 },
  bream: { minTier: 2, weight: 0.6, strength: 0.45, tempo: 1.05 },
  zander: { minTier: 3, weight: 0.4, strength: 0.6, tempo: 1 },
  brown_trout: { minTier: 2, riverAnyTier: true, weight: 0.25, strength: 0.7, tempo: 0.9, jumpy: true },
  salmon: { minTier: 3, riverAnyTier: true, weight: 0.12, strength: 0.95, tempo: 1.3, jumpy: true },
  // Den hemliga fisken lottas för sig (SECRET_FISH); vikten används inte. Drar hårt, men inte som laxen.
  rainbow_trout: { minTier: 2, riverAnyTier: true, weight: 0, strength: 0.85, tempo: 0.9, jumpy: true },
};

/**
 * Den hemliga diamantfisken (Per 2026-12-26): regnbågsöringen nappar i stället för den vanliga fisken med chansen `chance`, i vatten där
 * öringen finns (älvar, sjöar från 5 ha, Östersjökusten). Inget reservat krävs: det är tur, inte ett mål, så att barnen också kan få den.
 * Med 2 % blir det ungefär en på 50 napp.
 */
export const SECRET_FISH = { species: "rainbow_trout" as const, chance: 0.02 };

/** Arterna som kan nappa vid en fiskeplats, med vikter. `level` = reservatsnivån där spelaren står (0 utanför reservat). */
export function fishCandidates(spot: Pick<FishingSpot, "tier" | "water">, level: number): { species: SpeciesId; weight: number }[] {
  return FISH_SPECIES.filter((sp) => {
    const b = FISH_BITE[sp], need = BASE_SPECIES[sp].needs?.minLevel ?? 0;
    return level >= need && (spot.tier >= b.minTier || (!!b.riverAnyTier && spot.water === "river"));
  }).map((species) => ({ species, weight: FISH_BITE[species].weight }));
}

/** Lottar fisken som nappar. */
export function pickFish(spot: Pick<FishingSpot, "tier" | "water">, level: number, rand: () => number = Math.random): SpeciesId {
  const b = FISH_BITE[SECRET_FISH.species];
  if ((spot.tier >= b.minTier || spot.water === "river") && rand() < SECRET_FISH.chance) return SECRET_FISH.species;
  const c = fishCandidates(spot, level), total = c.reduce((a, x) => a + x.weight, 0);
  let x = rand() * total;
  for (const k of c) { x -= k.weight; if (x <= 0) return k.species; }
  return c[c.length - 1].species;
}
