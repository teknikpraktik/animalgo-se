import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { openDb } from "@/storage/idb";
import { Repo } from "@/storage/repo";
import { WalkSession } from "@/play/session";
import { simEnvironment, simPoint } from "@/sim/env";
import { PET_NAME_MAX, cleanPetName, type Resident } from "@/engine/world";
import { applyImport, exportProfile, parseImport } from "@/storage/transfer";

const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);
const home = simPoint(-500, 300);
const RESIDENTS: Resident[] = [
  { id: "m1", species: "squirrel", home, reserveId: "r1", since: 10, reason: "moved_in" },
  { id: "l1", species: "moose", home, reserveId: "r1", since: 20, reason: "level2" },
  { id: "x1", species: "mammoth", home, reserveId: "r1", since: 30, reason: "secret" },
];
let n = 0;
async function setup(name = `animal-go-test-names-${++n}`, seed = true) {
  const db = await openDb(indexedDB, name), repo = new Repo(db);
  let i = 0;
  const clock = { t: T0 };
  const open = async () => { const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => simEnvironment(), now: () => clock.t, newId: () => `id${++i}` }); await s.init("sv"); return s; };
  let s = await open();
  const pid = s.getView().profile!.id;
  if (seed) { await repo.saveResidents(pid, RESIDENTS); s = await open(); }
  return { clock, db, repo, s, pid, open };
}
const names = (s: WalkSession) => Object.fromEntries(s.getView().residents.map((r) => [r.id, r.name]));

describe("namn på inflyttade djur (Per 2026-12-30)", () => {
  it("namnet städas: extra mellanslag bort, högst 20 tecken, tomt blir inget namn", () => {
    expect(cleanPetName("  Kurre   Karlsson ")).toBe("Kurre Karlsson");
    expect(cleanPetName("   ")).toBeUndefined();
    expect(cleanPetName(undefined)).toBeUndefined();
    expect(cleanPetName(7)).toBeUndefined();
    expect(cleanPetName("å".repeat(50))).toHaveLength(PET_NAME_MAX);
    expect([...cleanPetName("🦊".repeat(50))!]).toHaveLength(PET_NAME_MAX); // delar inte ett tecken på mitten
  });

  it("sparas, finns kvar efter omstart och kan bytas och tas bort utan att djuret ändras", async () => {
    const a = await setup();
    await a.s.nameResident("m1", " Kurre ");
    expect(names(a.s)).toEqual({ m1: "Kurre", l1: undefined, x1: undefined });
    const b = await a.open();
    expect(names(b).m1).toBe("Kurre");
    await b.nameResident("m1", "Nisse");
    expect(names(await a.open()).m1).toBe("Nisse");
    await b.nameResident("m1", "  ");
    expect(await a.repo.residents(a.pid)).toEqual(RESIDENTS);
    await b.nameResident("finns-inte", "X");
    expect(await a.repo.residents(a.pid)).toEqual(RESIDENTS);
    a.db.close();
  });

  it("ofotade arter avslöjas inte: bara storleken, och det hemliga djuret är ett okänt jättedjur", async () => {
    const a = await setup();
    const rs = a.s.getView().residents;
    expect(rs.map((r) => r.id)).toEqual(["x1", "l1", "m1"]); // senaste först
    expect(rs.map((r) => r.species)).toEqual([null, null, null]);
    expect(rs.map((r) => r.size)).toEqual(["giant", "large", "small"]);
    expect(JSON.stringify(rs)).not.toMatch(/mammoth|moose|squirrel/);
    await a.repo.addObservation({ id: "o1", profileId: a.pid, walkId: "w", animalId: "a", species: "moose", photoId: "p", stars: 2, distM: 10, tMs: 1, lat: 59, lon: 13 });
    expect((await a.open()).getView().residents.map((r) => r.species)).toEqual([null, "moose", null]);
    a.db.close();
  });

  it("följer med i export och import, och hör till sin egen spelare", async () => {
    const a = await setup();
    await a.s.nameResident("l1", "Stora Berta");
    const p = await applyImport(a.repo, parseImport((await exportProfile(a.repo, a.pid)).bytes), { mode: "new", newId: "p9" });
    expect((await a.repo.residents(p.id)).find((r) => r.id === "l1")?.name).toBe("Stora Berta");
    await a.s.nameResident("l1", "Berta");
    expect((await a.repo.residents(p.id)).find((r) => r.id === "l1")?.name).toBe("Stora Berta");
    a.db.close();
  });

  it("namnet följer djuret på kartan och ändras direkt", async () => {
    const a = await setup();
    // Det hemliga djuret syns alltid i sitt reservat, så testet är inte beroende av slumpen.
    const ring = [[-1000, -200], [0, -200], [0, 800], [-1000, 800]].map(([x, y]) => { const p = simPoint(x, y); return [p.lon, p.lat] as [number, number]; });
    await a.repo.replaceReserves(a.pid, [{ id: "r1", rings: [ring], areaM2: 1_000_000, createdAt: 0, updatedAt: 0 }]);
    a.s = await a.open();
    await a.s.nameResident("x1", "Bamse");
    await a.s.start();
    for (let i = 1; i <= 30; i++) { a.clock.t += 1000; a.s.injectGps({ type: "fix", receivedAtMs: a.clock.t, fix: { latitude: simPoint(-500 + (i % 3), 280).lat, longitude: simPoint(-500 + (i % 3), 280).lon, accuracyM: 5, timestampMs: a.clock.t, speedMps: null, headingDeg: null } }); await new Promise((r) => setTimeout(r, 0)); }
    const seen = () => a.s.getView().animals.find((x) => x.id === "x1");
    expect(seen()?.name).toBe("Bamse");
    // Bara djur som bor i reservatet är märkta, och bara de går att namnge.
    expect(seen()?.resident).toBe(true);
    expect(a.s.getView().animals.filter((x) => x.resident).map((x) => x.id).every((id) => RESIDENTS.some((r) => r.id === id))).toBe(true);
    await a.s.nameResident("x1", "Bruno");
    expect(seen()?.name).toBe("Bruno");
    await a.s.nameResident("x1", "");
    expect(seen()).toBeDefined();
    expect(seen()?.name).toBeUndefined();
    a.db.close();
  });
});
