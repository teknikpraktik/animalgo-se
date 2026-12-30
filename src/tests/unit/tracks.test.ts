import { describe, expect, it } from "vitest";
import { TRACK_GROUPS, TRACK_SHAPES, trackOf, trackScale } from "@/config/tracks";
import { LAND_SPECIES, SECRET_SPECIES } from "@/engine/species";

describe("djurspår per grupp (Per 2026-12-30)", () => {
  it("varje landdjur har en grupp, och varje grupp en form", () => {
    for (const sp of LAND_SPECIES) expect(trackOf(sp), sp).not.toBeNull();
    for (const g of TRACK_GROUPS) expect(Object.keys(TRACK_SHAPES[g]).length, g).toBeGreaterThan(0);
    expect(trackOf("capercaillie")).toBe("bird");
    expect(trackOf("moose")).toBe("hoof");
    expect(trackOf("lynx")).toBe("cat");
  });
  it("det hemliga djuret har kvar den neutrala tassen", () => {
    for (const sp of SECRET_SPECIES) expect(trackOf(sp)).toBeNull();
  });
  it("större djur lämnar större spår", () => {
    expect(trackScale("moose")).toBeGreaterThan(trackScale("roe_deer"));
    expect(trackScale("roe_deer")).toBeGreaterThan(trackScale("squirrel"));
  });
});
