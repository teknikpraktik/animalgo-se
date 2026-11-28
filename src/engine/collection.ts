import type { SpeciesId } from "./species";

/**
 * Artsamlingen (fälttest 2: inga poäng, upptäckten är belöningen). Vilka arter och hur många individer spelaren har fotograferat, räknat ur
 * sparade observationer. Ett foto räknas när djuret kom med i bild (`stars` > 0; betyget visas inte).
 */
export interface CollectedObservation { animalId: string; species: SpeciesId; stars: number; tMs: number }

export interface Collection {
  /** Fotograferade arter, i den ordning de först hittades. */
  species: SpeciesId[];
  /** Antal fotograferade individer. */
  individuals: number;
}

export function collectionFrom(obs: CollectedObservation[]): Collection {
  const seen = new Set<string>();
  const species = new Set<SpeciesId>();
  for (const o of [...obs].sort((a, b) => a.tMs - b.tMs)) {
    if (o.stars < 1) continue;
    seen.add(o.animalId);
    species.add(o.species);
  }
  return { species: [...species], individuals: seen.size };
}
