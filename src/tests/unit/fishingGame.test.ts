import { describe, expect, it } from "vitest";
import { CrankMeter, FISH_GAME, FISH_RULES, fishInput, fishStep, initialFish, type FishRules, type FishState } from "@/play/fishingGame";

/** Upprepbar slump. */
const seq = (...xs: number[]) => { let i = 0; return () => xs[i++ % xs.length]; };
const run = (s: FishState, ms: number, turns: number | ((s: FishState) => number), rules: FishRules, rand = seq(0.5), stopAt = "") => {
  for (let t = 0; t < ms; t += 50) { s = fishStep(s, 50, typeof turns === "number" ? turns : turns(s), rules, rand); if (["landed", "snapped", "missed", "empty", stopAt].includes(s.phase)) break; }
  return s;
};
const cast = (rules: FishRules, rand: () => number, y = 0.5) => fishStep(fishInput(initialFish(), { kind: "cast", x: 0.5, y, waterDistM: 20, tier: 2 }, rules, rand), FISH_GAME.flightMs, 0, rules, rand);

describe("fiskevyn", () => {
  const adult = FISH_RULES.adult, child = FISH_RULES.child;
  it("kastet når vattnet och längre ju högre upp man trycker", () => {
    const near = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 1, waterDistM: 20, tier: 1 }, adult, seq(0.1));
    const far = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0, waterDistM: 20, tier: 1 }, adult, seq(0.1));
    expect(near.castM).toBe(22);
    expect(far.castM).toBe(40);
    expect(near.phase).toBe("flight");
  });
  it("ingen napp: flötet ligger, och efter en stund är kastet tomt", () => {
    const s = cast(adult, seq(0.99));
    expect(s.phase).toBe("float");
    expect(s.biteAtMs).toBeNull();
    expect(run(s, FISH_GAME.idleMs + 100, 0, adult).phase).toBe("empty");
  });
  it("vevar man in utan napp blir kastet tomt", () => {
    expect(run(cast(adult, seq(0.99)), 30_000, 1.5, adult).phase).toBe("empty");
  });
  it("napp som inte huggs: fisken släpper efter fönstret, som är längre i barnläget", () => {
    const bite = (rules: FishRules) => run(cast(rules, seq(0.1, 0.5, 0)), 20_000, 0, rules, seq(0.5), "bite");
    expect(bite(adult).phase).toBe("bite");
    const a = fishStep(bite(adult), adult.hookWindowMs, 0, adult);
    expect(a.phase).toBe("missed");
    const c = fishStep(bite(child), adult.hookWindowMs, 0, child);
    expect(c.phase).toBe("bite");
  });
  it("hugg på ett nafs skrämmer fisken (vuxenläget)", () => {
    // Slump: napp (0.1), väntan, två nafs (0.7 → 2), deras tider.
    let s = cast(adult, seq(0.1, 0.9, 0.7, 0.1, 0.2));
    expect(s.nibbleAtMs.length).toBe(2);
    s = run(s, s.nibbleAtMs[0] + 100, 0, adult);
    expect(s.twitch).toBe(true);
    expect(fishInput(s, { kind: "hook" }, adult).phase).toBe("missed");
  });
  it("barnläget har inga nafs", () => {
    expect(cast(child, seq(0.1, 0.9, 0.7, 0.1, 0.2)).nibbleAtMs).toEqual([]);
  });
  const hooked = (rules: FishRules) => fishInput(run(cast(rules, seq(0.1, 0.5, 0)), 20_000, 0, rules, seq(0.5), "bite"), { kind: "hook" }, rules, seq(0.5));
  it("vevar man lugnt och pausar under rusningarna kommer fisken i land", () => {
    const s = run(hooked(adult), 120_000, (x) => (x.rushing || x.tension > 0.9 ? 0 : 1.3), adult);
    expect(s.phase).toBe("landed");
  });
  it("vevar man för fort genom rusningarna går linan av", () => {
    const s = run(hooked(adult), 120_000, 3, adult);
    expect(s.phase).toBe("snapped");
  });
  it("vevar man inte alls tar fisken linan till slut, och den går av", () => {
    expect(run(hooked(adult), 300_000, 0, adult).phase).toBe("snapped");
  });
  it("barnläget förlåter samma vevande som får linan att gå av för en vuxen", () => {
    const steady = 1.6;
    expect(run(hooked(adult), 120_000, steady, adult).phase).toBe("snapped");
    expect(run(hooked(child), 120_000, steady, child).phase).toBe("landed");
  });
});

describe("veven", () => {
  it("medurs ger varv per sekund, bakåt räknas inte", () => {
    const m = new CrankMeter();
    for (let i = 0; i <= 40; i++) { const a = (i / 20) * Math.PI * 2; m.move(Math.cos(a) * 50, Math.sin(a) * 50, i * 50); }
    expect(m.turnsPerS(2000)).toBeGreaterThan(0.8);
    expect(m.turnsPerS(2000)).toBeLessThan(1.1);
    const b = new CrankMeter();
    for (let i = 0; i <= 40; i++) { const a = -(i / 20) * Math.PI * 2; b.move(Math.cos(a) * 50, Math.sin(a) * 50, i * 50); }
    expect(b.turnsPerS(2000)).toBe(0);
  });
  it("lugn vevning (0,5 varv/s) mäts rätt vid 60 och 20 rörelser per sekund", () => {
    for (const hz of [60, 20]) {
      const m = new CrankMeter();
      for (let i = 0; i <= 4 * hz; i++) { const a = (i / hz) * 0.5 * Math.PI * 2; m.move(Math.cos(a) * 50, Math.sin(a) * 50, (i * 1000) / hz); }
      expect(m.turnsPerS(4000)).toBeGreaterThan(0.45);
      expect(m.turnsPerS(4000)).toBeLessThan(0.55);
    }
  });
  it("varvtalet avtar när fingret står still", () => {
    const m = new CrankMeter();
    for (let i = 0; i <= 20; i++) { const a = (i / 20) * Math.PI * 2; m.move(Math.cos(a) * 50, Math.sin(a) * 50, i * 50); }
    expect(m.turnsPerS(1000 + 600)).toBe(0);
  });
});
