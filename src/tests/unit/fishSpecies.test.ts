import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { FISH_BITE, fishCandidates, pickFish } from "@/engine/fishing";
import { FISH_SPECIES, LAND_SPECIES } from "@/engine/species";
import { openDb } from "@/storage/idb";
import { Repo } from "@/storage/repo";
import { WalkSession } from "@/play/session";
import { simEnvironment, simPoint } from "@/sim/env";

const names = (c: { species: string }[]) => c.map((x) => x.species).sort();

describe("vilka fiskar nappar var", () => {
  it("1 ha: abborre, gädda och mört", () => {
    expect(names(fishCandidates({ tier: 1, water: "lake" }, 0))).toEqual(["perch", "pike", "roach"]);
  });
  it("5 ha: också braxen och öring", () => {
    expect(names(fishCandidates({ tier: 2, water: "lake" }, 0))).toEqual(["bream", "brown_trout", "perch", "pike", "roach"]);
  });
  it("10 ha: också gös, men laxen bara i reservat på nivå 4", () => {
    expect(names(fishCandidates({ tier: 3, water: "lake" }, 3))).toEqual(["bream", "brown_trout", "perch", "pike", "roach", "zander"]);
    expect(names(fishCandidates({ tier: 3, water: "lake" }, 4))).toContain("salmon");
  });
  it("en liten älv har öring, och laxen (med nivå 4), men inte braxen eller gös", () => {
    expect(names(fishCandidates({ tier: 1, water: "river" }, 0))).toEqual(["brown_trout", "perch", "pike", "roach"]);
    expect(names(fishCandidates({ tier: 1, water: "river" }, 4))).toEqual(["brown_trout", "perch", "pike", "roach", "salmon"]);
  });
  it("Östersjökusten: alla, laxen med nivå 4", () => {
    expect(names(fishCandidates({ tier: 3, water: "sea" }, 4))).toEqual([...FISH_SPECIES].sort());
  });
  it("silver och guld nappar sällan: öringen och laxen väger mindre än abborren", () => {
    expect(FISH_BITE.brown_trout.weight).toBeLessThan(FISH_BITE.perch.weight / 2);
    expect(FISH_BITE.salmon.weight).toBeLessThan(FISH_BITE.brown_trout.weight);
    const n = 20_000;
    let s = 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const sp = pickFish({ tier: 3, water: "lake" }, 4, r); count[sp] = (count[sp] ?? 0) + 1; }
    expect(count.salmon / n).toBeGreaterThan(0.01);
    expect(count.salmon / n).toBeLessThan(0.05);
  });
  it("laxen drar hårdast, mörten minst", () => {
    const st = FISH_SPECIES.map((f) => FISH_BITE[f].strength);
    expect(Math.max(...st)).toBe(FISH_BITE.salmon.strength);
    expect(Math.min(...st)).toBe(FISH_BITE.roach.strength);
  });
});

describe("fångsten sparas", () => {
  it("en fångad fisk räknas i samlingen som ett djur; nästa av samma art är en ny individ", async () => {
    const db = await openDb(indexedDB, "animal-go-test-fish");
    const repo = new Repo(db);
    let t = Date.UTC(2026, 5, 1, 12), n = 0;
    const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => simEnvironment(), now: () => t, newId: () => `id${++n}` });
    await s.init("sv");
    await s.start();
    const p = simPoint(0, 0);
    s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
    t += 1000;
    const shot = { blob: new Blob(["x"], { type: "image/jpeg" }), width: 10, height: 10 };
    const a = await s.recordCatch("perch", shot, 30);
    expect(a).toEqual({ discovery: "species", speciesIndividuals: 1 });
    const b = await s.recordCatch("perch", shot, 30);
    expect(b).toEqual({ discovery: "individual", speciesIndividuals: 2 });
    expect(s.getView().collection).toMatchObject({ species: ["perch"], individuals: 2, photos: 2 });
    const pid = s.getView().profile!.id;
    expect((await repo.observations(pid)).map((o) => o.species)).toEqual(["perch", "perch"]);
    expect(LAND_SPECIES).not.toContain("perch");
  });
});

describe("regnbågsöringen, den hemliga diamantfisken", () => {
  it("är diamant, hemlig och räknas inte i de 23", async () => {
    const { SECRET_SPECIES, SPECIES, ALL_SPECIES, isSecret, isFish } = await import("@/engine/species");
    expect(SECRET_SPECIES).toContain("rainbow_trout");
    expect(SPECIES.rainbow_trout.rarity).toBe("legendary");
    expect(isSecret("rainbow_trout") && isFish("rainbow_trout")).toBe(true);
    expect(ALL_SPECIES).not.toContain("rainbow_trout");
    expect(FISH_SPECIES).not.toContain("rainbow_trout");
  });
  it("är aldrig ett vanligt napp, och nappar bara där öringen finns", () => {
    for (const lvl of [0, 4]) for (const water of ["lake", "river", "sea"] as const) for (const tier of [1, 2, 3] as const)
      expect(fishCandidates({ tier, water }, lvl).map((c) => c.species)).not.toContain("rainbow_trout");
    // Slumpen under chansen: regnbågsöringen; i en liten sjö (1 ha) aldrig.
    expect(pickFish({ tier: 2, water: "lake" }, 0, () => 0.001)).toBe("rainbow_trout");
    expect(pickFish({ tier: 1, water: "river" }, 0, () => 0.001)).toBe("rainbow_trout");
    expect(pickFish({ tier: 1, water: "lake" }, 0, () => 0.001)).not.toBe("rainbow_trout");
  });
  it("ungefär en på 50 napp, utan reservat", () => {
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    let n = 0; const N = 50_000;
    for (let i = 0; i < N; i++) if (pickFish({ tier: 3, water: "lake" }, 0, r) === "rainbow_trout") n++;
    expect(n / N).toBeGreaterThan(0.015);
    expect(n / N).toBeLessThan(0.025);
  });
});
