import { isSecret, sizeOf, type SpeciesId } from "@/engine/species";

/**
 * Djurspår per grupp (Per 2026-12-30: "om det är en fågel så vill man ju ha någon form av fågelspår"). Formen säger vad för slags djur som
 * gått där, inte vilken art. Det hemliga djuret har kvar den neutrala tassen: spåret får inte avslöja det.
 */
export type TrackGroup = "bird" | "hoof" | "dog" | "cat" | "hopper" | "toes";
const GROUPS: Record<TrackGroup, SpeciesId[]> = {
  bird: ["capercaillie", "white_tailed_eagle"],
  hoof: ["moose", "reindeer", "red_deer", "roe_deer", "wild_boar"],
  dog: ["red_fox", "wolf"],
  cat: ["lynx", "cat"],
  hopper: ["hare", "squirrel"],
  toes: ["badger", "otter", "hedgehog", "beaver", "brown_bear"],
};
export const TRACK_GROUPS = Object.keys(GROUPS) as TrackGroup[];
/** Artens spårgrupp, eller null (den neutrala tassen): det hemliga djuret och fiskarna. */
export const trackOf = (sp: SpeciesId): TrackGroup | null => (isSecret(sp) ? null : TRACK_GROUPS.find((g) => GROUPS[g].includes(sp)) ?? null);
/** Spårets storlek på kartan efter djurets storlek: en älgklöv är större än ett rådjurs. */
export const trackScale = (sp: SpeciesId): number => ({ small: 1.1, medium: 1.25, large: 1.5, giant: 2.4 })[sizeOf(sp)];

/** Ett avtryck i en ruta på 32 × 32, pekar uppåt (framåt): fyllda banor, ellipser [x, y, rx, ry, grader] och linjer med rund ände. */
export interface TrackShape { paths?: string[]; ellipses?: [number, number, number, number, number][]; lines?: { d: string; w: number } }
const claws = (at: [number, number][]) => at.map(([x, y]) => `M${x - 1.1} ${y + 2.6}L${x} ${y - 1.4}L${x + 1.1} ${y + 2.6}Z`);
export const TRACK_SHAPES: Record<TrackGroup, TrackShape> = {
  bird: { lines: { d: "M16 20L16 4M16 20L6 9M16 20L26 9M16 20L16 29", w: 3.4 } },
  hoof: { paths: ["M14.6 4C8 8 6 16 7.5 23C9 27 14 26 14.6 22Z", "M17.4 4C24 8 26 16 24.5 23C23 27 18 26 17.4 22Z"] },
  // Hund: smal, med klor. Katt: rund och utan klor.
  dog: { paths: ["M16 17C20 17 23 22 22 25C21 28 18 26 16 26C14 26 11 28 10 25C9 22 12 17 16 17Z", ...claws([[7.6, 10.6], [12.6, 3.4], [19.4, 3.4], [24.4, 10.6]])], ellipses: [[8.5, 16, 2.5, 3.6, -12], [12.8, 9.5, 2.6, 3.9, 0], [19.2, 9.5, 2.6, 3.9, 0], [23.5, 16, 2.5, 3.6, 12]] },
  cat: { paths: ["M16 15.5C21 15.5 24.5 20 23.5 24C22.5 27.5 19 26 16 26.5C13 26 9.5 27.5 8.5 24C7.5 20 11 15.5 16 15.5Z"], ellipses: [[7, 14.5, 2.9, 3.2, -25], [12.6, 9.2, 2.9, 3.3, -8], [19.4, 9.2, 2.9, 3.3, 8], [25, 14.5, 2.9, 3.2, 25]] },
  // Hoppspår: de långa bakfötterna landar framför framfötterna.
  hopper: { ellipses: [[8.5, 9.5, 3, 7.2, -6], [23.5, 9.5, 3, 7.2, 6], [14.5, 21, 2.4, 3.1, 0], [17.5, 28, 2.4, 3.1, 0]] },
  toes: { paths: claws([[4.6, 9.4], [9.8, 4.6], [16, 2.8], [22.2, 4.6], [27.4, 9.4]]), ellipses: [[16, 21.5, 7.2, 4.6, 0], [6.2, 14.8, 1.9, 2.6, -30], [10.6, 10.6, 2, 2.9, -12], [16, 9.2, 2, 3, 0], [21.4, 10.6, 2, 2.9, 12], [25.8, 14.8, 1.9, 2.6, 30]] },
};
