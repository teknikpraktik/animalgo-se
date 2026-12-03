import { describe, expect, it } from "vitest";
import { newEngineState, WorldEngine, type Animal } from "@/engine/engine";
import { cellOf, idlePose, windowOf } from "@/engine/world";
import type { SpeciesId } from "@/engine/species";
import { safeSpot } from "@/geo/environment";
import type { LatLon } from "@/geo/geometry";
import { simEnvironment, simPoint } from "@/sim/env";

/**
 * Per: djur ska aldrig gå genom byggnader, bara röra sig utanför dem. Simulerad miljö: i bebyggelsen (x, y 0–1000 m) står ett hus på
 * 20 × 20 m i varje kvarter, med gator emellan. Varje förflyttning (tomgång, flykt) och varje spår prövas exakt mot husens kanter.
 */
const env = simEnvironment();
const T0 = Date.UTC(2026, 5, 1, 8, 0, 0);
const SPECIES_LIST: SpeciesId[] = ["hare", "red_fox", "roe_deer", "hedgehog", "badger", "squirrel"];
/** Hem mitt bland husen (alla på säker mark). */
const homes = (): LatLon[] => {
  const out: LatLon[] = [];
  for (let x = 60; x < 600; x += 80) for (let y = 55; y < 600; y += 160) { const p = simPoint(x, y); if (safeSpot(env, p)) out.push(p); }
  return out;
};
const animal = (species: SpeciesId, home: LatLon, seed: number): Animal => ({ id: `b${seed}`, species, seed, cell: cellOf(home), window: windowOf(T0), n: seed, home, pos: home, headingDeg: 0, state: "graze", alarm: 0, disturbed: false, appearedAtMs: T0 });

describe("djur går aldrig genom byggnader (Per)", () => {
  it("tomgång: ett djur som strövar bland husen går runt dem, aldrig igenom", () => {
    const hs = homes();
    expect(hs.length).toBeGreaterThan(10);
    let moved = 0;
    hs.forEach((home, i) => {
      const sp = SPECIES_LIST[i % SPECIES_LIST.length];
      const c = { id: `idle${i}`, species: sp, seed: 1000 + i, cell: cellOf(home), window: windowOf(T0), n: i, home };
      let prev = idlePose(c, T0, env).pos;
      for (let t = T0; t < T0 + 20 * 60_000; t += 500) {
        const p = idlePose(c, t, env).pos;
        expect(env.blocked(p), `${sp} i ett hus`).toBe(false);
        expect(env.segmentBlocked(prev, p), `${sp} genom ett hus`).toBe(false);
        if (p.lat !== prev.lat || p.lon !== prev.lon) moved++;
        prev = p;
      }
    });
    expect(moved).toBeGreaterThan(1000); // djuren rör sig verkligen
  });

  it("spåren mot djuren går runt husen, aldrig igenom (också sista biten fram till djuret)", () => {
    const e = new WorldEngine(newEngineState(T0), env);
    let segments = 0;
    homes().forEach((home, i) => {
      for (const dir of [0, 90, 180, 270]) {
        const a = animal(SPECIES_LIST[i % SPECIES_LIST.length], home, 2000 + i * 4 + dir);
        const rad = (dir * Math.PI) / 180;
        const me = { lat: home.lat + (Math.cos(rad) * 90) / 111_320, lon: home.lon + (Math.sin(rad) * 90) / (111_320 * Math.cos((home.lat * Math.PI) / 180)) };
        const trail = (e as unknown as { makeTrail(a: Animal, p: LatLon): LatLon[] }).makeTrail(a, me);
        const path = [...trail, a.pos];
        for (let k = 1; k < path.length; k++) { expect(env.segmentBlocked(path[k - 1], path[k])).toBe(false); segments++; }
      }
    });
    expect(segments).toBeGreaterThan(50);
  });

  it("flykt: ett djur som skräms bland husen springer aldrig in i eller genom ett hus", () => {
    let steps = 0;
    homes().forEach((home, i) => {
      const s = newEngineState(T0);
      const e = new WorldEngine(s, env);
      s.budget = -100;
      const a = animal(SPECIES_LIST[i % SPECIES_LIST.length], home, 3000 + i);
      a.alarm = 0.99;
      s.active.push(a);
      const player = { lat: home.lat + 8 / 111_320, lon: home.lon };
      let prev = a.pos, t = T0;
      for (let k = 0; k < 60; k++) {
        t += 500;
        e.step({ tMs: t, pos: player, tempo: "run", posOk: true, tempoFromMotion: true });
        const cur = s.active.find((x) => x.id === a.id)?.pos ?? prev;
        expect(env.blocked(cur)).toBe(false);
        expect(env.segmentBlocked(prev, cur)).toBe(false);
        if (cur !== prev) steps++;
        prev = cur;
      }
    });
    expect(steps).toBeGreaterThan(20);
  });
});
