import { describe, expect, it } from "vitest";
import { aboutOf, joinList } from "@/config/about";
import { FISH_SPECIES, isFish, isSecret, SPECIES, type SpeciesId } from "@/engine/species";
import { sv } from "@/i18n/sv";

const ids = Object.keys(SPECIES) as SpeciesId[];

describe("Om arten", () => {
  it("varje art har två fakta på svenska", () => {
    for (const id of ids) for (const n of [1, 2]) expect(sv[`about.${id}.${n}` as keyof typeof sv], `${id}.${n}`).toBeTruthy();
  });
  it("varje vanlig art har minst en livsmiljö och en aktiv tid, så att ledtråden aldrig blir tom", () => {
    for (const id of ids.filter((i) => !isSecret(i) && !isFish(i))) {
      const a = aboutOf(id);
      expect(a.habitats.length, id).toBeGreaterThan(0);
      expect(a.habitats.length, id).toBeLessThanOrEqual(3);
      expect(a.active.length, id).toBeGreaterThan(0);
    }
  });
  it("fiskarna har vatten i stället för livsmiljö; regnbågsöringen kräver reservat som de andra guldarterna", () => {
    for (const id of FISH_SPECIES) expect(aboutOf(id).fishWater, id).toBeTruthy();
    expect(aboutOf("perch").fishWater).toBe("any");
    expect(aboutOf("bream").fishWater).toBe("t2");
    expect(aboutOf("zander").fishWater).toBe("t3");
    expect(aboutOf("brown_trout").fishWater).toBe("trout");
    expect(aboutOf("salmon")).toMatchObject({ fishWater: "salmon", needs: [] });
    expect(aboutOf("rainbow_trout")).toMatchObject({ needs: [{ kind: "level" }] });
  });
  it("det hemliga djuret avslöjar ingenting", () => {
    for (const id of ids.filter(isSecret)) expect(aboutOf(id)).toEqual({ habitats: [], active: [], needs: [] });
  });
  it("kraven följer artdatan", () => {
    for (const id of ids.filter((i) => !isSecret(i))) {
      const kinds = aboutOf(id).needs.map((n) => n.kind);
      expect(kinds.includes("water"), id).toBe(!!SPECIES[id].needs?.waterZone);
      expect(kinds.includes("upland"), id).toBe(!!SPECIES[id].needs?.upland);
    }
  });
  it("listor med och", () => {
    expect(joinList([], "och")).toBe("");
    expect(joinList(["a"], "och")).toBe("a");
    expect(joinList(["a", "b", "c"], "och")).toBe("a, b och c");
  });
});
