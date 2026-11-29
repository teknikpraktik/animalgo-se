import { describe, expect, it } from "vitest";
import { BEHAVIOR } from "@/engine/config";
import { newEngineState, WorldEngine, type EngineEvent } from "@/engine/engine";
import { cellOf, windowOf } from "@/engine/world";
import { haversineM } from "@/geo/geometry";
import type { SpeciesId } from "@/engine/species";
import { simEnvironment, simPoint } from "@/sim/env";

const env = simEnvironment();
const T0 = Date.UTC(2026, 10, 21, 10, 0, 0);

/** Ett djur (standard lodjur, sällsynt) och en spelare 50 m bort (inom medvetenhetsradien, utanför upptäcktsradien i stillhet/smyg). */
function setup(species: SpeciesId = "lynx") {
  const s = newEngineState(T0);
  const e = new WorldEngine(s, env);
  const deer = simPoint(500, -500);
  s.active.push({ id: "d", species, seed: 3, cell: cellOf(deer), window: windowOf(T0), n: 0, home: deer, pos: deer, headingDeg: 0, state: "graze", alarm: 0, disturbed: true, appearedAtMs: T0 });
  s.budget = -100;
  return { s, e, me: simPoint(500, -550) };
}
describe("inget frys-moment (Per 2026-11-29)", () => {
  it("ett djur som spelaren står still nära tittar aldrig upp och flyr inte; att röra sig nära ger bara oro", () => {
    const x = setup("roe_deer");
    const ev: EngineEvent[] = [];
    let t = T0;
    for (let i = 0; i < 240; i++) { t += 500; ev.push(...x.e.step({ tMs: t, pos: x.me, tempo: "still", posOk: true, tempoFromMotion: true })); }
    expect(ev.some((e) => e.type === "flee")).toBe(false);
    expect(x.s.active[0].state).not.toBe("flee");
    expect(Object.keys(x.s.active[0])).not.toContain("look");
  });

  it("en sparad promenad med ett djur mitt i ett frys-moment laddas som betande", () => {
    const s = newEngineState(T0);
    const p = simPoint(500, -500);
    s.active.push({ id: "old", species: "hare", seed: 1, cell: cellOf(p), window: windowOf(T0), n: 0, home: p, pos: p, headingDeg: 0, state: "look" as "graze", alarm: 0, disturbed: true, appearedAtMs: T0, look: { phase: "look", untilMs: T0 + 2000 }, nextLookMs: 5, looks: 2 } as never);
    new WorldEngine(s, env);
    expect(s.active[0].state).toBe("graze");
    expect(Object.keys(s.active[0])).not.toContain("look");
    expect(Object.keys(s.active[0])).not.toContain("nextLookMs");
  });
});

describe("spår på kartan", () => {
  it("ett nytt djur får ett spår som leder mot det från spelarens håll, och både spåret och djuret syns (i realtid)", () => {
    const s = newEngineState(T0);
    const e = new WorldEngine(s, env);
    s.budget = 1.4;
    const me = simPoint(-500, -300);
    let t = T0;
    for (let i = 0; i < 5 && !s.active.length; i++) { t += 1000; e.step({ tMs: t, pos: me, tempo: "walk", posOk: true }); }
    const a = s.active[0];
    expect(a).toBeDefined();
    expect(a.trail!.length).toBeGreaterThan(3);
    // Spåret slutar nära djuret och börjar närmare spelaren än djuret är.
    expect(haversineM(a.trail![a.trail!.length - 1], a.pos)).toBeLessThan(25);
    expect(haversineM(a.trail![0], me)).toBeLessThan(haversineM(a.pos, me));
    for (const p of a.trail!) expect(env.blocked(p)).toBe(false);
    expect(haversineM(a.pos, me)).toBeLessThan(BEHAVIOR.trailM);
    expect(e.trails(me).length).toBe(1);
    expect(e.visible(me).length).toBe(1);
  });
});
