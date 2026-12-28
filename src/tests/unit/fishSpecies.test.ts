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
  it("10 ha: också gös och lax (silver, utan reservat); regnbågsöringen (guld) bara i reservat på nivå 5", () => {
    expect(names(fishCandidates({ tier: 3, water: "lake" }, 4))).toEqual(["bream", "brown_trout", "perch", "pike", "roach", "salmon", "zander"]);
    expect(names(fishCandidates({ tier: 3, water: "lake" }, 5))).toContain("rainbow_trout");
  });
  it("en liten älv har öring och lax, och regnbågsöringen med nivå 5, men inte braxen eller gös", () => {
    expect(names(fishCandidates({ tier: 1, water: "river" }, 0))).toEqual(["brown_trout", "perch", "pike", "roach", "salmon"]);
    expect(names(fishCandidates({ tier: 1, water: "river" }, 5))).toEqual(["brown_trout", "perch", "pike", "rainbow_trout", "roach", "salmon"]);
  });
  it("Östersjökusten: alla, regnbågsöringen med nivå 5", () => {
    expect(names(fishCandidates({ tier: 3, water: "sea" }, 5))).toEqual([...FISH_SPECIES].sort());
  });
  it("silver och guld nappar sällan: öringen och laxen väger mindre än abborren", () => {
    expect(FISH_BITE.brown_trout.weight).toBeLessThan(FISH_BITE.perch.weight / 2);
    expect(FISH_BITE.salmon.weight).toBeLessThan(FISH_BITE.brown_trout.weight);
    const n = 20_000;
    let s = 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const sp = pickFish({ tier: 3, water: "lake" }, 5, r); count[sp] = (count[sp] ?? 0) + 1; }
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

describe("regnbågsöringen guld och laxen silver (Per 2026-12-27)", () => {
  it("regnbågsöringen är en vanlig guldfisk i samlingen; laxen är silver", async () => {
    const { SECRET_SPECIES, SPECIES, ALL_SPECIES, isSecret } = await import("@/engine/species");
    const { MEDAL } = await import("@/config/medals");
    expect(SECRET_SPECIES).not.toContain("rainbow_trout");
    expect(isSecret("rainbow_trout")).toBe(false);
    expect(ALL_SPECIES).toContain("rainbow_trout");
    expect(FISH_SPECIES).toContain("rainbow_trout");
    expect(MEDAL[SPECIES.rainbow_trout.rarity]).toBe("gold");
    expect(MEDAL[SPECIES.salmon.rarity]).toBe("silver");
    expect(SPECIES.salmon.needs?.minLevel).toBeUndefined();
    expect(SPECIES.rainbow_trout.needs?.minLevel).toBe(5);
  });
  it("regnbågsöringen nappar bara där öringen finns och i reservat på nivå 5; aldrig utan reservat", () => {
    for (const water of ["lake", "river", "sea"] as const) for (const tier of [1, 2, 3] as const)
      expect(fishCandidates({ tier, water }, 0).map((c) => c.species)).not.toContain("rainbow_trout");
    expect(names(fishCandidates({ tier: 1, water: "lake" }, 5))).not.toContain("rainbow_trout");
    expect(names(fishCandidates({ tier: 2, water: "lake" }, 5))).toContain("rainbow_trout");
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 20_000; i++) expect(pickFish({ tier: 3, water: "lake" }, 4, r)).not.toBe("rainbow_trout");
  });
});
