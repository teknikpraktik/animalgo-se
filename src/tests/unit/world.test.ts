import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { haversineM, type LatLon } from "@/geo/geometry";
import { ENV_LAYERS, makeEnvironment, safeSpot } from "@/geo/environment";
import { decodeFeatures } from "@/geo/mvt";
import { checkPickPoint, type MapFeature } from "@/geo/point-check";
import { BEHAVIOR, PHOTO, SPAWN, WORLD } from "@/engine/config";
import { GAIT, type SpeciesId } from "@/engine/species";
import { hash32 } from "@/engine/hash";
import { candidates, cellBounds, cellOf, cellsAround, idlePose, windowOf } from "@/engine/world";
import { newEngineState, WorldEngine, type EngineEvent } from "@/engine/engine";
import { simEnvironment, simFeatures, simPoint } from "@/sim/env";

const T0 = Date.UTC(2026, 10, 21, 10, 0, 0);

describe("rutor och tidsfönster", () => {
  it("en punkt ligger i sin ruta, rutorna är ~250 m", () => {
    for (const p of [{ lat: 59.38, lon: 13.5 }, { lat: 55.6, lon: 13.0 }, { lat: 67.85, lon: 20.2 }, { lat: -33.9, lon: 151.2 }]) {
      const b = cellBounds(cellOf(p));
      expect(p.lat >= b.s && p.lat < b.n && p.lon >= b.w && p.lon < b.e).toBe(true);
      expect(haversineM({ lat: b.s, lon: b.w }, { lat: b.n, lon: b.w })).toBeCloseTo(250, 0);
      expect(haversineM({ lat: (b.s + b.n) / 2, lon: b.w }, { lat: (b.s + b.n) / 2, lon: b.e })).toBeGreaterThan(245);
      expect(haversineM({ lat: (b.s + b.n) / 2, lon: b.w }, { lat: (b.s + b.n) / 2, lon: b.e })).toBeLessThan(255);
    }
  });
  it("tidsfönster på 2 h", () => {
    expect(windowOf(T0)).toBe(windowOf(T0 + WORLD.windowMs - 1 - (T0 % WORLD.windowMs)));
    expect(windowOf(T0 + WORLD.windowMs)).toBe(windowOf(T0) + 1);
  });
  it("rutor runt en punkt täcker cirkeln", () => {
    const cs = cellsAround(simPoint(0, 0), 220);
    expect(cs.length).toBeGreaterThanOrEqual(4);
    expect(cs.length).toBeLessThanOrEqual(25);
  });
});

describe("deterministisk värld (syntetisk miljö)", () => {
  const env = simEnvironment();
  it("samma ruta och fönster ger samma individer – även med en separat byggd miljö (två telefoner)", () => {
    const env2 = makeEnvironment(simFeatures());
    const w = windowOf(T0);
    for (const p of [simPoint(-500, -300), simPoint(500, -500), simPoint(-500, 500), simPoint(500, 500)]) {
      const a = candidates(cellOf(p), w, env), b = candidates(cellOf(p), w, env2);
      expect(a).toEqual(b);
      expect(a.length).toBeGreaterThan(0);
      for (const c of a) expect(idlePose(c, T0 + 1_234_567, env)).toEqual(idlePose(c, T0 + 1_234_567, env2));
    }
  });
  it("ett annat fönster ger andra individer", () => {
    const c = cellOf(simPoint(-500, -300));
    const a = candidates(c, windowOf(T0), env).map((x) => x.id), b = candidates(c, windowOf(T0) + 1, env).map((x) => x.id);
    expect(a.some((id) => b.includes(id))).toBe(false);
  });
  it("individer och tomgångsrörelser ligger aldrig i vatten, byggnad, nära större väg eller långt från gångbar linje", () => {
    const w = windowOf(T0);
    let n = 0;
    for (let x = -950; x <= 950; x += 250) for (let y = -950; y <= 950; y += 250) {
      for (const c of candidates(cellOf(simPoint(x, y)), w, env)) {
        for (let k = 0; k <= 7200; k += 300) {
          const p = idlePose(c, w * WORLD.windowMs + k * 1000, env).pos;
          expect(safeSpot(env, p, 60), `${c.id} ${k}s`).toBe(true);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(500);
  });
  it("arterna följer miljön: ingen älg i bebyggelse, ekorre/räv finns där", () => {
    const w = windowOf(T0);
    const urban: string[] = [], forest: string[] = [];
    for (let k = 0; k < 6; k++) for (let x = 50; x < 1000; x += 250) for (let y = 50; y < 1000; y += 250) {
      urban.push(...candidates(cellOf(simPoint(x, y)), w + k, env).filter((c) => env.habitat(c.home) === "urban").map((c) => c.species));
      forest.push(...candidates(cellOf(simPoint(-x, -y)), w + k, env).filter((c) => env.habitat(c.home) === "forest").map((c) => c.species));
    }
    expect(urban).not.toContain("moose");
    expect(urban.some((s) => s === "squirrel" || s === "red_fox")).toBe(true);
    expect(forest).toContain("moose");
    expect(forest.length).toBeGreaterThan(20);
  });
});

describe("tile-fixturer (riktig OSM-data, Karlstad)", () => {
  const FIX = path.join(import.meta.dirname, "..", "fixtures", "mvt");
  const tiles: [number, number][] = [[8804, 4811], [8805, 4811]];
  const feats = tiles.flatMap(([x, y]) => decodeFeatures(new Uint8Array(readFileSync(path.join(FIX, `14-${x}-${y}.pbf`))), 14, x, y, ENV_LAYERS));
  const env = makeEnvironment(feats);
  // Samma objekt som point-check.ts tar emot från kartan (GeoJSON-form).
  const asMap: MapFeature[] = feats.flatMap((f): MapFeature[] => f.type === 3
    ? (f.polygons ?? []).map((rings) => ({ sourceLayer: f.layer, properties: f.props, geometry: { type: "Polygon", coordinates: rings.map((r) => r.map((p) => [p.lon, p.lat])) } }))
    : (f.lines ?? []).map((l) => ({ sourceLayer: f.layer, properties: f.props, geometry: { type: "LineString", coordinates: l.map((p) => [p.lon, p.lat]) } })));
  const START: LatLon = { lat: 59.40731, lon: 13.46753 };

  it("inga djur på vatten, byggnad, större väg eller järnväg – kontrollerat med point-check mot samma tiles", () => {
    let n = 0;
    // 2 fönster × 10 individer per ruta ≥ 4 fönster × 3 som förut (inom tidsgränsen i CI).
    for (let k = 0; k < 2; k++) for (const c of cellsAround(START, 900)) for (const cand of candidates(c, windowOf(T0) + k, env)) {
      for (let s = 0; s <= 7200; s += 600) {
        const p = idlePose(cand, cand.window * WORLD.windowMs + s * 1000, env).pos;
        expect(checkPickPoint(asMap, p), `${cand.id}@${s}`).toBeNull();
        n++;
      }
    }
    expect(n).toBeGreaterThan(300);
  });
  it("flyende djur går aldrig in i spärrade ytor", () => {
    const e = new WorldEngine(newEngineState(T0), env);
    const events: EngineEvent[] = [];
    let p = START;
    // Spring genom området och rakt mot närmaste djur (3 m/s): djuren dyker upp och flyr.
    for (let i = 0; i < 1800; i++) {
      const t = T0 + i * 1000;
      const near = e.s.active.filter((a) => a.state !== "gone" && a.state !== "flee").sort((a, b) => haversineM(a.pos, p) - haversineM(b.pos, p))[0];
      if (near && haversineM(near.pos, p) > 3) { const k = 3 / haversineM(near.pos, p); p = { lat: p.lat + (near.pos.lat - p.lat) * k, lon: p.lon + (near.pos.lon - p.lon) * k }; }
      else if (!near) p = { lat: START.lat + Math.sin(i / 300) * 0.006, lon: START.lon + Math.sin(i / 170) * 0.01 };
      events.push(...e.step({ tMs: t, pos: p, tempo: "run", posOk: true }));
      for (const a of e.s.active) if (a.state !== "gone") expect(env.blocked(a.pos) || env.hazard(a.pos), `${a.id} ${a.state}`).toBe(false);
    }
    expect(events.filter((x) => x.type === "flee").length).toBeGreaterThanOrEqual(3);
  });
});

describe("tomgång: kontinuerlig rörelse med artens fart (fälttest 2)", () => {
  const env = simEnvironment();
  /** Farter (m/s) sekund för sekund under ett fönster, för en individ av arten. */
  const speeds = (species: SpeciesId) => {
    const home = simPoint(-500, 300);
    const c = { id: `g-${species}`, species, home, seed: hash32("gait", species), cell: cellOf(home), window: windowOf(T0), n: 0 };
    const t0 = c.window * WORLD.windowMs, out: number[] = [];
    let prev = idlePose(c, t0, env).pos;
    for (let s = 1; s <= 3600; s++) { const p = idlePose(c, t0 + s * 1000, env).pos; out.push(haversineM(prev, p)); prev = p; }
    return out;
  };
  it("haren står ibland still, går ibland sakta och skuttar ibland fort; igelkotten blir aldrig snabb; räven rör sig nästan hela tiden", () => {
    const hare = speeds("hare");
    expect(hare.filter((v) => v < 0.01).length / hare.length).toBeGreaterThan(0.1);
    expect(hare.some((v) => v > 0.05 && v < 0.8)).toBe(true);
    expect(hare.some((v) => v > 1.5)).toBe(true);
    expect(Math.max(...hare)).toBeLessThanOrEqual(GAIT.hare.mps[1] + 0.01);
    const hog = speeds("hedgehog");
    expect(Math.max(...hog)).toBeLessThanOrEqual(GAIT.hedgehog.mps[1] + 0.01);
    const fox = speeds("red_fox");
    expect(fox.filter((v) => v > 0.05).length / fox.length).toBeGreaterThan(0.5);
  });
});

describe("motorn: budget, upptäckt och flykt", () => {
  const env = simEnvironment();
  const walk = (e: WorldEngine, from: [number, number], to: [number, number], speed: number, tempo: "still" | "sneak" | "walk" | "run", t0: number, ev: EngineEvent[] = []) => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const n = Math.max(1, Math.round(d / speed));
    for (let i = 1; i <= n; i++) ev.push(...e.step({ tMs: t0 + i * 1000, pos: simPoint(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n), tempo, posOk: true }));
    return { t: t0 + n * 1000, ev };
  };
  it("stillastående: GPS-darr ger ingen sträcka, men tiden ger djur i lugn takt (fälttest 2)", () => {
    const e = new WorldEngine(newEngineState(T0), env);
    const ev: EngineEvent[] = [];
    for (let i = 0; i < 1800; i++) ev.push(...e.step({ tMs: T0 + i * 1000, pos: simPoint(-480, -320 + (i % 2) * 2), tempo: "still", posOk: true }));
    expect(e.s.metersWalked).toBe(0);
    const n = ev.filter((x) => x.type === "appear").length;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(Math.ceil(SPAWN.startBudget + 1800 / SPAWN.secondsPerEncounter));
  });
  it("att gå ger möten, och samma promenad ger samma djur på två telefoner", () => {
    const run = () => {
      const e = new WorldEngine(newEngineState(T0), makeEnvironment(simFeatures()));
      return walk(e, [-960, -960], [-960, 960], 1.3, "walk", T0).ev.filter((x) => x.type === "appear");
    };
    const a = run(), b = run();
    expect(a.length).toBeGreaterThanOrEqual(2);
    expect(a).toEqual(b);
  });
  it("djuret dyker upp minst 60 m bort och aldrig i en klump", () => {
    const e = new WorldEngine(newEngineState(T0), env);
    const ev: EngineEvent[] = [];
    walk(e, [-960, -40], [960, -40], 1.3, "walk", T0, ev);
    for (const x of ev) if (x.type === "appear") expect(x.distM).toBeGreaterThanOrEqual(60);
  });
  /** Ett djur rakt fram, och spelaren som går mot det (det kan gå undan) i ett visst tempo tills det är `stopAt` m bort. */
  const approach = (tempo: "sneak" | "walk" | "run", species: SpeciesId = "lynx", stopAt = 30, pause = 0, seed = 1) => {
    const s = newEngineState(T0);
    const e = new WorldEngine(s, env);
    const home = simPoint(500, -500);
    s.active.push({ id: "test", species, seed, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: home, headingDeg: 0, state: "graze", alarm: 0, disturbed: true, appearedAtMs: T0 });
    s.budget = -100; // inga andra djur
    let t = T0;
    const speed = tempo === "sneak" ? 0.6 : tempo === "walk" ? 1.3 : 3;
    let me = simPoint(500, -590);
    for (let i = 0; i < 600; i++) {
      const a = s.active[0], d = haversineM(me, a.pos);
      if (d <= stopAt) break;
      // Med `pause`: stå still `pause` s efter var femte sekund (smyg, stanna, smyg).
      const still = pause > 0 && i % (5 + pause) >= 5;
      if (!still) { const k = Math.min(1, speed / d); me = { lat: me.lat + (a.pos.lat - me.lat) * k, lon: me.lon + (a.pos.lon - me.lon) * k }; }
      t += 1000;
      e.step({ tMs: t, pos: me, tempo: still ? "still" : tempo, posOk: true, tempoFromMotion: true });
      if (s.active[0].state === "flee" || s.active[0].state === "gone") return { fledAt: haversineM(me, s.active[0].pos), e, t, me };
    }
    return { fledAt: null, e, t, me, can: e.canPhotograph(s.active[0], me) };
  };
  // Smygandet är borttaget (2026-12-24): alla djur ska gå att fota om man går fram i vanlig gångtakt.
  it("lodjur, varg, björn och havsörn går att fota i gångtakt (1,3 m/s) i minst 95 % av 50 försök per art", () => {
    for (const sp of ["lynx", "wolf", "brown_bear", "white_tailed_eagle"] as SpeciesId[]) {
      let ok = 0;
      const N = 50;
      for (let seed = 1; seed <= N; seed++) { const r = approach("walk", sp, PHOTO.rangeM - 2, 0, seed * 7919); if (r.fledAt === null && r.can) ok++; }
      expect(ok / N, `${sp}: ${ok}/${N}`).toBeGreaterThanOrEqual(0.95);
    }
  });
  it("varg och havsörn flyr fortfarande om man springer rakt mot dem", () => {
    for (const sp of ["wolf", "white_tailed_eagle"] as SpeciesId[]) for (let seed = 1; seed <= 10; seed++) {
      const r = approach("run", sp, 5, 0, seed * 7919);
      expect(r.fledAt, `${sp} frö ${seed}`).not.toBeNull();
    }
  });
  it("smyg fram till ett lodjur med korta stopp (smyg, stanna, smyg): fotot går att ta", () => {
    const r = approach("sneak", "lynx", PHOTO.rangeM - 2, 5);
    expect(r.fledAt).toBeNull();
    expect(r.can).toBe(true);
  });
  it("vanliga djur är lätta: till ett rådjur räcker det att gå lugnt fram till fotoavståndet", () => {
    const r = approach("walk", "roe_deer", PHOTO.rangeM - 2);
    expect(r.fledAt).toBeNull();
    expect(r.can).toBe(true);
  });
  it("fotoavståndet är detsamma för alla arter och kräver inte att man står still", () => {
    const s = newEngineState(T0), e = new WorldEngine(s, env), home = simPoint(500, -500);
    const a = { id: "x", species: "hedgehog" as SpeciesId, seed: 1, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: home, headingDeg: 0, state: "graze" as const, alarm: 0, disturbed: true, appearedAtMs: T0 };
    expect(e.canPhotograph(a, simPoint(500, -500 - (PHOTO.rangeM - 1)))).toBe(true);
    expect(e.canPhotograph(a, simPoint(500, -500 - (PHOTO.rangeM + 1)))).toBe(false);
    // Fotoavståndet 30 m igen (2026-12-25): kameraknappen visas vid 29 m men inte vid 31 m.
    expect(e.canPhotograph(a, simPoint(500, -529))).toBe(true);
    expect(e.canPhotograph(a, simPoint(500, -531))).toBe(false);
  });
  it("skygga djur (Per): en räv står inte still när man står nära, den går undan", () => {
    const s = newEngineState(T0), e = new WorldEngine(s, env), home = simPoint(500, -500);
    s.active.push({ id: "fox", species: "red_fox", seed: 7, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: home, headingDeg: 0, state: "graze", alarm: 0, disturbed: true, appearedAtMs: T0 });
    s.budget = -100;
    const me = simPoint(500, -510);
    let t = T0;
    for (let i = 0; i < 20; i++) { t += 1000; e.step({ tMs: t, pos: me, tempo: "still", posOk: true, tempoFromMotion: true }); }
    const a = s.active[0];
    expect(a.state).not.toBe("gone");
    expect(haversineM(me, a.pos)).toBeGreaterThan(15);
  });
  it("ett stört djur långt från spelaren strövar omkring i stället för att stå på samma fläck", () => {
    const s = newEngineState(T0), e = new WorldEngine(s, env), home = simPoint(500, -500);
    s.active.push({ id: "fox", species: "red_fox", seed: 3, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: home, headingDeg: 0, state: "graze", alarm: 0, disturbed: true, appearedAtMs: T0 });
    s.budget = -100;
    const me = simPoint(500, -650);
    let t = T0, moved = 0, prev = home;
    for (let i = 0; i < 120; i++) { t += 1000; e.step({ tMs: t, pos: me, tempo: "still", posOk: true }); moved += haversineM(prev, s.active[0].pos); prev = s.active[0].pos; }
    expect(moved).toBeGreaterThan(20);
    expect(haversineM(home, s.active[0].pos)).toBeLessThan(90);
  });
  it("efter ett foto går djuret iväg bort från spelaren och försvinner (Per)", () => {
    const s = newEngineState(T0), e = new WorldEngine(s, env), home = simPoint(500, -500);
    s.active.push({ id: "deer", species: "roe_deer", seed: 5, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: home, headingDeg: 0, state: "graze", alarm: 0, disturbed: true, appearedAtMs: T0 });
    s.budget = -100;
    const me = simPoint(500, -530);
    expect(e.leave("deer", me, T0)).toBe(true);
    expect(e.canPhotograph(s.active[0], me)).toBe(false);
    let t = T0, far = 0;
    const ev: EngineEvent[] = [];
    for (let i = 0; i < 120 && s.active[0]?.state !== "gone"; i++) { t += 1000; ev.push(...e.step({ tMs: t, pos: me, tempo: "still", posOk: true })); if (s.active[0]) far = Math.max(far, haversineM(me, s.active[0].pos)); }
    expect(ev.some((x) => x.type === "gone" && x.id === "deer" && x.reason === "left")).toBe(true);
    expect(far).toBeGreaterThan(45);
  });
  it("ett djur som springer iväg stannar en kort bit bort med flyktvägen som spår; sista gången går det bort på kartan och tonas bort (ovanligt: 2 flykter)", () => {
    const r = approach("run", "wild_boar", 5);
    expect(r.fledAt).not.toBeNull();
    let t = r.t;
    const me = simPoint(500, -560);
    for (let i = 0; i < 60; i++) { t += 1000; r.e.step({ tMs: t, pos: me, tempo: "still", posOk: true }); }
    const a = r.e.s.active.find((x) => x.id === "test")!;
    expect(a).toBeDefined();
    expect(a.state).not.toBe("gone");
    expect(a.flees).toBe(1);
    const far = haversineM(a.pos, simPoint(500, -500));
    expect(far).toBeGreaterThan(BEHAVIOR.fleeDistM[0] - 5);
    expect(far).toBeLessThan(BEHAVIOR.fleeDistM[1] + 5);
    expect(r.e.trails(me).some((x) => x.id === "test")).toBe(true);
    // Spring rakt mot det igen: nu springer det, och sedan går det vidare bort på kartan (tonas bort) i stället för att bara försvinna (Per 2026-12-25).
    let p = me, leaveFrom: LatLon | null = null, leaveTo: LatLon | null = null;
    for (let i = 0; i < 120 && r.e.s.active.find((x) => x.id === "test")?.state !== "gone" && r.e.s.active.some((x) => x.id === "test"); i++) {
      t += 1000;
      const v = r.e.s.active.find((x) => x.id === "test")!;
      if (v.state === "leave") { leaveFrom ??= v.pos; leaveTo = v.pos; }
      if (v.state !== "flee" && haversineM(p, v.pos) > 8) { const k = 2 / haversineM(p, v.pos); p = { lat: p.lat + (v.pos.lat - p.lat) * k, lon: p.lon + (v.pos.lon - p.lon) * k }; }
      r.e.step({ tMs: t, pos: p, tempo: "run", posOk: true, tempoFromMotion: true });
    }
    const after = r.e.s.active.find((x) => x.id === "test");
    expect(after === undefined || after.state === "gone").toBe(true);
    expect(leaveFrom).not.toBeNull();
    expect(haversineM(leaveFrom!, leaveTo!)).toBeGreaterThan(10);
  });
  it("ett sällsynt djur som springer iväg första gången stannar en bit bort och försvinner inte (2 flykter)", () => {
    const r = approach("run", "lynx", 5);
    expect(r.fledAt).not.toBeNull();
    let t = r.t;
    for (let i = 0; i < 60; i++) { t += 1000; r.e.step({ tMs: t, pos: simPoint(500, -560), tempo: "still", posOk: true }); }
    const a = r.e.s.active.find((x) => x.id === "test");
    expect(a).toBeDefined();
    expect(a!.state).not.toBe("gone");
    expect(a!.flees).toBe(1);
  });
  it("tillståndet går att spara och återställa (JSON) utan att något ändras", () => {
    const e = new WorldEngine(newEngineState(T0), env);
    const { t } = walk(e, [-960, -960], [-960, 0], 1.3, "walk", T0);
    const copy = new WorldEngine(JSON.parse(JSON.stringify(e.s)), env);
    const a = walk(e, [-960, 0], [-500, 0], 1.3, "walk", t).ev, b = walk(copy, [-960, 0], [-500, 0], 1.3, "walk", t).ev;
    expect(a).toEqual(b);
  });
});
