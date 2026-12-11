import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { haversineM, type LatLon } from "@/geo/geometry";
import { openDb } from "@/storage/idb";
import { Repo } from "@/storage/repo";
import { totalWalkedM, WalkSession } from "@/play/session";
import { simEnvironment, simPoint } from "@/sim/env";

/** En promenad i den syntetiska miljön med simulerad klocka och injicerad GPS (samma väg som riktig GPS genom filtret). */
async function setup(dbName: string, t0 = Date.UTC(2026, 5, 1, 8, 0, 0)) {
  const db = await openDb(indexedDB, dbName);
  const repo = new Repo(db);
  let t = t0;
  let n = 0;
  const logs: { event: string; data?: Record<string, unknown> }[] = [];
  const s = new WalkSession({ geo: undefined, repo, loadEnv: async () => simEnvironment(), now: () => t, newId: () => `id${++n}`, onLog: (event, data) => logs.push({ event, data }) });
  const fix = (p: LatLon, acc = 5) => s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.lat, longitude: p.lon, accuracyM: acc, timestampMs: t, speedMps: null, headingDeg: null } });
  const walkTo = async (from: [number, number], to: [number, number], speed = 1.3) => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const k = Math.max(1, Math.round(d / speed));
    for (let i = 1; i <= k; i++) { t += 1000; fix(simPoint(from[0] + ((to[0] - from[0]) * i) / k, from[1] + ((to[1] - from[1]) * i) / k)); }
    await new Promise((r) => setTimeout(r, 0));
  };
  return { db, repo, s, fix, walkTo, logs, advance: (ms: number) => { t += ms; }, now: () => t };
}

describe("promenadsessionen", () => {
  it("en slinga runt ett kvarter blir ett reservat; djur dyker upp; allt finns kvar efter omstart", async () => {
    const a = await setup("animal-go-test-session");
    await a.s.init("sv");
    expect(a.s.getView().stage).toBe("idle");
    await a.s.start();
    // Kvarter i parken: 160 × 160 m, sedan en sträcka för fler möten.
    const loop: [number, number][] = [[-500, 300], [-500, 460], [-340, 460], [-340, 300], [-500, 300]];
    a.fix(simPoint(...loop[0]));
    for (let i = 1; i < loop.length; i++) await a.walkTo(loop[i - 1], loop[i]);
    for (let i = 0; i < 12; i++) { a.advance(1000); a.fix(simPoint(-500, 300)); }
    await new Promise((r) => setTimeout(r, 20));
    const v = a.s.getView();
    expect(v.reserves.length).toBe(1);
    expect(v.totalAreaM2 / 25_600).toBeGreaterThan(0.85);
    expect(v.totalAreaM2 / 25_600).toBeLessThan(1.1);
    expect(v.lastClosure?.ha).toBeGreaterThan(2);
    await a.walkTo([-500, 300], [-500, 900]);
    expect(a.logs.some((l) => l.event === "animal_appear")).toBe(true);
    const track = a.s.getView().track.length;
    a.s.onPageHide();
    await new Promise((r) => setTimeout(r, 20));
    a.db.close();

    // "Omstart": ny session mot samma databas.
    const b = await setup("animal-go-test-session", a.now());
    await b.s.init("sv");
    const w = b.s.getView();
    expect(w.stage).toBe("paused");
    expect(w.track.length).toBe(track);
    expect(w.reserves.length).toBe(1);
    await b.s.start();
    expect(b.s.getView().stage).toBe("walking");
    // Total sträcka (Per): pågående promenad räknas med, och totalen finns kvar efter avslut och omstart.
    const walking = totalWalkedM(b.s.getView());
    expect(walking).toBeGreaterThan(1000);
    const sum = await b.s.end();
    expect(b.s.getView().stage).toBe("idle");
    expect((await b.repo.walks(w.profile!.id))[0].endedAt).not.toBeNull();
    expect(sum?.totalWalkedM).toBeCloseTo(walking, 6);
    expect(totalWalkedM(b.s.getView())).toBeCloseTo(walking, 6);
    b.s.onPageHide();
    b.db.close();
    const c = await setup("animal-go-test-session", b.now());
    await c.s.init("sv");
    expect(c.s.getView().walkedM).toBeCloseTo(walking, 6);
    c.db.close();
  });

  it("smyg fram till ett djur, stå still och fotografera: betyg, poäng och ny art", async () => {
    const a = await setup("animal-go-test-photo");
    await a.s.init("sv");
    await a.s.start();
    // Gå tills ett djur dyker upp.
    // Startpunkten beror på världsnyckeln: här finns ett djur som har en väg bort efter fotot (annars försvinner det på stället, som det ska).
    let p: [number, number] = [-900, -800];
    a.fix(simPoint(...p));
    for (let leg = 0; leg < 20 && !a.s.getView().animals.length; leg++) { const q: [number, number] = [p[0], p[1] + 100]; await a.walkTo(p, q); p = q; }
    const animal = a.s.getView().animals[0];
    expect(animal).toBeDefined();
    // Närma sig långsamt (GPS-fart 0,4 m/s räknas som stilla/smyg utan rörelsesensor) till halva fotoavståndet.
    const target: LatLon = { lat: animal.lat, lon: animal.lon };
    let me = simPoint(...p);
    for (let i = 0; i < 1000; i++) {
      const cur = a.s.getView().animals.find((x) => x.id === animal.id);
      if (!cur || cur.state === "flee") break;
      const d = haversineM(me, cur);
      if (d < 8) break;
      const k = 0.4 / d;
      me = { lat: me.lat + (cur.lat - me.lat) * k, lon: me.lon + (cur.lon - me.lon) * k };
      a.advance(1000);
      a.fix(me);
    }
    for (let i = 0; i < 8; i++) { a.advance(1000); a.fix(me); }
    const v = a.s.getView();
    expect(v.photoTarget?.id).toBe(animal.id);
    expect(v.photoTarget?.ready).toBe(true);
    const res = await a.s.photo(animal.id, { blob: new Blob(["x"]), width: 10, height: 10, placement: { x: 0.5, y: 0.6, heightFrac: 0.2, offAxisDeg: 0, inFrame: true } });
    expect(res?.inFrame).toBe(true);
    expect(res?.newSpecies).toBe(true);
    expect(res && "points" in res).toBe(false);
    expect(a.s.getView().collection.species).toContain(animal.species);
    // Inga poäng sparas längre.
    expect((await a.repo.observations(v.profile!.id))[0].points).toBeUndefined();
    expect(res?.discovery).toBe("species");
    expect(res?.speciesIndividuals).toBe(1);
    // Individsamling: individen visas som tidigare fotograferad men går att fotografera igen; fotot sparas, individen räknas inte igen.
    a.advance(1000); a.fix(me);
    const after = a.s.getView();
    expect(after.animals.find((x) => x.id === animal.id)?.caught).toBe(true);
    const shot2 = { blob: new Blob(["y"]), width: 10, height: 10, placement: { x: 0.5, y: 0.6, heightFrac: 0.2, offAxisDeg: 0, inFrame: true } };
    const again = await a.s.photo(animal.id, shot2);
    expect(again?.inFrame).toBe(true);
    expect(again?.discovery).toBe("known");
    expect(again?.newSpecies).toBe(false);
    expect(again?.speciesIndividuals).toBe(1);
    expect(a.s.getView().collection).toMatchObject({ individuals: 1, photos: 2, species: [animal.species] });
    expect((await a.repo.observations(v.profile!.id)).length).toBe(2);
    a.s.onPageHide();
    await new Promise((r) => setTimeout(r, 20));
    a.db.close();

    // Omstart: samma individ är fortfarande känd (identiteten ligger i de sparade observationerna), räkningen är oförändrad.
    const b = await setup("animal-go-test-photo", a.now());
    await b.s.init("sv");
    expect(b.s.getView().collection).toMatchObject({ individuals: 1, photos: 2 });
    await b.s.start();
    b.fix(me);
    const still = b.s.getView().animals.find((x) => x.id === animal.id);
    // Snapshoten bär motorns tillstånd, så samma individ finns kvar på kartan, fortfarande markerad som fotograferad.
    expect(still?.caught).toBe(true);
    const third = await b.s.photo(animal.id, shot2);
    expect(third?.inFrame).toBe(true);
    expect(third?.discovery).toBe("known");
    expect(b.s.getView().collection).toMatchObject({ individuals: 1, photos: 3 });
    b.db.close();
    void target;
  });

  it("profilbyte under en promenad pausar och sparar den; tillbaka på profilen fortsätter den", async () => {
    const a = await setup("animal-go-test-switch");
    await a.s.init("sv");
    const first = a.s.getView().profile!;
    await a.s.start();
    a.fix(simPoint(-500, 300));
    await a.walkTo([-500, 300], [-500, 420]);
    const track = a.s.getView().track.length;
    expect(track).toBeGreaterThan(10);
    const other = await a.s.createProfile("Alva", "child", "sv");
    expect(other).not.toBeNull();
    expect(a.s.getView().stage).toBe("walking"); // att skapa en spelare påverkar inte promenaden
    expect(await a.s.switchProfile(other!.id)).toBe(true);
    let v = a.s.getView();
    expect(v.profile!.id).toBe(other!.id);
    expect(v.stage).toBe("idle");
    expect(v.track.length).toBe(0);
    // Tillbaka: promenaden är pausad med spåret kvar och kan fortsätta.
    expect(await a.s.switchProfile(first.id)).toBe(true);
    v = a.s.getView();
    expect(v.profile!.id).toBe(first.id);
    expect(v.stage).toBe("paused");
    expect(v.track.length).toBe(track);
    await a.s.start();
    expect(a.s.getView().stage).toBe("walking");
    // Att radera en annan profil påverkar inte den pågående promenaden.
    expect(await a.s.deleteProfile(other!.id)).toBe(true);
    expect(a.s.getView().stage).toBe("walking");
    expect(a.s.getView().profiles.map((x) => x.id)).toEqual([first.id]);
    await a.s.end();
    a.db.close();
  });

  it("ett avbrott i gångfart fylls i på kartan; ett långt hopp (bil) ger ett meddelande och bryter spåret", async () => {
    const a = await setup("animal-go-test-gap");
    await a.s.init("sv");
    await a.s.start();
    a.fix(simPoint(-500, 300));
    await a.walkTo([-500, 300], [-500, 400]);
    // Samtal: 3 minuter utan fixar, 200 m längre bort.
    a.advance(180_000);
    a.fix(simPoint(-500, 600));
    await a.walkTo([-500, 600], [-500, 650]);
    let v = a.s.getView();
    expect(v.trackMap.bridged).toHaveLength(1);
    expect(v.notice?.key).not.toBe("walk.trackGap");
    // Bil: 2 km på 2 minuter.
    a.advance(120_000);
    a.fix(simPoint(1500, 600));
    await a.walkTo([1500, 600], [1500, 650]);
    v = a.s.getView();
    expect(v.trackMap.bridged).toHaveLength(1);
    expect(v.trackMap.solid.length).toBeGreaterThanOrEqual(3);
    expect(a.logs.some((l) => l.event === "track_gap")).toBe(true);
    const sum = await a.s.end();
    expect(sum?.distanceM).toBeGreaterThan(100);
    a.db.close();
  });
});
