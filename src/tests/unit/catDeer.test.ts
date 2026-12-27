import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GAIT, LAND_SPECIES, SPECIES } from "@/engine/species";
import { MEDAL } from "@/config/medals";
import { sv } from "@/i18n/sv";
import { sampleUrl } from "@/audio/samples";
import { factLine, speciesLine } from "@/audio/voice";

/** Katten (brons) och kronhjorten (silver), Per 2026-12-27. Samma data som andra arter; ingen egen kod. */
describe("katten och kronhjorten", () => {
  it("katten är brons, vanlig vid hus, gårdar och trädgårdar, mindre skygg och vilar ofta", () => {
    const c = SPECIES.cat;
    expect(MEDAL[c.rarity]).toBe("bronze");
    expect(LAND_SPECIES).toContain("cat");
    expect(c.habitat.urban).toBe(1);
    expect(c.habitat.park).toBe(1);
    expect(c.habitat.field!).toBeGreaterThan(c.habitat.forest!);
    const others = LAND_SPECIES.filter((id) => id !== "cat" && SPECIES[id].escape === "run").map((id) => SPECIES[id].skittish);
    expect(c.skittish).toBeLessThan(Math.min(...others.filter((s) => s > 0.2)));
    expect(GAIT.cat.pause).toBeGreaterThanOrEqual(Math.max(...LAND_SPECIES.filter((id) => id !== "white_tailed_eagle").map((id) => GAIT[id].pause)));
    expect(c.heightM).toBeGreaterThan(0.2);
    expect(c.heightM).toBeLessThan(0.45);
  });

  it("kronhjorten är silver, i skog och öppen mark, aldrig i stan", () => {
    const d = SPECIES.red_deer;
    expect(MEDAL[d.rarity]).toBe("silver");
    expect(d.habitat.forest).toBe(1);
    expect(d.habitat.urban).toBe(0);
    expect(d.heightM).toBeGreaterThan(SPECIES.roe_deer.heightM);
  });

  it("katten tittar mot spelaren när den blir uppmärksam; bilder, läte, röst och fakta finns", () => {
    const man = JSON.parse(readFileSync("public/animals/manifest.json", "utf8")).species;
    expect(man.cat.views.side.alert.src).toBe("/animals/cat/front-stand.webp");
    expect(man.red_deer.views.side.alert.src).toBe("/animals/red_deer/side-stand.webp");
    for (const id of ["cat", "red_deer"] as const) {
      expect(man[id].placeholder).toBe(false);
      for (const v of Object.values(man[id].views as Record<string, Record<string, { src: string }>>)) for (const im of Object.values(v)) expect(existsSync(`public${im.src}`), im.src).toBe(true);
      expect(existsSync(`public${sampleUrl(id)}`)).toBe(true);
      for (const lang of ["sv", "en"]) for (const line of [speciesLine(id), factLine(id)]) expect(existsSync(`public/voice/${lang}/${line}.mp3`), `${lang}/${line}`).toBe(true);
    }
    expect(`${sv["about.cat.1"]} ${sv["about.cat.2"]}`).toBe("Katten är ett tamdjur som är släkt med lodjuret. Den har utmärkt hörsel, bra mörkerseende och kan smyga nästan ljudlöst.");
  });
});
