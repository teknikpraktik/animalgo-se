import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND, BACKGROUND_SAMPLES, sampleUrl } from "@/audio/samples";
import { ALL_SPECIES } from "@/engine/species";
import { AUDIO, SoundDirector, ambienceFor, panFor, type HeardAnimal } from "@/audio/director";
import { simPoint } from "@/sim/env";

const me = simPoint(0, 0);
const at = (x: number, y: number, id: string, species: HeardAnimal["species"] = "badger"): HeardAnimal => ({ id, species, pos: simPoint(x, y) });

describe("ljudregi", () => {
  it("panorering: djur till höger hörs till höger, rakt fram i mitten, okänd riktning i mitten", () => {
    expect(panFor(me, simPoint(100, 0), 0)).toBeCloseTo(1, 3);
    expect(panFor(me, simPoint(-100, 0), 0)).toBeCloseTo(-1, 3);
    expect(panFor(me, simPoint(0, 100), 0)).toBeCloseTo(0, 3);
    expect(panFor(me, simPoint(100, 0), 90)).toBeCloseTo(0, 3); // man tittar österut
    expect(panFor(me, simPoint(100, 0), null)).toBe(0);
  });
  it("ett djur låter när man närmar sig det (inom 100 m), en gång per närmande", () => {
    const d = new SoundDirector();
    const u = (t: number, y: number) => d.update({ tMs: t, player: me, headingDeg: 0, animals: [at(0, y, "a", "roe_deer")], events: [] });
    expect(u(0, 300)).toEqual([]);
    expect(u(1000, 150)).toEqual([]);
    const c = u(2000, 90);
    expect(c).toHaveLength(1);
    expect(c[0].sample).toBe("roe_deer");
    expect(u(30_000, 60)).toEqual([]);
    expect(u(600_000, 50)).toEqual([]); // står man kvar låter det inte igen
    expect(u(601_000, 200)).toEqual([]); // går därifrån ...
    expect(u(620_000, 80)).toHaveLength(1); // ... och närmar sig igen
  });
  it("flera djur på en gång: alla låter, ett i taget med minst nedkylningen emellan", () => {
    const d = new SoundDirector();
    const animals = [at(0, 90, "a"), at(50, 70, "b"), at(-50, 70, "c")];
    const times: number[] = [];
    for (let t = 0; t <= 3 * AUDIO.cooldownMs + 1000; t += 500) if (d.update({ tMs: t, player: me, headingDeg: 0, animals, events: [] }).length) times.push(t);
    expect(times).toHaveLength(3);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(AUDIO.cooldownMs);
  });
  it("frys-förvarning, flykt, dykning och inflyttning har egna ljud och spelas direkt", () => {
    const d = new SoundDirector();
    const animals = [at(0, 40, "o", "otter"), at(0, 60, "e", "white_tailed_eagle")];
    const c = d.update({ tMs: 0, player: me, headingDeg: 0, animals, events: [
      { type: "look_warn", id: "o", tMs: 0 },
      { type: "flee", id: "e", distM: 60, tempo: "walk", tMs: 0 },
      { type: "gone", id: "o", reason: "dove", tMs: 0 },
      { type: "appear", id: "m", species: "hare", distM: 40, habitat: "forest", tMs: 0, via: "moved_in" },
    ] });
    expect(c.map((x) => x.kind)).toEqual(expect.arrayContaining(["warn", "wings", "splash", "chime"]));
  });
  it("ambient efter miljön", () => {
    expect(ambienceFor("forest", 500)).toBe("forest");
    expect(ambienceFor("urban", 500)).toBe("urban");
    expect(ambienceFor("urban", 30)).toBe("water");
    expect(ambienceFor("field", 500)).toBe("open");
  });
  it("ett djur som stannar efter en flykt låter", () => {
    const d = new SoundDirector();
    const c = d.update({ tMs: 0, player: me, headingDeg: 0, animals: [at(0, 300, "a", "wild_boar")], events: [{ type: "halt", id: "a", tMs: 0 }] });
    expect(c.some((x) => x.sample === "wild_boar")).toBe(true);
  });
  it("bakgrund: fåglar och möss då och då efter miljö och dygn, svagt; ingen bakgrund utan miljö", () => {
    const d = new SoundDirector();
    const day: string[] = [], night: string[] = [];
    const T = 6_000_000; // 100 minuter: ett läte var 2–6 minuter (fälttest 2: 10 × glesare)
    for (let t = 0; t <= T; t += 1000) for (const c of d.update({ tMs: t, player: me, headingDeg: 0, animals: [], events: [], ambience: "forest" })) { day.push(c.sample!); expect(c.kind).toBe("ambient"); expect(c.gain).toBeLessThanOrEqual(AUDIO.backgroundGain[1]); }
    expect(day.length).toBeGreaterThanOrEqual(T / AUDIO.backgroundMs[1] - 1);
    expect(day.length).toBeLessThanOrEqual(T / AUDIO.backgroundMs[0] + 1);
    for (const x of day) expect(BACKGROUND.forest.day).toContain(x);
    expect(new Set(day).size).toBeGreaterThan(3);
    const n = new SoundDirector();
    for (let t = 0; t <= T; t += 1000) for (const c of n.update({ tMs: t, player: me, headingDeg: 0, animals: [], events: [], ambience: "forest", night: true })) night.push(c.sample!);
    for (const x of night) expect(BACKGROUND.forest.night).toContain(x);
    const none = new SoundDirector();
    let k = 0;
    for (let t = 0; t <= 600_000; t += 1000) k += none.update({ tMs: t, player: me, headingDeg: 0, animals: [], events: [], ambience: "none" }).length;
    expect(k).toBe(0);
  });
  it("varje art och varje bakgrundsläte har en ljudfil (högst 100 kB)", () => {
    for (const id of [...ALL_SPECIES, ...BACKGROUND_SAMPLES]) {
      const f = path.join(import.meta.dirname, "..", "..", "..", "public", sampleUrl(id));
      expect(existsSync(f), id).toBe(true);
      expect(statSync(f).size, id).toBeLessThan(100_000);
    }
  });
});
