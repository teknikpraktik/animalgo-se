import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { FISH_WEIGHT, drawWeightG, fishRecords, formatWeight, maxWeightG, recordOutcome, sizeFactor, weightPercentile, type CatchRecordInput } from "@/engine/fishWeight";
import { FISH_SPECIES, type SpeciesId } from "@/engine/species";
import { FISH_BITE } from "@/engine/fishing";
import { FISH_RULES, fishInput, fishStep, initialFish, type FishRules, type FishState } from "@/play/fishingGame";

/** Upprepbar slump med frö (mulberry32). */
const rng = (seed: number) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const fish = FISH_SPECIES as readonly SpeciesId[];

describe("fiskvikt: fördelningarna", () => {
  it("alla fiskarter har en fördelning, andelarna summerar till 1 och intervallen hänger ihop", () => {
    for (const sp of fish) {
      const b = FISH_WEIGHT[sp]!;
      expect(b, sp).toBeTruthy();
      expect(b.reduce((s, x) => s + x[2], 0)).toBeCloseTo(1, 9);
      for (let k = 0; k < b.length; k++) {
        expect(b[k][0]).toBeLessThan(b[k][1]);
        if (k) expect(b[k][0], `${sp} intervall ${k}`).toBe(b[k - 1][1]);
      }
      // Högerskev: andelen per gram minskar för varje intervall (de flesta fiskar är små).
      for (let k = 1; k < b.length; k++) expect(b[k][2] / (b[k][1] - b[k][0])).toBeLessThan(b[k - 1][2] / (b[k - 1][1] - b[k - 1][0]));
    }
  });

  it("gäddan följer Pers tabell", () => {
    expect(FISH_WEIGHT.pike).toEqual([[500, 2000, 0.45], [2000, 4000, 0.35], [4000, 7000, 0.15], [7000, 10_000, 0.04], [10_000, 15_000, 0.009], [15_000, 20_000, 0.001]]);
  });

  it("vikten är hela gram inom artens gränser, även vid slumpens ytterkanter", () => {
    for (const sp of fish) {
      for (const u of [0, 1e-12, 0.5, 0.999999, 1 - 1e-15]) {
        const g = drawWeightG(sp, () => u);
        expect(Number.isInteger(g)).toBe(true);
        expect(g).toBeGreaterThanOrEqual(FISH_WEIGHT[sp]![0][0]);
        expect(g).toBeLessThan(maxWeightG(sp));
      }
    }
  });

  it("andelarna stämmer i en stor dragning (gäddan, 200 000 fiskar)", () => {
    const r = rng(7), n = 200_000, bins = FISH_WEIGHT.pike!, cnt = bins.map(() => 0);
    for (let i = 0; i < n; i++) { const g = drawWeightG("pike", r); cnt[bins.findIndex(([lo, hi]) => g >= lo && g < hi)]++; }
    bins.forEach(([, , share], k) => expect(Math.abs(cnt[k] / n - share), `intervall ${k}`).toBeLessThan(Math.max(0.004, share * 0.15)));
  });

  it("ingen ansamling vid maxvikten: översta procenten av sista intervallet har bara sin del", () => {
    for (const sp of fish) {
      const r = rng(11), n = 100_000, last = FISH_WEIGHT[sp]!.at(-1)!, top = last[1] - (last[1] - last[0]) * 0.01;
      let c = 0;
      for (let i = 0; i < n; i++) if (drawWeightG(sp, r) >= top) c++;
      expect(c / n, sp).toBeLessThan(last[2] * 0.01 * 3 + 0.0002);
    }
  });

  it("percentilen är 0 vid minsta vikten, 1 vid största och växer", () => {
    for (const sp of fish) {
      expect(weightPercentile(sp, FISH_WEIGHT[sp]![0][0])).toBe(0);
      expect(weightPercentile(sp, maxWeightG(sp))).toBeCloseTo(1, 9);
      let prev = -1;
      for (let g = FISH_WEIGHT[sp]![0][0]; g <= maxWeightG(sp); g += 37) { const p = weightPercentile(sp, g); expect(p).toBeGreaterThanOrEqual(prev); prev = p; }
    }
  });
});

describe("fiskvikt: storleksfaktorn", () => {
  it("Pers tabell: mycket liten 0,85, normal 1,00, stor 1,10, mycket stor 1,20, extremt stor 1,30", () => {
    const at = (p: number) => { // vikten vid en percentil (gäddan)
      let lo = 500, hi = 20_000;
      for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (weightPercentile("pike", m) < p) lo = m; else hi = m; }
      return lo;
    };
    expect(sizeFactor("pike", 500)).toBeCloseTo(0.85, 6);
    expect(sizeFactor("pike", at(0.5))).toBeCloseTo(1, 3);
    expect(sizeFactor("pike", at(0.9))).toBeCloseTo(1.1, 3);
    expect(sizeFactor("pike", at(0.99))).toBeCloseTo(1.2, 3);
    expect(sizeFactor("pike", 19_999)).toBeCloseTo(1.3, 3);
  });

  it("övergångarna är mjuka: inga hopp mellan närliggande vikter", () => {
    for (const sp of fish) {
      let prev = sizeFactor(sp, FISH_WEIGHT[sp]![0][0]);
      for (let g = FISH_WEIGHT[sp]![0][0] + 1; g < maxWeightG(sp); g += 5) {
        const f = sizeFactor(sp, g);
        expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
        expect(f - prev, `${sp} ${g} g`).toBeLessThan(0.02);
        prev = f;
      }
    }
  });
});

type Strategy = (s: FishState) => number;
const smart: Strategy = (s) => (s.rushing ? 0 : s.tension > 0.85 ? 0.4 : 1.4);
function fights(rules: FishRules, sp: SpeciesId, size: number, strat: Strategy, n = 150) {
  const b = FISH_BITE[sp];
  let land = 0, snap = 0, time = 0, rushMs = 0;
  for (let i = 0; i < n; i++) {
    const r = rng(i + 1);
    let s = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 2, strength: b.strength, tempo: b.tempo, jumpy: b.jumpy, size }, rules, r);
    s = { ...s, biteAtMs: 1000, nibbleAtMs: [], nibbleKind: [] };
    while (s.phase !== "bite") s = fishStep(s, 16.67, 0, rules, r);
    s = fishInput(s, { kind: "hook" }, rules, r);
    let t = 0;
    while (s.phase === "fight" && t < 120_000) { s = fishStep(s, 16.67, strat(s), rules, r); t += 16.67; if (s.rushing) rushMs += 16.67; }
    if (s.phase === "landed") { land++; time += t; } else if (s.phase === "snapped") snap++;
  }
  return { land: land / n, snap: snap / n, meanS: land ? time / land / 1000 : NaN, rushS: rushMs / n / 1000 };
}

describe("fiskvikt: kampen", () => {
  it("normal storlek (faktor 1) ger exakt samma kamp som förut", () => {
    const a = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 2, strength: 0.5 }, FISH_RULES.adult, rng(3));
    const b = fishInput(initialFish(), { kind: "cast", x: 0.5, y: 0.4, waterDistM: 5, tier: 2, strength: 0.5, size: 1 }, FISH_RULES.adult, rng(3));
    expect(b).toEqual(a);
  });

  it("en stor fisk märks: längre kamp och mer rusning, men en skicklig spelare landar även en extremt stor", () => {
    for (const sp of ["perch", "pike", "salmon"] as const) {
      const small = fights(FISH_RULES.adult, sp, 0.85, smart), big = fights(FISH_RULES.adult, sp, 1.3, smart);
      expect(big.meanS, sp).toBeGreaterThan(small.meanS * 1.2);
      expect(big.rushS, sp).toBeGreaterThan(small.rushS);
      expect(big.snap, sp).toBe(0);
      expect(big.land, sp).toBeGreaterThanOrEqual(0.85);
    }
  });

  it("barnläget: även den största fisken landas av alla som vevar smart", () => {
    for (const sp of ["pike", "salmon"] as const) expect(fights(FISH_RULES.child, sp, 1.3, smart).land).toBe(1);
  });
});

describe("fiskvikt: visning", () => {
  it("under 1 kg i gram, annars kilo med två decimaler, svenskt talformat", () => {
    expect(formatWeight(850)).toBe("850 g");
    expect(formatWeight(999)).toBe("999 g");
    expect(formatWeight(1000)).toBe("1,00 kg");
    expect(formatWeight(2346)).toBe("2,35 kg");
    expect(formatWeight(12_340)).toBe("12,34 kg");
    expect(formatWeight(2346, "en")).toBe("2.35 kg");
  });
});

describe("fiskvikt: personbästa", () => {
  const c = (species: SpeciesId, weightG: number | undefined, tMs: number, lat?: number, lon?: number): CatchRecordInput => ({ species, weightG, tMs, lat, lon });

  it("rekord per art: antal, största vikt, datum och plats", () => {
    const r = fishRecords([c("pike", 2000, 1, 59, 18), c("pike", 3500, 2, 60, 17), c("perch", 300, 3), c("pike", 1000, 4)]);
    expect(r.pike).toEqual({ count: 3, bestG: 3500, bestMs: 2, bestAt: { lat: 60, lon: 17 } });
    expect(r.perch).toEqual({ count: 1, bestG: 300, bestMs: 3, bestAt: undefined });
  });

  it("lika vikt slår inte rekordet: det äldsta står kvar", () => {
    const r = fishRecords([c("pike", 3500, 5, 1, 1), c("pike", 3500, 9, 2, 2)]);
    expect(r.pike!.bestMs).toBe(5);
    expect(recordOutcome(r.pike, 3500)).toEqual({ kind: "normal", weightG: 3500, bestG: 3500 });
  });

  it("gamla fångster utan vikt räknas i antalet men får ingen påhittad vikt", () => {
    const r = fishRecords([c("pike", undefined, 1), c("pike", undefined, 2)]);
    expect(r.pike).toEqual({ count: 2 });
    expect(recordOutcome(r.pike, 1200)).toEqual({ kind: "record", weightG: 1200 });
  });

  it("utfallet: första, nytt rekord med tidigare rekord, vanlig", () => {
    expect(recordOutcome(undefined, 800)).toEqual({ kind: "first", weightG: 800 });
    expect(recordOutcome({ count: 1, bestG: 800 }, 801)).toEqual({ kind: "record", weightG: 801, previousG: 800 });
    expect(recordOutcome({ count: 1, bestG: 800 }, 500)).toEqual({ kind: "normal", weightG: 500, bestG: 800 });
  });
});

/**
 * Simuleringen (Pers krav): minst 100 000 fiskar per art med fast frö, och hur rekordet växer efter 10/50/100/1000 fångster. Tabellen
 * skrivs ut med `FISH_SIM=1` (rapporten); testet kontrollerar att talen ligger rätt.
 */
describe("fiskvikt: simulering", () => {
  const q = (xs: Float64Array, p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  it("100 000 fiskar per art: inom gränserna, högerskev (medel > median) och p99,9 under max", () => {
    const rows: string[] = ["art | min | median | medel | p90 | p99 | p99,9 | max | teoretisk max"];
    for (const sp of fish) {
      const r = rng(2026), n = 100_000, xs = new Float64Array(n);
      for (let i = 0; i < n; i++) xs[i] = drawWeightG(sp, r);
      xs.sort();
      const mean = xs.reduce((s, x) => s + x, 0) / n;
      expect(xs[0]).toBeGreaterThanOrEqual(FISH_WEIGHT[sp]![0][0]);
      expect(xs[n - 1]).toBeLessThan(maxWeightG(sp));
      expect(mean, sp).toBeGreaterThan(q(xs, 0.5));
      expect(q(xs, 0.999)).toBeLessThan(maxWeightG(sp));
      rows.push([sp, xs[0], q(xs, 0.5), Math.round(mean), q(xs, 0.9), q(xs, 0.99), q(xs, 0.999), xs[n - 1], maxWeightG(sp)].join(" | "));
    }
    if (process.env.FISH_SIM) console.log(rows.join("\n"));
  });

  it("rekordet växer med antalet fångster men når sällan maxvikten (medianen av 2 000 spelare)", () => {
    const rows: string[] = ["art | efter 10 | efter 50 | efter 100 | efter 1000 | teoretisk max"];
    for (const sp of fish) {
      const r = rng(99), players = 2000, at = [10, 50, 100, 1000], best = at.map(() => new Float64Array(players));
      for (let p = 0; p < players; p++) {
        let b = 0;
        for (let k = 1; k <= 1000; k++) { b = Math.max(b, drawWeightG(sp, r)); const i = at.indexOf(k); if (i >= 0) best[i][p] = b; }
      }
      const med = best.map((xs) => { xs.sort(); return xs[players / 2]; });
      for (let i = 1; i < med.length; i++) expect(med[i]).toBeGreaterThan(med[i - 1]);
      expect(med[3], sp).toBeLessThan(maxWeightG(sp));
      rows.push([sp, ...med, maxWeightG(sp)].join(" | "));
    }
    if (process.env.FISH_SIM) console.log(rows.join("\n"));
  });
});

describe("fiskvikt: sparas per profil", () => {
  it("vikten sparas i observationen, rekordet räknas före fångsten och följer med export och import", async () => {
    const { openDb } = await import("@/storage/idb");
    const { Repo } = await import("@/storage/repo");
    const { WalkSession } = await import("@/play/session");
    const { simEnvironment, simPoint } = await import("@/sim/env");
    const { exportProfile, parseImport, applyImport } = await import("@/storage/transfer");
    const repo = new Repo(await openDb(indexedDB, "animal-go-test-weight"));
    let t = Date.UTC(2026, 5, 1, 12), n = 0;
    const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => simEnvironment(), now: () => t, newId: () => `id${++n}` });
    await s.init("sv");
    await s.start();
    const p = simPoint(0, 0);
    s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
    const shot = { blob: new Blob(["x"], { type: "image/jpeg" }), width: 10, height: 10 };
    const pid = s.getView().profile!.id;
    // En gammal fångst utan vikt (från före vikterna): räknas, men har ingen vikt.
    await repo.addObservation({ id: "old", profileId: pid, walkId: "w0", animalId: "fish-old", species: "pike", photoId: "ph-old", stars: 3, distM: 10, tMs: t - 1000, lat: p.lat, lon: p.lon });
    await s.init("sv"); await s.start();
    s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
    t += 1000;
    expect((await s.recordCatch("pike", shot, 30, 2400))!.record).toEqual({ kind: "record", weightG: 2400 });
    t += 1000;
    expect((await s.recordCatch("pike", shot, 30, 2400))!.record).toEqual({ kind: "normal", weightG: 2400, bestG: 2400 });
    t += 1000;
    expect((await s.recordCatch("pike", shot, 30, 5120))!.record).toEqual({ kind: "record", weightG: 5120, previousG: 2400 });
    t += 1000;
    expect((await s.recordCatch("perch", shot, 30, 310))!.record).toEqual({ kind: "first", weightG: 310 });
    const obs = await repo.observations(pid);
    expect(obs.filter((o) => o.species === "pike").map((o) => o.weightG ?? null)).toEqual([null, 2400, 2400, 5120]);
    expect(fishRecords(obs).pike).toMatchObject({ count: 4, bestG: 5120 });
    // Export och import: vikterna och rekordet är desamma i den nya profilen.
    const { bytes } = await exportProfile(repo, pid);
    const np = await applyImport(repo, parseImport(bytes), { mode: "new", newId: "p2" });
    const after = await repo.observations(np.id);
    expect(fishRecords(after)).toEqual(fishRecords(obs));
  });
});
