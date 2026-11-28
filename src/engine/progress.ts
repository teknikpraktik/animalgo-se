import { ALL_SPECIES, SPECIES, type SpeciesId } from "./species";

/**
 * Fältdagboken: artsamlingen per art (individer, foton, varianter). Inga poäng, titlar eller nivåer (fälttest 2: upptäckten är belöningen).
 * Allt räknas ur sparade observationer.
 */
export interface ObservationLike { animalId: string; species: SpeciesId; stars: number; tMs: number; photoId: string; variant?: string }

export interface SpeciesEntry {
  species: SpeciesId;
  found: boolean;
  individuals: number;
  photos: number;
  variants: string[];
  /** Foton, nyast först. */
  photoIds: string[];
  firstMs: number | null;
}

export interface FieldBook {
  entries: SpeciesEntry[];
  speciesFound: number;
  total: number;
}

export function fieldBook(obs: ObservationLike[]): FieldBook {
  const by = new Map<SpeciesId, ObservationLike[]>();
  for (const o of obs) if (o.stars > 0) { const l = by.get(o.species) ?? []; l.push(o); by.set(o.species, l); }
  // Ordning: klass (vanliga först), sedan specens ordning.
  const order: Record<string, number> = { common: 0, uncommon: 1, rare: 2, very_rare: 3 };
  const entries = [...ALL_SPECIES].sort((a, b) => order[SPECIES[a].rarity] - order[SPECIES[b].rarity]).map((species): SpeciesEntry => {
    const l = (by.get(species) ?? []).sort((a, b) => b.tMs - a.tMs);
    return {
      species,
      found: l.length > 0,
      individuals: new Set(l.map((o) => o.animalId)).size,
      photos: l.length,
      variants: [...new Set(l.map((o) => o.variant).filter((v): v is string => !!v))],
      photoIds: l.map((o) => o.photoId),
      firstMs: l.length ? Math.min(...l.map((o) => o.tMs)) : null,
    };
  });
  const speciesFound = entries.filter((e) => e.found).length;
  return { entries, speciesFound, total: ALL_SPECIES.length };
}
