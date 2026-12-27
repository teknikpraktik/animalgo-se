import type { SpeciesId } from "./species";

/**
 * Fiskens vikt (Per 2026-12-27, "Fiskvikt och personbästa"). Varje fångad fisk får en egen vikt i hela gram. Fördelningen per art är
 * högerskev: de flesta fiskar är små, stora är ovanliga och de största mycket ovanliga. Den beskrivs som intervall med andelar (gram,
 * gram, andel 0–1), och inom ett intervall är vikten jämnt fördelad, så att andelarna gäller exakt och ingenting samlas vid maxvikten.
 *
 * Allt om vikterna står här: ingen art har egen kod. Vikten lottas oberoende av tidigare fångster och rekord (ingen styrd slump).
 * Den lottas när fisken väljs vid kastet, före nappet, och ändras aldrig under kampen; spelaren ser den först när fisken är i land.
 * Den här vikten är fiskens fysiska vikt och har inget med `FISH_BITE.weight` (hur ofta arten nappar) att göra.
 */
export type WeightBin = readonly [minG: number, maxG: number, share: number];

export const FISH_WEIGHT: Partial<Record<SpeciesId, readonly WeightBin[]>> = {
  perch: [[50, 200, 0.5], [200, 400, 0.35], [400, 800, 0.12], [800, 1500, 0.027], [1500, 2500, 0.003]],
  roach: [[30, 150, 0.55], [150, 300, 0.33], [300, 600, 0.105], [600, 1000, 0.014], [1000, 1600, 0.001]],
  // Pers exempel för gäddan.
  pike: [[500, 2000, 0.45], [2000, 4000, 0.35], [4000, 7000, 0.15], [7000, 10_000, 0.04], [10_000, 15_000, 0.009], [15_000, 20_000, 0.001]],
  bream: [[300, 1000, 0.4], [1000, 2500, 0.4], [2500, 4000, 0.15], [4000, 6000, 0.045], [6000, 8000, 0.005]],
  zander: [[400, 1500, 0.45], [1500, 3000, 0.35], [3000, 5000, 0.15], [5000, 8000, 0.045], [8000, 12_000, 0.005]],
  brown_trout: [[200, 800, 0.5], [800, 2000, 0.35], [2000, 4000, 0.12], [4000, 7000, 0.027], [7000, 12_000, 0.003]],
  salmon: [[1000, 3000, 0.4], [3000, 6000, 0.35], [6000, 10_000, 0.18], [10_000, 15_000, 0.06], [15_000, 25_000, 0.01]],
  rainbow_trout: [[300, 1000, 0.45], [1000, 2500, 0.4], [2500, 5000, 0.125], [5000, 8000, 0.024], [8000, 12_000, 0.001]],
};

const binsOf = (sp: SpeciesId): readonly WeightBin[] => {
  const b = FISH_WEIGHT[sp];
  if (!b) throw new Error(`no weight distribution for ${sp}`);
  return b;
};

/** Artens teoretiska största vikt (g): övre gränsen för det sista intervallet. */
export const maxWeightG = (sp: SpeciesId): number => { const b = binsOf(sp); return b[b.length - 1][1]; };

/** Lottar en vikt i hela gram. `rand` ger [0, 1). Resultatet ligger alltid i [minsta, största) vikt för arten. */
export function drawWeightG(sp: SpeciesId, rand: () => number = Math.random): number {
  const bins = binsOf(sp);
  let u = rand();
  for (const [lo, hi, share] of bins) {
    if (u < share) return Math.min(hi - 1, Math.floor(lo + (u / share) * (hi - lo)));
    u -= share;
  }
  const [lo, hi] = bins[bins.length - 1];
  return Math.min(hi - 1, Math.floor(lo + rand() * (hi - lo)));
}

/** Hur stor fisken är för sin art: andelen av artens fiskar som är lättare (0–1). */
export function weightPercentile(sp: SpeciesId, g: number): number {
  let acc = 0;
  for (const [lo, hi, share] of binsOf(sp)) {
    if (g < lo) return acc;
    if (g < hi) return acc + (share * (g - lo)) / (hi - lo);
    acc += share;
  }
  return Math.min(1, acc);
}

/**
 * Storleksfaktorn för kampen (Pers tabell: mycket liten 0,85, normal 1,00, stor 1,10, mycket stor 1,20, extremt stor 1,30), ur hur stor
 * fisken är för sin art. Linjär mellan stödpunkterna, så att övergångarna är mjuka.
 */
export const SIZE_FACTOR: readonly (readonly [percentile: number, factor: number])[] = [
  [0, 0.85], [0.2, 0.95], [0.5, 1], [0.8, 1.05], [0.9, 1.1], [0.99, 1.2], [0.999, 1.3], [1, 1.3],
];
export function sizeFactor(sp: SpeciesId, g: number): number {
  const p = weightPercentile(sp, g);
  for (let k = 1; k < SIZE_FACTOR.length; k++) {
    const [p0, f0] = SIZE_FACTOR[k - 1], [p1, f1] = SIZE_FACTOR[k];
    if (p <= p1) return f0 + ((f1 - f0) * (p - p0)) / (p1 - p0);
  }
  return SIZE_FACTOR[SIZE_FACTOR.length - 1][1];
}

/**
 * Fiskens synliga storlek inom arten (0 minsta … 1 största), för håven och skuggan i vattnet: längden växer ungefär som
 * kubikroten ur vikten, så att en dubbelt så tung fisk inte ser dubbelt så lång ut.
 */
export function visualSize(sp: SpeciesId, g: number): number {
  const lo = Math.cbrt(binsOf(sp)[0][0] / maxWeightG(sp)), v = Math.cbrt(Math.max(0, g) / maxWeightG(sp));
  return Math.max(0, Math.min(1, (v - lo) / (1 - lo)));
}

/** Vikten som text: under 1 kg i gram ("850 g"), annars kilo med två decimaler ("2,35 kg"), med språkets talformat. */
export function formatWeight(g: number, lang: "sv" | "en" = "sv"): string {
  const loc = lang === "sv" ? "sv-SE" : "en-GB";
  if (g < 1000) return `${Math.round(g).toLocaleString(loc)} g`;
  return `${(g / 1000).toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
}

/** Fångster (observationer) som rekordet räknas ur: bara fisk som kommit i land sparas, så alla räknas. */
export interface CatchRecordInput { species: SpeciesId; weightG?: number; tMs: number; lat?: number; lon?: number }
/** Personbästa för en art. `bestG` saknas om ingen fångst har vikt (fångster från före vikterna). */
export interface FishRecord { count: number; bestG?: number; bestMs?: number; bestAt?: { lat: number; lon: number } }

/**
 * Personbästa per art ur fångsterna, i tidsordning. Lika vikt slår inte rekordet (det äldsta står kvar). Gamla fångster utan vikt räknas
 * i antalet men får aldrig en påhittad vikt.
 */
export function fishRecords(catches: readonly CatchRecordInput[]): Partial<Record<SpeciesId, FishRecord>> {
  const out: Partial<Record<SpeciesId, FishRecord>> = {};
  for (const c of [...catches].sort((a, b) => a.tMs - b.tMs)) {
    const r = (out[c.species] ??= { count: 0 });
    r.count++;
    if (c.weightG != null && (r.bestG == null || c.weightG > r.bestG)) {
      r.bestG = c.weightG; r.bestMs = c.tMs;
      r.bestAt = c.lat != null && c.lon != null ? { lat: c.lat, lon: c.lon } : undefined;
    }
  }
  return out;
}

/** Vad en ny fångst betyder för rekordet: första av arten, nytt personbästa (med tidigare rekord) eller vanlig. */
export type CatchRecordOutcome =
  | { kind: "first"; weightG: number }
  | { kind: "record"; weightG: number; previousG?: number }
  | { kind: "normal"; weightG: number; bestG: number };
export function recordOutcome(before: FishRecord | undefined, weightG: number): CatchRecordOutcome {
  if (!before || before.count === 0) return { kind: "first", weightG };
  if (before.bestG == null) return { kind: "record", weightG };
  if (weightG > before.bestG) return { kind: "record", weightG, previousG: before.bestG };
  return { kind: "normal", weightG, bestG: before.bestG };
}
