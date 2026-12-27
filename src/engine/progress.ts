import { ALL_SPECIES, SECRET_SPECIES, SPECIES, type SpeciesId } from "./species";

/**
 * Fältdagboken: samlingen per art (unika individer, foton, varianter, första och senaste fynd). Inga poäng, titlar eller nivåer.
 * Allt räknas ur sparade observationer.
 */
export interface ObservationLike { id?: string; animalId: string; species: SpeciesId; stars: number; tMs: number; photoId: string; variant?: string }

export interface SpeciesEntry {
  species: SpeciesId;
  found: boolean;
  individuals: number;
  photos: number;
  variants: string[];
  /** Foton, nyast först. */
  photoIds: string[];
  firstMs: number | null;
  /** Senaste fyndet (senaste foto där djuret kom med). */
  lastMs: number | null;
}

export interface FieldBook {
  entries: SpeciesEntry[];
  /** Vanliga arter (ALL_SPECIES, med fiskarna): det hemliga djuret räknas aldrig här, så räknaren blir aldrig större än totalen. */
  speciesFound: number;
  total: number;
  /** De hemliga arterna (mammuten), sist och för sig (2026-12-24). */
  secrets: SpeciesEntry[];
}

export function fieldBook(obs: ObservationLike[]): FieldBook {
  const by = new Map<SpeciesId, ObservationLike[]>();
  const ids = new Set<string>();
  for (const o of obs) {
    if (o.stars < 1) continue;
    // Samma som samlingen (collection.ts): en dubblett av samma observation är ett foto.
    if (o.id !== undefined) { if (ids.has(o.id)) continue; ids.add(o.id); }
    const l = by.get(o.species) ?? []; l.push(o); by.set(o.species, l);
  }
  // Ordning: klass (vanliga först), sedan specens ordning.
  const order: Record<string, number> = { common: 0, uncommon: 1, rare: 2, very_rare: 3 };
  const entryOf = (species: SpeciesId): SpeciesEntry => {
    const l = (by.get(species) ?? []).sort((a, b) => b.tMs - a.tMs);
    return {
      species,
      found: l.length > 0,
      individuals: new Set(l.map((o) => o.animalId)).size,
      photos: l.length,
      variants: [...new Set(l.map((o) => o.variant).filter((v): v is string => !!v))],
      photoIds: l.map((o) => o.photoId),
      firstMs: l.length ? Math.min(...l.map((o) => o.tMs)) : null,
      lastMs: l.length ? Math.max(...l.map((o) => o.tMs)) : null,
    };
  };
  const entries = [...ALL_SPECIES].sort((a, b) => order[SPECIES[a].rarity] - order[SPECIES[b].rarity]).map(entryOf);
  const speciesFound = entries.filter((e) => e.found).length;
  return { entries, speciesFound, total: ALL_SPECIES.length, secrets: SECRET_SPECIES.map(entryOf) };
}
