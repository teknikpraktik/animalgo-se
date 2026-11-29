import type { SpeciesId } from "./species";

/**
 * Art- och individsamlingen (inga poäng: upptäckten är belöningen). Vilka arter och hur många unika individer spelaren har fotograferat,
 * räknat ur sparade observationer (ingen separat lagring). Ett foto räknas när djuret kom med i bild (`stars` > 0; betyget visas inte).
 *
 * En individ identifieras av motorns individ-ID (`animalId`, deterministiskt ur värld, ruta, tidsfönster och löpnummer, eller ett beständigt
 * ID för inflyttade djur), tillsammans med arten. Samma individ räknas en gång hur många gånger den än fotograferas.
 */
export interface CollectedObservation { id?: string; animalId: string; species: SpeciesId; stars: number; tMs: number }

export interface Collection {
  /** Fotograferade arter, i den ordning de först hittades. */
  species: SpeciesId[];
  /** Antal unika fotograferade individer. */
  individuals: number;
  /** Antal foton där djuret kom med (också upprepade foton av samma individ). */
  photos: number;
}

/** Nyckeln för en unik individ: arten och motorns individ-ID (två arter kan aldrig räknas som samma individ). */
export const individualKey = (o: { species: SpeciesId; animalId: string }) => `${o.species}:${o.animalId}`;

/** Antal unika fotograferade individer av en art. */
export function individualsOf(obs: CollectedObservation[], species: SpeciesId): number {
  return new Set(obs.filter((o) => o.stars > 0 && o.species === species).map((o) => o.animalId)).size;
}

export function collectionFrom(obs: CollectedObservation[]): Collection {
  const seen = new Set<string>();
  const species = new Set<SpeciesId>();
  const ids = new Set<string>();
  let photos = 0;
  for (const o of [...obs].sort((a, b) => a.tMs - b.tMs)) {
    if (o.stars < 1) continue;
    // Samma observation två gånger (t.ex. en dubblett ur en import) är ett och samma foto.
    if (o.id !== undefined) { if (ids.has(o.id)) continue; ids.add(o.id); }
    photos++;
    seen.add(individualKey(o));
    species.add(o.species);
  }
  return { species: [...species], individuals: seen.size, photos };
}

export type Discovery = "species" | "individual" | "known";

/**
 * Vad ett foto av individen `animalId` (arten `species`) där djuret kom med betyder för samlingen, givet observationerna FÖRE fotot:
 * en ny art, en ny individ av en art som redan finns, eller en individ som redan är fotograferad (räknas inte igen).
 */
export function discoveryFor(before: CollectedObservation[], species: SpeciesId, animalId: string): Discovery {
  const caught = before.filter((o) => o.stars > 0 && o.species === species);
  if (!caught.length) return "species";
  return caught.some((o) => o.animalId === animalId) ? "known" : "individual";
}
