import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { LevelIndex, levelForArea, toNextLevelM2 } from "@/engine/levels";
import { SPECIES } from "@/engine/species";
import { WORLD } from "@/engine/config";
import { candidates, cellOf, planObservation, reserveCandidates, windowOf } from "@/engine/world";
import { haversineM } from "@/geo/geometry";
import type { Reserve } from "@/geo/reserves/reserves";
import { openDb } from "@/storage/idb";
import { Repo } from "@/storage/repo";
import { WalkSession } from "@/play/session";
import { simEnvironment, simPoint } from "@/sim/env";

const env = simEnvironment();
/** Ett kvadratiskt reservat (lokala meter i den syntetiska miljön). */
function square(id: string, x: number, y: number, side: number): Reserve {
  const ring = [[x, y], [x + side, y], [x + side, y + side], [x, y + side]].map(([a, b]) => { const p = simPoint(a, b); return [p.lon, p.lat] as [number, number]; });
  return { id, rings: [ring], areaM2: side * side, createdAt: 0, updatedAt: 0 };
}

describe("reservatsnivåer (1: 2 ha, 2: 8, 3: 25, 4: 50, 5: 100, 6: 250, 7: 500 ha)", () => {
  it("nivå efter areal och vad som saknas till nästa", () => {
    // 250 ha är en egen nivå sedan 2026-12-28; 500 ha (nivå 7) är den ullhåriga noshörningens.
    expect([19_999, 20_000, 79_999, 80_000, 249_999, 250_000, 499_999, 500_000, 999_999, 1_000_000, 2_499_999, 2_500_000, 4_999_999, 5_000_000, 9_000_000].map(levelForArea)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
    expect(toNextLevelM2(30_000)).toBe(50_000);
    expect(toNextLevelM2(600_000)).toBe(400_000);
    expect(toNextLevelM2(1_200_000)).toBe(1_300_000);
    expect(toNextLevelM2(2_600_000)).toBe(2_400_000);
    expect(toNextLevelM2(5_100_000)).toBeNull();
  });
  it("nivån gäller i reservatet och 100 m runt det, inte längre bort", () => {
    const idx = new LevelIndex([square("a", -800, -800, 300)]); // 9 ha ⇒ nivå 2
    expect(idx.levelAt(simPoint(-650, -650))).toBe(2);
    expect(idx.levelAt(simPoint(-450, -650))).toBe(2); // 50 m utanför
    expect(idx.levelAt(simPoint(-350, -650))).toBe(0); // 150 m utanför
    expect(idx.reserveAt(simPoint(-650, -650))?.id).toBe("a");
  });
});

describe("reservatsdjur: nivån styr sällsynthet", () => {
  const big = new LevelIndex([square("big", -1000, -1000, 1050)]); // 110 ha ⇒ nivå 5
  const days = Array.from({ length: 12 }, (_, k) => windowOf(Date.UTC(2026, 10, 1 + k, 15, 0, 0))); // skymning
  const cells = [] as ReturnType<typeof cellOf>[];
  for (let x = -900; x <= -100; x += 250) for (let y = -900; y <= -100; y += 250) cells.push(cellOf(simPoint(x, y)));
  const rareShare = (cs: { species: keyof typeof SPECIES }[]) => cs.filter((c) => ["rare", "very_rare"].includes(SPECIES[c.species].rarity)).length / Math.max(1, cs.length);
  it("i ett nivå 5-reservat är sällsynta och mycket sällsynta arter mycket vanligare än i basvärlden", () => {
    const base = days.flatMap((w) => cells.flatMap((c) => candidates(c, w, env)));
    const res = days.flatMap((w) => cells.flatMap((c) => reserveCandidates(c, w, env, "p1", big)));
    expect(res.length).toBeGreaterThan(50);
    expect(rareShare(res)).toBeGreaterThan(rareShare(base) * 3);
    expect(res.some((c) => SPECIES[c.species].rarity === "very_rare")).toBe(true);
    expect(base.some((c) => SPECIES[c.species].rarity === "very_rare")).toBe(false);
  });
  it("de mycket sällsynta arterna kräver 100 ha (lodjur) eller 250 ha (varg, björn), inte 50 ha (Per 2026-12-28)", () => {
    const l4 = new LevelIndex([square("l4", -950, -950, 900)]); // 81 ha ⇒ nivå 4
    const l5 = new LevelIndex([square("l5", -1000, -1000, 1050)]); // 110 ha ⇒ nivå 5
    const l6 = new LevelIndex([square("l6", -1300, -1300, 1600)]); // 256 ha ⇒ nivå 6
    const of = (idx: LevelIndex) => new Set(days.flatMap((w) => cells.flatMap((c) => reserveCandidates(c, w, env, "p1", idx))).map((c) => c.species));
    const s4 = of(l4), s5 = of(l5), s6 = of(l6);
    expect([...s4].some((sp) => SPECIES[sp].rarity === "very_rare")).toBe(false);
    expect(s5.has("lynx")).toBe(true);
    expect(s5.has("wolf") || s5.has("brown_bear")).toBe(false);
    expect(s6.has("wolf") && s6.has("brown_bear")).toBe(true);
    expect([SPECIES.lynx, SPECIES.wolf, SPECIES.brown_bear].map((s) => s.needs?.minLevel)).toEqual([5, 6, 6]);
  });
  it("reservatsdjur är per profil, basdjuren är samma för alla", () => {
    const c = cells[0], w = days[0];
    expect(reserveCandidates(c, w, env, "p1", big).map((x) => x.id)).not.toEqual(reserveCandidates(c, w, env, "p2", big).map((x) => x.id));
    expect(candidates(c, w, env)).toEqual(candidates(c, w, env));
    expect(reserveCandidates(c, w, env, "p1", new LevelIndex([]))).toEqual([]);
  });
});

describe("observationer", () => {
  it("deterministiska, 300–900 m bort, bara sällsynta arter eller havsörn", () => {
    const t = Date.UTC(2026, 10, 3, 14, 30, 0);
    const p = simPoint(-200, -200);
    const all = Array.from({ length: 40 }, (_, k) => planObservation(env, p, "p1", t, k)).filter((x) => x);
    expect(all.length).toBeGreaterThan(4);
    expect(all.length).toBeLessThan(30);
    for (const o of all) {
      const d = haversineM(p, o!.home);
      expect(d).toBeGreaterThanOrEqual(299);
      expect(d).toBeLessThanOrEqual(901);
      expect(["capercaillie", "otter", "lynx", "white_tailed_eagle"]).toContain(o!.species);
    }
    expect(planObservation(env, p, "p1", t, 3)).toEqual(planObservation(env, p, "p1", t, 3));
  });
});

describe("inflyttning och nivåhöjning i sessionen", () => {
  it("en sluten slinga får ett inflyttat djur direkt; ett reservat som når nivå 2 får ett silverdjur som finns kvar efter omstart", async () => {
    const db = await openDb(indexedDB, "animal-go-test-levels");
    const repo = new Repo(db);
    let t = Date.UTC(2026, 10, 3, 14, 30, 0);
    const notices: string[] = [];
    const vars: Record<string, unknown>[] = [];
    const logs: { event: string; data?: Record<string, unknown> }[] = [];
    const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => env, now: () => t, onLog: (event, data) => logs.push({ event, data }) });
    s.subscribe(() => { const n = s.getView().notice; if (n) vars.push(n.vars); if (n && notices[notices.length - 1] !== `${n.id}:${n.key}`) notices.push(`${n.id}:${n.key}`); });
    await s.init("sv");
    await s.start();
    const fix = (x: number, y: number) => { const p = simPoint(x, y); s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } }); };
    const walk = async (pts: [number, number][]) => {
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.3);
        for (let k = 1; k <= n; k++) { t += 1000; fix(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n); }
      }
      for (let k = 0; k < 12; k++) { t += 1000; fix(pts[pts.length - 1][0], pts[pts.length - 1][1]); }
      await new Promise((r) => setTimeout(r, 30));
    };
    // Slinga 300 × 300 m i skogen (9 ha ⇒ nivå 2 direkt).
    fix(-900, -400);
    await walk([[-900, -400], [-900, -100], [-600, -100], [-600, -400], [-900, -400]]);
    const v = s.getView();
    expect(v.reserves).toHaveLength(1);
    expect(notices.some((n) => n.endsWith("walk.movedInUnknown"))).toBe(true);
    // Inget är fotograferat: inget meddelande får nämna arten (Per 2026-12-30).
    expect(notices.some((n) => /walk\.(movedIn|levelSpecies)$/.test(n))).toBe(false);
    expect(vars.some((x) => "species" in x)).toBe(false);
    expect(logs.some((l) => l.event === "animal_appear" && l.data?.via === "moved_in")).toBe(true);
    expect(notices.some((n) => n.endsWith("walk.levelUnknown") || n.endsWith("walk.levelUp"))).toBe(true);
    const residents = await repo.residents(v.profile!.id);
    expect(residents.length).toBeGreaterThanOrEqual(1);
    // I skog utan stort vatten blir det ett silverdjur (älg, kronhjort), inte ingenting (Per 2026-12-28).
    const lvl2 = residents.find((r) => r.reason === "level2");
    expect(lvl2).toBeDefined();
    expect(["uncommon", "rare"]).toContain(SPECIES[lvl2!.species].rarity);
    // Inne i reservatet: nivån visas.
    expect(s.getView().levelInfo?.level).toBe(2);
    // Omstart: de inflyttade finns kvar.
    db.close();
    const db2 = await openDb(indexedDB, "animal-go-test-levels");
    expect((await new Repo(db2).residents(v.profile!.id)).map((r) => r.id)).toEqual(residents.map((r) => r.id));
    db2.close();
    void WORLD;
  });
  // Per 2026-12-28: 50 ha ger silver, 100 ha lodjur, 250 ha varg eller björn. En varg som flyttat in enligt de gamla gränserna (50 ha) bor kvar.
  it.each([
    [3, 210_000, ["moose", "red_deer", "reindeer", "white_tailed_eagle"]],
    [4, 460_000, ["moose", "red_deer", "reindeer", "white_tailed_eagle"]],
    [5, 960_000, ["lynx"]],
    [6, 2_460_000, ["wolf", "brown_bear"]],
  ] as const)("ett reservat som växer till nivå %i får ett av nivåns djur, och en varg från de gamla gränserna bor kvar", async (level, areaM2, expected) => {
    const db = await openDb(indexedDB, `animal-go-test-level-${level}`);
    const repo = new Repo(db);
    let t = Date.UTC(2026, 10, 3, 14, 30, 0), n = 0;
    const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => env, now: () => t, newId: () => `id${++n}` });
    await s.init("sv");
    const pid = s.getView().profile!.id;
    // Reservatets hörn ligger på slingan, så att de växer ihop.
    const side = Math.sqrt(areaM2);
    await repo.replaceReserves(pid, [square("old", -700 - side, -200 - side, side)]);
    await repo.saveResidents(pid, [{ id: "oldwolf", species: "wolf", home: simPoint(-800, -300), reserveId: "old", since: 1, reason: "moved_in" }]);
    await s.init("sv");
    expect(s.getView().levelInfo?.level ?? levelForArea(s.getView().reserves[0].areaM2)).toBe(level - 1);
    await s.start();
    const fix = (x: number, y: number) => { const p = simPoint(x, y); s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } }); };
    const pts = [[-900, -400], [-900, -100], [-600, -100], [-600, -400], [-900, -400]];
    fix(-900, -400);
    for (let i = 1; i < pts.length; i++) for (let k = 1; k <= 230; k++) {
      t += 1000;
      fix(pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 230, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 230);
    }
    for (let k = 0; k < 12; k++) { t += 1000; fix(-900, -400); }
    await new Promise((r) => setTimeout(r, 30));
    expect(s.getView().reserves).toHaveLength(1);
    expect(levelForArea(s.getView().reserves[0].areaM2)).toBe(level);
    const residents = await repo.residents(pid);
    expect(residents.find((r) => r.id === "oldwolf")?.species).toBe("wolf");
    const got = residents.find((r) => r.reason === `level${level}`);
    expect(got, JSON.stringify(residents)).toBeDefined();
    expect(expected).toContain(got!.species);
    db.close();
  });
});
