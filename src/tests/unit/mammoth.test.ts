import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { haversineM, type LatLon } from "@/geo/geometry";
import { openDb } from "@/storage/idb";
import { Repo } from "@/storage/repo";
import { WalkSession } from "@/play/session";
import { simEnvironment, simFeatures, simPoint, SIM_ORIGIN } from "@/sim/env";
import { makeEnvironment, type Environment } from "@/geo/environment";
import { cameraCloseReason } from "@/play/cameraRules";
import { pickPhotoTarget } from "@/play/session";
import { fromLocal } from "@/geo/geometry";
import { ALL_SPECIES, SECRET_SPECIES, SPECIES, photoRange } from "@/engine/species";
import { MAMMOTH, PHOTO, SPAWN } from "@/engine/config";
import { newEngineState, WorldEngine } from "@/engine/engine";
import { LevelIndex, SECRET_RESERVE_M2, levelForArea } from "@/engine/levels";
import { NATURE, cellOf, chooseSecretHome, idlePose, windowOf, type Resident } from "@/engine/world";
import type { Reserve } from "@/geo/reserves/reserves";
import { applyImport, exportProfile, parseImport } from "@/storage/transfer";

/** Ett kvadratiskt reservat på `ha` hektar kring (cx, cy) i den syntetiska miljön. */
function square(id: string, cx: number, cy: number, ha: number): Reserve {
  const h = Math.sqrt(ha * 10_000) / 2;
  const ring = [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]].map(([x, y]) => { const p = fromLocal(SIM_ORIGIN, { x, y }); return [p.lon, p.lat] as [number, number]; });
  return { id, rings: [ring], areaM2: ha * 10_000, createdAt: 0, updatedAt: 0 };
}

let dbn = 0;
async function setup(reserves: Reserve[], t0 = Date.UTC(2026, 5, 1, 12, 0, 0), name = `animal-go-test-mammoth-${++dbn}`) {
  const db = await openDb(indexedDB, name);
  const repo = new Repo(db);
  let t = t0, n = 0;
  const logs: { event: string; data?: Record<string, unknown> }[] = [];
  const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => simEnvironment(), now: () => t, newId: () => `id${++n}`, onLog: (event, data) => logs.push({ event, data }) });
  await s.init("sv");
  const pid = s.getView().profile!.id;
  if (reserves.length) { await repo.replaceReserves(pid, reserves); await s.init("sv"); }
  const fix = (p: LatLon) => s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
  /** Stå och gå lite på stället (1 fix/s) i `s` sekunder kring (x, y). */
  const stay = async (x: number, y: number, secs = 40) => { for (let i = 0; i < secs; i++) { t += 1000; fix(simPoint(x + (i % 4), y)); if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0)); } await new Promise((r) => setTimeout(r, 0)); };
  return { db, repo, s, pid, logs, fix, stay, now: () => t, name };
}
/** Hemmet följer reglerna (tillägget, del 3): naturmark i reservatet, inte bebyggelse, minst 100 m till hus, högst 80 m till en stig. */
function expectNatureHome(env: Environment, home: LatLon) {
  expect(NATURE.has(env.habitat(home))).toBe(true);
  expect(env.inUrban(home)).toBe(false);
  expect(env.buildingDistM(home, MAMMOTH.buildingM)).toBe(Infinity);
  expect(env.walkableDistM(home, MAMMOTH.pathM)).toBeLessThanOrEqual(MAMMOTH.pathM);
}
const mammoths = (s: WalkSession) => s.getView().animals.filter((a) => a.species === "mammoth");

describe("mammuten, det hemliga diamantdjuret", () => {
  it("finns inte bland de vanliga arterna och är diamant, 4 m hög", () => {
    expect(ALL_SPECIES).not.toContain("mammoth");
    expect(SECRET_SPECIES).toEqual(["mammoth"]); // regnbågsöringen var hemlig 2026-12-26 och är guld sedan 2026-12-27
    expect(SPECIES.mammoth.rarity).toBe("legendary");
    expect(SPECIES.mammoth.heightM).toBe(4);
    // 500 ha sedan 2026-12-27 (den ullhåriga noshörningen; förut 250 ha). Arealen jämförs i m² före avrundning.
    expect(SECRET_RESERVE_M2).toBe(5_000_000);
    expect(levelForArea(4_999_999.99)).toBe(6);
    expect(levelForArea(5_000_000)).toBe(7);
    expect(levelForArea(5_000_000.01)).toBe(7);
  });

  it("499,99 ha: ingen; 500 ha och 500,01 ha: exakt en, med meddelande och sparad som inflyttad", async () => {
    const a = await setup([square("r1", -500, 300, 499.99)]);
    await a.s.start(); await a.stay(-500, 300, 60);
    expect(mammoths(a.s)).toHaveLength(0);
    expect((await a.repo.residents(a.pid)).some((r) => r.species === "mammoth")).toBe(false);
    a.db.close();

    const c = await setup([square("r1", -500, 300, 500.01)]);
    await c.s.start(); await c.stay(-500, 300, 60);
    expect(mammoths(c.s)).toHaveLength(1);
    c.db.close();

    const b = await setup([square("r1", -500, 300, 500)]);
    await b.s.start(); await b.stay(-500, 300, 60);
    expect(mammoths(b.s)).toHaveLength(1);
    const saved = (await b.repo.residents(b.pid)).filter((r) => r.species === "mammoth");
    expect(saved).toHaveLength(1);
    // Spelaren står i parken; hemmet hamnar i skogen (naturmark), inte i parken eller bland husen.
    expectNatureHome(simEnvironment(), saved[0].home);
    expect(b.logs.some((l) => l.event === "secret_moved_in")).toBe(true);
    // Fler minuter i reservatet ger ingen andra mammut.
    await b.stay(-480, 320, 120);
    expect((await b.repo.residents(b.pid)).filter((r) => r.species === "mammoth")).toHaveLength(1);
    expect(mammoths(b.s)).toHaveLength(1);
    b.db.close();
  });

  it("meddelandet nämner inte arten", async () => {
    const b = await setup([square("r1", -500, 300, 510)]);
    await b.s.start();
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) { await b.stay(-500, 300, 1); const n = b.s.getView().notice; if (n) seen.push(n.key); }
    expect(seen).toContain("walk.secretMovedIn");
    expect(seen).not.toContain("walk.movedInUnknown");
    expect(seen).not.toContain("walk.movedIn");
    expect(seen).not.toContain("walk.levelSpecies");
    b.db.close();
  });

  it("två reservat på 300 ha: ingen (gränsen gäller ett reservat, inte summan)", async () => {
    const a = await setup([square("r1", -500, 300, 300), square("r2", 500, -500, 300)]);
    await a.s.start(); await a.stay(-500, 300, 60); await a.stay(500, -500, 60);
    expect((await a.repo.residents(a.pid)).some((r) => r.species === "mammoth")).toBe(false);
    a.db.close();
  });

  it("finns kvar efter omstart, när reservat växer ihop, och efter export och import", async () => {
    const a = await setup([square("r1", -500, 300, 500)]);
    await a.s.start(); await a.stay(-500, 300, 60);
    const id = mammoths(a.s)[0]?.id;
    expect(id).toBeDefined();
    a.s.onPageHide(); await new Promise((r) => setTimeout(r, 20)); a.db.close();

    // Omstart.
    const b = await setup([], a.now(), a.name);
    if (b.s.getView().stage !== "walking") await b.s.start();
    await b.stay(-500, 300, 20);
    expect(mammoths(b.s).map((x) => x.id)).toEqual([id]);
    // Reservaten växer ihop till ett nytt med ett annat id: mammuten bor kvar.
    await b.repo.replaceReserves(b.pid, [square("merged", -400, 300, 600)]);
    b.s.onPageHide(); await new Promise((r) => setTimeout(r, 20)); b.db.close();
    const c = await setup([], b.now(), a.name);
    if (c.s.getView().stage !== "walking") await c.s.start();
    await c.stay(-500, 300, 20);
    expect(mammoths(c.s).map((x) => x.id)).toEqual([id]);
    expect((await c.repo.residents(c.pid)).filter((r) => r.species === "mammoth")).toHaveLength(1);

    // Export och import till en ny profil.
    const { bytes } = await exportProfile(c.repo, c.pid, "test", c.now());
    const p = await applyImport(c.repo, parseImport(bytes), { mode: "new", newId: "imported" });
    expect((await c.repo.residents(p.id)).filter((r) => r.species === "mammoth")).toHaveLength(1);
    c.db.close();
  });
});

describe("ullhårig noshörning i stället för mammut (2026-12-27): sparade spel", () => {
  const bytesOf = async (b: Blob) => Array.from(new Uint8Array(await b.arrayBuffer()));
  /** Exportera och importera över samma profil: "ladda och spara". */
  const roundTrip = async (repo: Repo, pid: string, t: number) => {
    const { bytes } = await exportProfile(repo, pid, "test", t);
    return applyImport(repo, parseImport(bytes), { mode: "replace", profileId: pid });
  };

  it("gammal sparfil med mammut (reservat 300 ha): djuret, observationen och fotots pixlar finns kvar efter två laddningar och sparningar", async () => {
    const a = await setup([square("r1", -500, 300, 300)]);
    const pixels = new Uint8Array(64).map((_, i) => (i * 37) & 255);
    await a.repo.savePhoto({ id: "ph1", createdAt: 1, blob: new Blob([pixels], { type: "image/jpeg" }), width: 8, height: 8, profileId: a.pid });
    await a.repo.addObservation({ id: "o1", profileId: a.pid, walkId: "w1", animalId: "xold", species: "mammoth", photoId: "ph1", stars: 3, distM: 40, tMs: 5, lat: SIM_ORIGIN.lat, lon: SIM_ORIGIN.lon });
    await a.repo.saveResidents(a.pid, [{ id: "xold", species: "mammoth", home: simPoint(-500, 300), reserveId: "r1", since: 1, reason: "secret" }]);
    for (let i = 0; i < 2; i++) await roundTrip(a.repo, a.pid, a.now());
    expect((await a.repo.residents(a.pid)).filter((r) => r.species === "mammoth").map((r) => r.id)).toEqual(["xold"]);
    const obs = await a.repo.observations(a.pid);
    expect(obs.map((o) => [o.species, o.photoId])).toEqual([["mammoth", "ph1"]]);
    const ph = await a.repo.photo(obs[0].photoId);
    expect(await bytesOf(ph!.blob)).toEqual(Array.from(pixels));
    // Djuret bor kvar fast reservatet är under den nya gränsen (framsteg behålls), och det kommer ingen andra.
    await a.s.init("sv"); await a.s.start(); await a.stay(-500, 300, 40);
    expect(mammoths(a.s).map((m) => m.id)).toEqual(["xold"]);
    expect((await a.repo.residents(a.pid)).filter((r) => r.species === "mammoth")).toHaveLength(1);
    a.db.close();
  });

  it("gammal sparfil utan mammut (reservat 300 ha): inget djur flyttar in förrän reservatet är 500 ha", async () => {
    const a = await setup([square("r1", -500, 300, 300)]);
    for (let i = 0; i < 2; i++) await roundTrip(a.repo, a.pid, a.now());
    await a.s.init("sv"); await a.s.start(); await a.stay(-500, 300, 60);
    expect(mammoths(a.s)).toHaveLength(0);
    expect((await a.repo.residents(a.pid)).some((r) => r.species === "mammoth")).toBe(false);
    a.db.close();
  });

  it("ny sparfil: ett reservat på 500 ha ger djuret, som finns kvar efter två laddningar och sparningar", async () => {
    const a = await setup([square("r1", -500, 300, 500)]);
    await a.s.start(); await a.stay(-500, 300, 60);
    const id = mammoths(a.s)[0]?.id;
    expect(id).toBeDefined();
    a.s.onPageHide(); await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 2; i++) await roundTrip(a.repo, a.pid, a.now());
    expect((await a.repo.residents(a.pid)).filter((r) => r.species === "mammoth").map((r) => r.id)).toEqual([id]);
    a.db.close();
  });

  it("namn, ljud, röst och bilder är noshörningens; ingen mammutfil används", async () => {
    const { sv } = await import("@/i18n/sv");
    const { en } = await import("@/i18n/en");
    const { sampleUrl } = await import("@/audio/samples");
    const { speciesLine, factLine } = await import("@/audio/voice");
    const { readFileSync, existsSync } = await import("node:fs");
    expect(sv["species.mammoth"]).toBe("Ullhårig noshörning");
    expect(en["species.mammoth"]).toBe("Woolly rhinoceros");
    expect(`${sv["about.mammoth.1"]} ${sv["about.mammoth.2"]}`).toBe("Den ullhåriga noshörningen levde under istiden. Med sitt långa främre horn kunde den skrapa undan snö för att komma åt växter.");
    expect(sampleUrl("mammoth")).toBe("/sounds/woolly_rhino.mp3");
    expect([speciesLine("mammoth"), factLine("mammoth")]).toEqual(["name_woolly_rhino", "fact_woolly_rhino"]);
    const man = JSON.parse(readFileSync("public/animals/manifest.json", "utf8")).species.mammoth;
    const srcs = Object.values(man.views as Record<string, Record<string, { src: string }>>).flatMap((v) => Object.values(v).map((x) => x.src));
    expect(man.placeholder).toBe(false);
    for (const src of srcs) { expect(src).toMatch(/^\/animals\/woolly_rhino\//); expect(existsSync(`public${src}`)).toBe(true); }
    expect(new Set(srcs).size).toBe(4); // sida, framsnett, framifrån, bakifrån
    for (const f of ["public/animals/mammoth", "public/sounds/mammoth.mp3", "public/voice/sv/name_mammoth.mp3", "public/voice/en/fact_mammoth.mp3"]) expect(existsSync(f), f).toBe(false);
  });
});

describe("mammuten i motorn", () => {
  const env = simEnvironment();
  const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
  const home = simPoint(-500, 300);
  const reserve = square("r1", -500, 300, 300);
  const res: Resident = { id: "xm", species: "mammoth", home, reserveId: "r1", since: T0, reason: "secret" };
  const engine = () => {
    const s = newEngineState(T0);
    const e = new WorldEngine(s, env, { key: "p", levels: new LevelIndex([reserve]), residents: [res] });
    return { s, e };
  };

  it("dyker upp även när sex andra djur är aktiva och budgeten är noll, och syns oavsett avstånd i reservatet", () => {
    const { s, e } = engine();
    for (let i = 0; i < SPAWN.maxActive; i++) s.active.push({ id: `a${i}`, species: "hare", seed: i, cell: cellOf(home), window: windowOf(T0), n: 0, home, pos: simPoint(-500 + i * 20, 340), headingDeg: 0, state: "graze", alarm: 0, disturbed: false, appearedAtMs: T0 });
    s.budget = 0;
    const far = simPoint(-500, 300 + 600); // 600 m bort, längre än synavståndet, men i reservatet (300 ha: 866 m sida)
    e.step({ tMs: T0 + 1000, pos: simPoint(-500, 650), tempo: "walk", posOk: true });
    expect(s.active.some((a) => a.species === "mammoth")).toBe(true);
    expect(e.visible(far).some((a) => a.species === "mammoth")).toBe(true);
  });

  it("finns inte utanför reservatet", () => {
    const { s, e } = engine();
    e.step({ tMs: T0 + 1000, pos: simPoint(500, -500), tempo: "walk", posOk: true });
    expect(s.active.some((a) => a.species === "mammoth")).toBe(false);
  });

  it("flyr aldrig, inte ens om man springer rakt mot den, går långsamt nära hemmet och stannar kvar efter ett foto", () => {
    const { s, e } = engine();
    let t = T0, me = simPoint(-500, 450);
    e.step({ tMs: (t += 1000), pos: me, tempo: "run", posOk: true });
    for (let i = 0; i < 300; i++) {
      const m = s.active.find((a) => a.species === "mammoth")!;
      const d = haversineM(me, m.pos);
      if (d > 3) { const k = Math.min(1, 3 / d); me = { lat: me.lat + (m.pos.lat - me.lat) * k, lon: me.lon + (m.pos.lon - me.lon) * k }; }
      e.step({ tMs: (t += 1000), pos: me, tempo: "run", posOk: true });
      expect(["flee", "gone", "alert", "leave"]).not.toContain(m.state);
      expect(m.alarm).toBe(0);
      expect(haversineM(m.pos, home)).toBeLessThanOrEqual(90);
    }
    const m = s.active.find((a) => a.species === "mammoth")!;
    expect(e.leave(m.id, me, t)).toBe(false);
    for (let i = 0; i < 30; i++) e.step({ tMs: (t += 1000), pos: me, tempo: "walk", posOk: true });
    expect(s.active.find((a) => a.id === m.id)?.state).not.toBe("gone");
  });

  it("går att fota på 5, 10, 50 och 99 m men inte på 101 m; andra djur har kvar 20 m", () => {
    const { s, e } = engine();
    e.step({ tMs: T0 + 1000, pos: simPoint(-500, 450), tempo: "walk", posOk: true });
    const m = s.active.find((a) => a.species === "mammoth")!;
    for (const d of [5, 10, 50, 99]) expect(e.canPhotograph(m, fromLocal(m.pos, { x: 0, y: d })), `${d} m`).toBe(true);
    expect(e.canPhotograph(m, fromLocal(m.pos, { x: 0, y: 101 }))).toBe(false);
    const hare = { ...m, id: "h", species: "hare" as const };
    expect(e.canPhotograph(hare, fromLocal(m.pos, { x: 0, y: PHOTO.rangeM - 0.5 }))).toBe(true);
    expect(e.canPhotograph(hare, fromLocal(m.pos, { x: 0, y: PHOTO.rangeM + 1 }))).toBe(false);
  });

  it("fotoavstånd per art: mammuten 100/120 m, skarp till 100 m; övriga 30/35 m", () => {
    expect(photoRange("mammoth")).toMatchObject({ rangeM: 100, closeM: 120 });
    expect(photoRange("hare")).toMatchObject({ rangeM: PHOTO.rangeM, closeM: PHOTO.rangeM + PHOTO.closeExtraM });
    expect(photoRange("wolf").rangeM).toBe(30);
    const close = (sp: "mammoth" | "moose", d: number) => cameraCloseReason({ state: "graze", distM: d }, "walk", photoRange(sp).closeM);
    expect(close("mammoth", 115)).toBeNull();
    expect(close("mammoth", 120)).toBeNull();
    expect(close("mammoth", 120.5)).toBe("far");
    expect(close("moose", 34)).toBeNull();
    expect(close("moose", 36)).toBe("far");
  });

  it("knappen: ett ofotat vanligt djur inom 20 m går före mammuten, annars mammuten", () => {
    const mam = { id: "m", species: "mammoth" as const, distM: 15 };
    expect(pickPhotoTarget([mam, { id: "h", species: "hare" as const, distM: 18 }])?.id).toBe("h");
    expect(pickPhotoTarget([mam, { id: "h", species: "hare" as const, distM: 18, caught: true }])?.id).toBe("m");
    expect(pickPhotoTarget([{ ...mam, distM: 90 }])?.id).toBe("m");
    expect(pickPhotoTarget([])).toBeNull();
  });
});

describe("mammutens hem i naturen", () => {
  const env = simEnvironment();
  const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
  /** Liten slumpgenerator så att testet är reproducerbart. */
  const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  it("200 slumpade reservat med både hus och natur: hemmet hamnar alltid i natur och mammuten går aldrig in i bebyggelse", () => {
    const r = lcg(7);
    let placed = 0;
    for (let i = 0; i < 200; i++) {
      // Reservatet täcker gränsen mellan bebyggelse (x, y > 0) och skog, åker eller park, så att båda finns i det.
      const cx = -300 + 600 * r(), cy = -300 + 600 * r(), ha = 260 + 200 * r();
      const res = square(`r${i}`, cx, cy, ha);
      const rings = res.rings.map((ring) => ring.map(([lon, lat]) => ({ lat, lon })));
      const player = simPoint(cx + (r() - 0.5) * 300, cy + (r() - 0.5) * 300);
      const pick = chooseSecretHome(env, rings, player, i);
      if (!pick) continue;
      placed++;
      expect(NATURE.has(env.habitat(pick.home)) || env.habitat(pick.home) === "park").toBe(true);
      expect(env.inUrban(pick.home)).toBe(false);
      expect(env.walkableDistM(pick.home, MAMMOTH.pathM)).toBeLessThanOrEqual(MAMMOTH.pathM);
      if (pick.tier === 1) expectNatureHome(env, pick.home);
      // Den går omkring en stund och kommer aldrig in bland hus, i vatten eller på större väg.
      const c = { id: `x${i}`, species: "mammoth" as const, seed: i, home: pick.home, n: 0, cell: cellOf(pick.home), window: windowOf(T0) };
      for (let k = 0; k < 240; k++) {
        const nx = idlePose(c, T0 + k * 2500, env);
        expect(env.inUrban(nx.pos), `reservat ${i}, steg ${k}`).toBe(false);
        expect(env.blocked(nx.pos)).toBe(false);
        expect(env.hazard(nx.pos)).toBe(false);
        expect(env.buildingDistM(nx.pos, MAMMOTH.houseM)).toBe(Infinity);
      }
    }
    expect(placed).toBeGreaterThan(190);
  });

  it("bara bebyggelse inläst nära spelaren: ingen inflyttning förrän natur har lästs in", async () => {
    // Bara stadsdelen (bostadsmark, hus och gator) är inläst först; efter några minuter läses hela kartan in.
    const town = simFeatures().filter((f) => f.layer !== "landcover" && f.layer !== "park" && f.layer !== "landuse");
    const all = simFeatures().find((f) => f.layer === "landuse")!; // bostadsmarken, utsträckt över hela den inlästa kartan
    const urbanOnly = makeEnvironment([...town, { ...all, polygons: [[[[-3000, -3000], [3000, -3000], [3000, 3000], [-3000, 3000]].map(([x, y]) => fromLocal(SIM_ORIGIN, { x, y }))]] }]);
    let natureLoaded = false;
    const db = await openDb(indexedDB, `animal-go-test-mammoth-urban-${++dbn}`);
    const repo = new Repo(db);
    let t = T0, n = 0;
    const logs: string[] = [];
    const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => (natureLoaded ? simEnvironment() : urbanOnly), now: () => t, newId: () => `id${++n}`, onLog: (e) => logs.push(e) });
    await s.init("sv");
    const pid = s.getView().profile!.id;
    await repo.replaceReserves(pid, [square("r1", 500, 500, 510)]); // nästan bara bebyggelse; utanför stadsdelen bara åker/skog när den lästs in
    await s.init("sv");
    await s.start();
    const fix = (p: LatLon) => s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
    const seen: string[] = [];
    const stay = async (x: number, y: number, secs: number) => { for (let i = 0; i < secs; i++) { t += 1000; fix(simPoint(x + (i % 4), y)); if (i % 10 === 0) await new Promise((r) => setTimeout(r, 0)); const nt = s.getView().notice; if (nt) seen.push(nt.key); } await new Promise((r) => setTimeout(r, 0)); };
    await stay(500, 500, 180);
    expect((await repo.residents(pid)).some((r) => r.species === "mammoth")).toBe(false);
    expect(seen).toContain("walk.secretOnWay");
    expect(seen).not.toContain("walk.secretMovedIn");
    // Spelaren går mot reservatets kant mot åkern, där naturkartan läses in.
    natureLoaded = true;
    for (let y = 500; y >= -150; y -= 10) await stay(500, y, 3);
    await stay(500, -150, 120);
    const saved = (await repo.residents(pid)).filter((r) => r.species === "mammoth");
    expect(saved).toHaveLength(1);
    expect(env.inUrban(saved[0].home)).toBe(false);
    expect(NATURE.has(env.habitat(saved[0].home))).toBe(true);
    expect(seen).toContain("walk.secretMovedIn");
    db.close();
  });
});

describe("mammutens läte", () => {
  it("hörs på 400 m, svagt långt bort och starkare nära; andra djur hörs på 100 m", async () => {
    const { SoundDirector, gainFor, hearFor } = await import("@/audio/director");
    expect(hearFor("mammoth")).toBe(MAMMOTH.soundM);
    expect(hearFor("hare")).toBe(100);
    const me = simPoint(0, 0);
    const d = new SoundDirector();
    const cues = d.update({ tMs: 0, player: me, headingDeg: 0, animals: [{ id: "m", species: "mammoth", pos: simPoint(0, 380) }, { id: "h", species: "hare", pos: simPoint(150, 0) }], events: [] });
    expect(cues.map((c) => c.species)).toEqual(["mammoth"]);
    expect(gainFor(380, 400)).toBeLessThan(gainFor(50, 400));
    expect(gainFor(380, 400)).toBeGreaterThan(0);
  });
});

describe("mammuten i kameran", () => {
  it("skarp ut till 100 m och minst 10 % av bildhöjden på 100 m med den automatiska zoomen", async () => {
    const { teleZoom, placeAnimal, distanceQuality } = await import("@/camera/projection");
    const ref = photoRange("mammoth").blurRefM;
    for (const d of [10, 50, 100]) expect(distanceQuality(d, ref), `${d} m`).toBe(1);
    const z = teleZoom(100, SPECIES.mammoth.heightM);
    const pl = placeAnimal({ bearingDeg: 0, distM: 100, cameraYawDeg: 0, cameraPitchDeg: 0, animalHeightM: SPECIES.mammoth.heightM, zoom: z, partialOk: true });
    expect(pl.heightFrac).toBeGreaterThanOrEqual(0.1);
    expect(pl.inFrame).toBe(true);
  });

  it("på nära håll räcker kroppens mitt och halva djuret i bild; ett vanligt djur måste synas helt", async () => {
    const { placeAnimal, teleZoom } = await import("@/camera/projection");
    let exercised = 0;
    for (const d of [5, 10, 20]) {
      const z = teleZoom(d, 4);
      const base = { bearingDeg: 0, distM: d, cameraYawDeg: 0, cameraPitchDeg: 0, animalHeightM: 4, zoom: z };
      expect(placeAnimal({ ...base, partialOk: true }).inFrame, `${d} m`).toBe(true);
      // Siktar man lite snett eller uppåt sticker en del av den utanför bilden: mammuten godkänns, ett vanligt djur skulle inte göra det.
      const askew = { ...base, cameraYawDeg: 6 * (z / 1), cameraPitchDeg: 8 };
      const p = placeAnimal({ ...askew, partialOk: true });
      if (!placeAnimal(askew).inFrame) { expect(p.inFrame, `${d} m snett`).toBe(true); exercised++; }
      // Mitten utanför bild: inte godkänt.
      expect(placeAnimal({ ...base, cameraYawDeg: 40, partialOk: true }).inFrame).toBe(false);
    }
    expect(exercised).toBeGreaterThan(0);
  });
});

describe("testläget för telefonen", () => {
  it("skapar en egen testprofil med ett reservat på högsta nivån där spelaren står; mammuten flyttar in under promenaden; den riktiga profilen rörs inte", async () => {
    const a = await setup([square("own", 500, -500, 3)]);
    const own = a.pid;
    const p = await a.s.createTopLevelTestProfile("Test nivå 7", simPoint(-500, 300));
    expect(p).not.toBeNull();
    expect(a.s.getView().profile?.id).toBe(p!.id);
    expect(levelForArea(a.s.getView().reserves[0].areaM2)).toBe(7);
    expect((await a.repo.reserves(own)).map((r) => r.id)).toEqual(["own"]);
    await a.s.start(); await a.stay(-500, 300, 60);
    expect((await a.repo.residents(p!.id)).filter((r) => r.species === "mammoth")).toHaveLength(1);
    expect((await a.repo.residents(own)).some((r) => r.species === "mammoth")).toBe(false);
    a.db.close();
  });
});

describe("räknaren", () => {
  it("alla av alla med alla vanliga arter och det hemliga djuret fotade; det hemliga för sig, aldrig fler än alla", async () => {
    const { fieldBook } = await import("@/engine/progress");
    const obs = [...ALL_SPECIES, ...SECRET_SPECIES].map((species, i) => ({ id: `o${i}`, animalId: `a${i}`, species, stars: 1, tMs: i, photoId: `p${i}` }));
    const fb = fieldBook(obs);
    const n = ALL_SPECIES.length;
    expect([fb.speciesFound, fb.total]).toEqual([n, n]);
    expect(fb.entries.map((e) => e.species)).not.toContain("mammoth");
    expect(fb.secrets.map((e) => [e.species, e.found])).toEqual([["mammoth", true]]);
    expect(fb.entries.map((e) => e.species)).toContain("rainbow_trout");
    expect(fieldBook(obs.slice(0, n)).secrets[0].found).toBe(false);
  });
});

describe("djurbildernas manifest efter bytet till noshörning", () => {
  it("ett manifest äldre än version 3 ger inga bilder för det hemliga djuret; ett nytt behålls", async () => {
    const { upToDate, MANIFEST_MIN_VERSION } = await import("@/app/_client/animalImages");
    const { readFileSync } = await import("node:fs");
    const cur = JSON.parse(readFileSync("public/animals/manifest.json", "utf8"));
    expect(cur.version).toBeGreaterThanOrEqual(MANIFEST_MIN_VERSION);
    expect(upToDate(cur)).toBe(cur);
    const old = upToDate({ ...cur, version: 2 });
    expect(old.species.mammoth).toBeUndefined();
    expect(old.species.moose).toBe(cur.species.moose);
  });
});
