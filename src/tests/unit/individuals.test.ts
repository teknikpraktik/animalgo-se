import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { collectionFrom, discoveryFor, individualsOf } from "@/engine/collection";
import { fieldBook } from "@/engine/progress";
import { ALL_SPECIES } from "@/engine/species";
import { NOUNS } from "@/i18n/nouns";
import { LANGS, plural, t } from "@/i18n";
import { openDb } from "@/storage/idb";
import { Repo, type Observation } from "@/storage/repo";
import { applyImport, exportProfile, parseImport } from "@/storage/transfer";

/** En sparad observation (foto där djuret kom med om stars > 0). */
const ob = (id: string, animalId: string, species: Observation["species"], tMs: number, extra: Partial<Observation> = {}): Observation =>
  ({ id, profileId: "p1", walkId: "w1", animalId, species, photoId: `ph-${id}`, stars: 2, distM: 20, tMs, lat: 59.4, lon: 13.5, ...extra });

describe("individsamling: art, individ, foto", () => {
  it("ny art, ny individ och tidigare fotograferad individ skiljs åt", () => {
    const obs: Observation[] = [];
    expect(discoveryFor(obs, "red_fox", "a1")).toBe("species");
    obs.push(ob("o1", "a1", "red_fox", 1));
    expect(discoveryFor(obs, "red_fox", "a1")).toBe("known");
    expect(discoveryFor(obs, "red_fox", "a2")).toBe("individual");
    // Samma individ-ID hos en annan art är en annan individ (och här en ny art).
    expect(discoveryFor(obs, "moose", "a1")).toBe("species");
    // Ett foto där djuret inte kom med räknas inte som fynd.
    expect(discoveryFor([ob("o0", "a9", "badger", 1, { stars: 0 as 1 })], "badger", "a9")).toBe("species");
  });

  it("samma individ räknas en gång hur många foton det än blir; ersättningsindivider räknas var för sig", () => {
    // a1 fotograferas tre gånger. a2 är en ersättare (ny individ med eget ID efter att a1:s tidsfönster gått ut) av samma art.
    const obs = [ob("o1", "a1", "red_fox", 1), ob("o2", "a1", "red_fox", 2), ob("o3", "a1", "red_fox", 3_000_000), ob("o4", "a2", "red_fox", 8_000_000), ob("o5", "m7", "roe_deer", 9_000_000)];
    expect(collectionFrom(obs)).toEqual({ species: ["red_fox", "roe_deer"], individuals: 3, photos: 5 });
    expect(individualsOf(obs, "red_fox")).toBe(2);
    expect(individualsOf(obs, "moose")).toBe(0);
  });

  it("startsidans och fältdagbokens summor stämmer med varandra", () => {
    const obs = [ob("o1", "a1", "red_fox", 1), ob("o2", "a1", "red_fox", 5), ob("o3", "a2", "red_fox", 9), ob("o4", "b1", "hare", 3), ob("o5", "c1", "moose", 4, { stars: 0 as 1 })];
    const c = collectionFrom(obs), fb = fieldBook(obs);
    expect(fb.entries.reduce((n, e) => n + e.individuals, 0)).toBe(c.individuals);
    expect(fb.entries.reduce((n, e) => n + e.photos, 0)).toBe(c.photos);
    expect(fb.speciesFound).toBe(c.species.length);
    const fox = fb.entries.find((e) => e.species === "red_fox")!;
    expect(fox).toMatchObject({ found: true, individuals: 2, photos: 3, firstMs: 1, lastMs: 9 });
    expect(fb.entries.find((e) => e.species === "moose")).toMatchObject({ found: false, individuals: 0, photos: 0, firstMs: null, lastMs: null });
  });

  it("dubbletter av samma observation räknas inte två gånger", () => {
    const o = ob("o1", "a1", "red_fox", 1);
    expect(collectionFrom([o, { ...o }])).toEqual({ species: ["red_fox"], individuals: 1, photos: 1 });
    expect(fieldBook([o, { ...o }]).entries.find((e) => e.species === "red_fox")).toMatchObject({ individuals: 1, photos: 1 });
  });

  it("gammal data (med poäng, före individsamlingen) räknas utan migrering och utan påhittade ID:n", () => {
    const old = [ob("o1", "a1", "moose", 1, { points: 100 }), ob("o2", "a1", "moose", 2, { points: 40 }), ob("o3", "a3", "hare", 3, { points: 50 })];
    expect(collectionFrom(old)).toEqual({ species: ["moose", "hare"], individuals: 2, photos: 3 });
  });
});

describe("individsamling: lagring per profil, omstart, export och import", () => {
  it("per profil, beständigt mellan databasöppningar, oförändrat efter export och import, inga dubbletter", async () => {
    const name = "animal-go-test-individuals";
    let db = await openDb(indexedDB, name);
    let repo = new Repo(db);
    const a = await repo.ensureProfile("sv", 1);
    await repo.saveProfile({ ...a, name: "A" });
    await repo.saveProfile({ ...a, id: "pB", name: "B" });
    for (const [i, o] of [ob("o1", "a1", "red_fox", 10), ob("o2", "a1", "red_fox", 20), ob("o3", "a2", "red_fox", 30)].entries()) {
      await repo.savePhoto({ id: o.photoId, profileId: a.id, createdAt: o.tMs, blob: new Blob([new Uint8Array([i, 1, 2])], { type: "image/jpeg" }), width: 1, height: 1 });
      await repo.addObservation({ ...o, profileId: a.id });
    }
    await repo.savePhoto({ id: "phB", profileId: "pB", createdAt: 5, blob: new Blob([new Uint8Array([9])], { type: "image/jpeg" }), width: 1, height: 1 });
    await repo.addObservation({ ...ob("oB", "a1", "red_fox", 5), profileId: "pB", photoId: "phB" });
    // Samma observation sparad igen (t.ex. ett nytt försök efter ett avbrott) blir ingen dubblett.
    await repo.addObservation({ ...ob("o3", "a2", "red_fox", 30), profileId: a.id });
    expect(collectionFrom(await repo.observations(a.id))).toEqual({ species: ["red_fox"], individuals: 2, photos: 3 });
    expect(collectionFrom(await repo.observations("pB"))).toEqual({ species: ["red_fox"], individuals: 1, photos: 1 });
    db.close();

    // Omstart: ny anslutning, samma siffror.
    db = await openDb(indexedDB, name);
    repo = new Repo(db);
    expect(collectionFrom(await repo.observations(a.id))).toMatchObject({ individuals: 2, photos: 3 });

    // Export och import (ersätt) två gånger: samma samling, inga dubbletter. Import som ny profil: egen samling, originalet orört.
    const { bytes } = await exportProfile(repo, a.id, "test", 1);
    for (let i = 0; i < 2; i++) await applyImport(repo, parseImport(bytes), { mode: "replace", profileId: a.id });
    expect(collectionFrom(await repo.observations(a.id))).toEqual({ species: ["red_fox"], individuals: 2, photos: 3 });
    await applyImport(repo, parseImport(bytes), { mode: "new", newId: "pC" });
    expect(collectionFrom(await repo.observations("pC"))).toEqual({ species: ["red_fox"], individuals: 2, photos: 3 });
    expect(collectionFrom(await repo.observations(a.id))).toMatchObject({ individuals: 2, photos: 3 });
    expect(collectionFrom(await repo.observations("pB"))).toMatchObject({ individuals: 1, photos: 1 });
    db.close();
  });
});

describe("individsamling: texter på svenska och engelska", () => {
  it("alla arter har substantiv i singular och plural på båda språken", () => {
    for (const l of LANGS) for (const s of ALL_SPECIES) { expect(NOUNS[l][s].one, `${l}:${s}`).toBeTruthy(); expect(NOUNS[l][s].many, `${l}:${s}`).toBeTruthy(); }
  });

  it("återkopplingen och räknetexterna böjs rätt", () => {
    expect(t("sv", "result.first", { noun: NOUNS.sv.red_fox.one })).toBe("Din första fotograferade rödräv.");
    expect(t("sv", "result.firstNeuter", { noun: NOUNS.sv.roe_deer.one })).toBe("Ditt första fotograferade rådjur.");
    expect(t("sv", "result.count", { n: 7, nouns: NOUNS.sv.red_fox.many })).toBe("Du har nu fotograferat 7 olika rödrävar.");
    expect(t("sv", "result.again")).toBe("Du har fotograferat den här individen tidigare.");
    expect(t("sv", "result.discovery.known", { species: t("sv", "species.red_fox") })).toBe("Rödräv fotograferad");
    expect(t("en", "result.count", { n: 7, nouns: NOUNS.en.red_fox.many })).toBe("You have now photographed 7 different red foxes.");
    expect(plural(1)).toBe("one");
    expect(plural(0)).toBe("other");
    expect(t("sv", `home.individuals.${plural(1)}`, { n: 1 })).toBe("1 individ");
    expect(t("sv", `home.individuals.${plural(37)}`, { n: 37 })).toBe("37 individer");
    expect(t("en", `fieldbook.individuals.${plural(1)}`, { n: 1 })).toBe("1 individual");
    expect(t("sv", "result.discovery.knownNeuter", { species: t("sv", "species.roe_deer") })).toBe("Rådjur fotograferat");
    expect(t("en", "result.first", { noun: NOUNS.en.red_fox.one })).toBe("Your first photographed red fox.");
  });
});

describe("individsamling: fotomålet", () => {
  it("en ny individ går före en tidigare fotograferad, även om den står längre bort", async () => {
    const { betterPhotoTarget } = await import("@/play/session");
    expect(betterPhotoTarget({ distM: 15 }, { caught: true, distM: 8 })).toBe(true);
    expect(betterPhotoTarget({ caught: true, distM: 3 }, { distM: 15 })).toBe(false);
    expect(betterPhotoTarget({ distM: 5 }, { distM: 9 })).toBe(true);
    expect(betterPhotoTarget({ caught: true, distM: 5 }, { caught: true, distM: 9 })).toBe(true);
  });
});
