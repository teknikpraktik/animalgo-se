import type { Habitat } from "@/geo/environment";
import { LEVELS } from "@/engine/levels";
import { SPECIES, isFish, isSecret, type DayPhase, type SpeciesId } from "@/engine/species";
import { FISH_BITE } from "@/engine/fishing";

/**
 * "Om arten" i Mina djur (2026-12-25). Livsmiljö, aktiv tid och krav räknas ur artdatan (`species.ts`), så att texten alltid stämmer med
 * var och när arten faktiskt kan dyka upp. Fakta står i språkfilerna (`about.<art>.1`, `about.<art>.2`).
 */
export type AboutHabitat = Exclude<Habitat, "water"> | "edge" | "any";
export type AboutNeed = { kind: "water" } | { kind: "upland" } | { kind: "level"; ha: number };
export interface About {
  /** Miljöerna där arten trivs bäst (minst 80 % av artens högsta vikt), högst tre, viktigast först; ["any"] för en generalist som
   *  trivs i fem eller fler. Tom för det hemliga djuret. */
  habitats: AboutHabitat[];
  /** Dygnsfaserna där arten är som mest aktiv (minst 0,8), i dygnets ordning. Tom för det hemliga djuret. */
  active: DayPhase[];
  needs: AboutNeed[];
  /** Fisk: vilka vatten den nappar i (i stället för livsmiljöer, som då är tomma), ur `FISH_BITE`. */
  fishWater?: FishWater;
}
export type FishWater = "any" | "t2" | "t3" | "trout" | "salmon";

const PHASES: DayPhase[] = ["dawn", "day", "dusk", "night"];

export function aboutOf(id: SpeciesId): About {
  if (isSecret(id)) return { habitats: [], active: [], needs: [] };
  const sp = SPECIES[id];
  if (isFish(id)) {
    const b = FISH_BITE[id];
    const fishWater: FishWater = b.riverAnyTier ? (b.minTier >= 3 ? "salmon" : "trout") : b.minTier === 1 ? "any" : b.minTier === 2 ? "t2" : "t3";
    const needs: AboutNeed[] = sp.needs?.minLevel ? [{ kind: "level", ha: LEVELS.minAreaM2[sp.needs.minLevel - 1] / 10_000 }] : [];
    return { habitats: [], active: PHASES.filter((p) => (sp.active[p] ?? 0) >= 0.8), needs, fishWater };
  }
  const weights = (Object.entries(sp.habitat) as [AboutHabitat | "water", number][]).filter(([h]) => h !== "water");
  const top = Math.max(...weights.map(([, w]) => w));
  // Relativt artens bästa miljö: räven har ingen miljö över 0,7 men trivs nästan överallt (2026-12-25).
  const best = weights.filter(([, w]) => w >= 0.8 * top).sort((a, b) => b[1] - a[1]);
  const habitats: AboutHabitat[] = best.length >= 5 ? ["any"] : best.slice(0, 3).map(([h]) => h as AboutHabitat);
  const active = PHASES.filter((p) => (sp.active[p] ?? 0) >= 0.8);
  const needs: AboutNeed[] = [];
  if (sp.needs?.waterZone) needs.push({ kind: "water" });
  if (sp.needs?.upland) needs.push({ kind: "upland" });
  if (sp.needs?.minLevel) needs.push({ kind: "level", ha: LEVELS.minAreaM2[sp.needs.minLevel - 1] / 10_000 });
  return { habitats, active, needs };
}

/** "a, b och c" på svenska och engelska. */
export function joinList(items: string[], and: string): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`;
}
