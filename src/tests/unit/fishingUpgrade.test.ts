import { describe, expect, it } from "vitest";
import { FISH_GAME, FISH_RULES, activeNibble, castTarget, fishInput, fishStep, initialFish, type FishRules, type FishState } from "@/play/fishingGame";
import { FISH_SCENARIOS, scenarioState } from "@/play/fishingScenarios";
import { FISH_BITE } from "@/engine/fishing";

/** Upprepbar slump med frö (mulberry32). */
const rng = (seed: number) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

type Strategy = (s: FishState) => number;
const smart: Strategy = (s) => (s.rushing ? 0 : s.tension > 0.85 ? 0.4 : 1.4);

/** En drillning från hugget till slutet: andel i land, andel linbrott och medeltid till land (s). */
function fights(rules: FishRules, strength: number, strat: Strategy, { n = 200, dt = 16.67, tempo = 1 } = {}) {
  let land = 0, snap = 0, other = 0, time = 0;
  for (let i = 0; i < n; i++) {
    const r = rng(i + 1);
    let s = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 2, strength, tempo }, rules, r);
    s = { ...s, biteAtMs: 1000, nibbleAtMs: [], nibbleKind: [] };
    while (s.phase !== "bite") s = fishStep(s, dt, 0, rules, r);
    s = fishInput(s, { kind: "hook" }, rules, r);
    let t = 0;
    while (s.phase === "fight" && t < 120_000) { s = fishStep(s, dt, strat(s), rules, r); t += dt; }
    if (s.phase === "landed") { land++; time += t; } else if (s.phase === "snapped") snap++; else other++;
  }
  return { land: land / n, snap: snap / n, other, meanS: land ? time / land / 1000 : NaN };
}

describe("fiskeuppgraderingen: spelmodellen", () => {
  const adult = FISH_RULES.adult, child = FISH_RULES.child;

  it("svårighetsgraden är oförändrad (jämfört med mätningen före uppgraderingen)", () => {
    // Före: smart vevning landar alla (15,6 s vid styrka 0,5), jämn vevning 1,2 v/s ger linbrott för 71 % vid 0,5 och alla vid 0,95,
    // barnens jämna vevning landar alla, och hård vevning (3 v/s) ger alltid linbrott för vuxna.
    const a = fights(adult, 0.5, smart);
    expect(a.land).toBeGreaterThan(0.97);
    expect(a.meanS).toBeGreaterThan(13);
    expect(a.meanS).toBeLessThan(18);
    const steady = fights(adult, 0.5, () => 1.2);
    expect(steady.snap).toBeGreaterThan(0.55);
    expect(steady.snap).toBeLessThan(0.85);
    expect(fights(adult, 0.95, () => 1.2).snap).toBe(1);
    expect(fights(adult, 0.2, () => 3).snap).toBe(1);
    expect(fights(child, 0.95, () => 1.2).land).toBe(1);
    const slow = fights(adult, 0.5, () => 0.8);
    expect(slow.land).toBe(1);
    expect(slow.meanS).toBeGreaterThan(19);
    expect(slow.meanS).toBeLessThan(25);
  });

  it("alla arter och storlekar går att få in med lugn vevning, i båda lägena (Per 2026-12-29: vissa fiskar gick inte att hala in)", () => {
    // Släpper veven under rusningarna, med 0,4 s reaktionstid, och vevar 0,5 varv/s däremellan. Förut tog den stora laxen all lina i 96 % av fallen.
    for (const rules of [adult, child]) for (const [sp, b] of Object.entries(FISH_BITE)) for (const size of [1, 1.3]) for (let i = 0; i < 40; i++) {
      const r = rng(i + 1), seen: boolean[] = [];
      let s = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 3, strength: b.strength, tempo: b.tempo, jumpy: b.jumpy, size }, rules, r);
      s = fishInput({ ...s, phase: "bite", inPhaseMs: 0 }, { kind: "hook" }, rules, r);
      let t = 0;
      for (; s.phase === "fight" && t < 120_000; t += 50) { seen.push(s.rushing); s = fishStep(s, 50, seen[Math.max(0, seen.length - 9)] ? 0 : 0.5, rules, r); }
      expect(s.phase, `${sp} ${size} frö ${i}`).toBe("landed");
    }
  });

  it("ingen ny slump att tappa fisken: drillningen slutar bara i land eller med linbrott", () => {
    for (const strat of [smart, () => 1.2, () => 0, () => 3]) expect(fights(adult, 0.6, strat, { n: 80 }).other).toBe(0);
  });

  it("samma inmatning ger jämförbart resultat vid 30 och 60 bilder per sekund", () => {
    for (const [st, strat] of [[0.5, smart], [0.5, () => 1.2], [0.95, smart]] as const) {
      const a = fights(adult, st, strat, { dt: 1000 / 60, n: 150 }), b = fights(adult, st, strat, { dt: 1000 / 30, n: 150 });
      expect(Math.abs(a.land - b.land)).toBeLessThan(0.1);
      if (a.land > 0.5) expect(Math.abs(a.meanS - b.meanS) / a.meanS).toBeLessThan(0.1);
    }
  });

  it("slumpen dras bara vid händelser, inte per bildruta", () => {
    const count = (dt: number) => {
      let calls = 0;
      const base = rng(7), r = () => { calls++; return base(); };
      let s = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 2, strength: 0.5 }, adult, r);
      s = { ...s, biteAtMs: 500, nibbleAtMs: [], nibbleKind: [] };
      while (s.phase !== "bite") s = fishStep(s, dt, 0, adult, r);
      s = fishInput(s, { kind: "hook" }, adult, r);
      calls = 0;
      for (let t = 0; t < 10_000 && s.phase === "fight"; t += dt) s = fishStep(s, dt, 0.5, adult, r);
      return calls;
    };
    const a = count(1000 / 60), b = count(1000 / 30);
    expect(a).toBeLessThan(40);
    expect(Math.abs(a - b)).toBeLessThanOrEqual(4);
  });

  it("ett kort tryck kastar som förut; ett långtryck kastar längre, inom den spelbara ytan", () => {
    const at = (power?: number) => fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.6, waterDistM: 10, tier: 1, power }, adult, () => 0.5);
    expect(at().castM).toBe(at(0).castM);
    expect(at(0).castM).toBeCloseTo(10 + 2 + 18 * 0.4, 5);
    expect(at(1).castM).toBeGreaterThan(at(0.5).castM);
    expect(at(0.5).castM).toBeGreaterThan(at(0).castM);
    expect(at(1).castM).toBeLessThanOrEqual(10 + FISH_GAME.castExtraM[1]);
    expect(castTarget(0.5, 0.6, 1).y).toBe(FISH_GAME.castTopY);
    expect(castTarget(1.4, -1, 0)).toEqual({ x: 1, y: FISH_GAME.castTopY });
  });

  it("smånappen har olika slag (vuxenläget), och barnläget har inga", () => {
    const kinds = new Set<string>();
    for (let i = 1; i < 60; i++) {
      const s = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.5, waterDistM: 10, tier: 2 }, adult, rng(i));
      expect(s.nibbleKind.length).toBe(s.nibbleAtMs.length);
      s.nibbleKind.forEach((k) => kinds.add(k));
      expect(fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.5, waterDistM: 10, tier: 2 }, child, rng(i)).nibbleAtMs).toEqual([]);
    }
    expect([...kinds].sort()).toEqual(["dip", "drag", "shiver"]);
    const s = { ...fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.5, waterDistM: 10, tier: 2 }, adult, rng(1)), phase: "float" as const, inPhaseMs: 1100, nibbleAtMs: [1000], nibbleKind: ["dip" as const] };
    expect(activeNibble(s)).toEqual({ kind: "dip", t: 100 / 350 });
    expect(activeNibble({ ...s, inPhaseMs: 1400 })).toBeNull();
  });

  it("slirbromsen: linan matas ut bara när fisken tar mer än man vevar in", () => {
    const sc = scenarioState("rush", adult, { strength: 0.5, tempo: 1 });
    const out = fishStep(sc, 16.67, 0, adult, rng(1));
    expect(out.lineOutMps).toBeGreaterThan(1);
    expect(out.lineM).toBeGreaterThan(sc.lineM);
    expect(fishStep(sc, 16.67, 1.5, adult, rng(1)).lineOutMps).toBe(0);
    expect(fishStep(scenarioState("slack", adult, { strength: 0.5, tempo: 1 }), 16.67, 0, adult, rng(1)).lineOutMps).toBeLessThan(0.2);
  });

  it("fisken växlar mellan rusning, sidodrag, vila och mot spelaren, och tröttnar", () => {
    const r = rng(3);
    let s = scenarioState("slack", adult, { strength: 0.5, tempo: 1 });
    const modes = new Set<string>();
    let maxStep = 0;
    for (let t = 0; t < 40_000 && s.phase === "fight"; t += 16.67) {
      const prevX = s.sideX;
      s = fishStep({ ...s, lineM: 30 }, 16.67, s.rushing ? 0 : 0.6, adult, r);
      modes.add(s.mode);
      maxStep = Math.max(maxStep, Math.abs(s.sideX - prevX));
    }
    expect([...modes].sort()).toEqual(["rest", "rush", "side", "toward"]);
    expect(s.stamina).toBeLessThan(0.3);
    expect(maxStep).toBeLessThan(0.05); // mjukt i sidled, inga hopp
  });

  it("arterna slåss olika: abborren rycker kort, gäddan rusar länge", () => {
    const rushLen = (sp: "perch" | "pike") => {
      const b = FISH_BITE[sp], r = rng(11), lens: number[] = [];
      let s = scenarioState("slack", adult, { strength: b.strength, tempo: b.tempo }), cur = 0;
      for (let t = 0; t < 120_000; t += 16.67) {
        s = fishStep({ ...s, lineM: 30, stamina: 1 }, 16.67, 0, adult, r);
        if (s.rushing) cur += 16.67; else if (cur) { lens.push(cur); cur = 0; }
      }
      return lens.reduce((a, b) => a + b, 0) / lens.length;
    };
    expect(rushLen("pike")).toBeGreaterThan(rushLen("perch") * 2);
  });

  it("testlägena börjar i rätt fas och slutar som de ska", () => {
    const fish = { strength: 0.35, tempo: 0.65 };
    for (const n of FISH_SCENARIOS) expect(scenarioState(n, adult, fish).phase).toMatch(/float|bite|fight|landed/);
    const after = (n: (typeof FISH_SCENARIOS)[number], ms: number, crank = 0) => {
      let s = scenarioState(n, adult, fish);
      for (let t = 0; t < ms; t += 16.67) s = fishStep(s, 16.67, crank, adult, rng(5));
      return s.phase;
    };
    expect(after("wait", 5000)).toBe("float");
    expect(after("bite", 1800)).toBe("bite");
    expect(after("snap", 3000)).toBe("snapped");
    expect(after("lost", 1000)).toBe("missed");
    expect(scenarioState("landed", adult, fish).phase).toBe("landed");
  });
});
