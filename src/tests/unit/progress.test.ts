import { describe, expect, it } from "vitest";
import { fieldBook } from "@/engine/progress";
import { ALL_SPECIES } from "@/engine/species";

describe("fältdagboken", () => {
  it("räknar arter, individer, foton och varianter; foton där djuret inte syns räknas inte; inga titlar", () => {
    const fb = fieldBook([
      { animalId: "a", species: "roe_deer", stars: 2, tMs: 1, photoId: "p1" },
      { animalId: "a", species: "roe_deer", stars: 3, tMs: 2, photoId: "p2" },
      { animalId: "b", species: "roe_deer", stars: 1, tMs: 3, photoId: "p3", variant: "big_buck" },
      { animalId: "c", species: "moose", stars: 0, tMs: 4, photoId: "p4" },
    ]);
    const roe = fb.entries.find((e) => e.species === "roe_deer")!;
    expect(roe).toMatchObject({ found: true, individuals: 2, photos: 3, variants: ["big_buck"], photoIds: ["p3", "p2", "p1"] });
    expect(fb.entries.find((e) => e.species === "moose")!.found).toBe(false);
    expect(fb.speciesFound).toBe(1);
    expect(fb.total).toBe(ALL_SPECIES.length);
    expect(Object.keys(fb).sort()).toEqual(["entries", "secrets", "speciesFound", "total"]);
    // Vanliga först.
    expect(fb.entries[0].species).toBe("squirrel");
    expect(fb.entries[fb.entries.length - 1].species).toBe("rainbow_trout");
  });
});
