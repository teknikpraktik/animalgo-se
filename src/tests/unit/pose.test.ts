import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PoseHold, cameraPose, displayHeading, type Shown } from "@/camera/pose";
import { viewFor } from "@/camera/projection";
import { LAND_SPECIES } from "@/engine/species";
import { CAMERA_AUDIO, CAMERA_CALL, SoundDirector, cameraCallChance, cameraCallRoll } from "@/audio/director";

const manifest = JSON.parse(readFileSync(path.join(process.cwd(), "public/animals/manifest.json"), "utf8")) as {
  species: Record<string, { views: Record<string, Record<string, { src: string; aspect: number }>> }>;
};

describe("djurets uttryck i kameran (fas 3, 1C)", () => {
  it("tillstånd → pose", () => {
    expect(cameraPose("alert")).toBe("alert");
    expect(cameraPose("rest")).toBe("rest");
    for (const s of ["graze", "wander", "leave", "flee"] as const) expect(cameraPose(s)).toBe("calm");
  });
  it("ett vaksamt djur vänder sig mot spelaren (framifrån), andra följer sin kurs", () => {
    for (const bearing of [0, 37, 180, 271]) {
      expect(viewFor(displayHeading("alert", (bearing + 90) % 360, bearing), bearing)).toBe("front");
      expect(displayHeading("graze", 123, bearing)).toBe(123);
    }
  });
  it("alla 18 djur på land har lugn, vaksam och vilande bild för varje vinkel, och filerna finns", () => {
    expect(LAND_SPECIES).toHaveLength(18); // med katten och kronhjorten (2026-12-27)
    for (const sp of LAND_SPECIES) {
      const views = manifest.species[sp]?.views;
      expect(views, sp).toBeTruthy();
      for (const v of ["side", "quarter", "front", "back"]) for (const pose of ["calm", "alert"]) {
        const im = views[v]?.[pose];
        expect(im, `${sp} ${v} ${pose}`).toBeTruthy();
        expect(existsSync(path.join(process.cwd(), "public", im.src)), im.src).toBe(true);
        expect(im.aspect).toBeGreaterThan(0.3);
      }
    }
  });
  it("lodjur och tjäder: den vaksamma bilden framifrån är inte en hukande eller spelande bild", () => {
    expect(manifest.species.lynx.views.front.alert.src).toBe("/animals/lynx/front-stand-flip.webp");
    expect(manifest.species.capercaillie.views.front.alert.src).toBe("/animals/capercaillie/side-stand.webp");
  });
});

describe("lugna posebyten", () => {
  const a: Shown = { src: "a", aspect: 1, mirror: false }, b: Shown = { src: "b", aspect: 1, mirror: false };
  it("en ny bild visas högst en gång per 1,5 s och tonas över på 0,3 s", () => {
    const h = new PoseHold();
    expect(h.update(a, 0).cur).toBe(a);
    expect(h.update(b, 1000).cur).toBe(a); // för tidigt
    const r = h.update(b, 1500);
    expect(r.cur).toBe(b); expect(r.prev).toBe(a); expect(r.k).toBe(0);
    expect(h.update(b, 1650).k).toBeCloseTo(0.5);
    const done = h.update(b, 1800);
    expect(done.prev).toBeNull(); expect(done.k).toBe(1);
    expect(h.update(a, 2000).cur).toBe(b); // hålls igen
  });
  it("spegling räknas som en annan bild; med reducerad rörelse byts bilden direkt", () => {
    const h = new PoseHold();
    h.update(a, 0);
    const r = h.update({ ...a, mirror: true }, 2000, true);
    expect(r.cur.mirror).toBe(true); expect(r.prev).toBeNull(); expect(r.k).toBe(1);
  });
});

describe("läten i kameran (fas 3, 1C)", () => {
  // Hitta en individ som låter respektive inte låter i en situation (utfallet är bestämt per individ).
  const idWhere = (sp: Parameters<typeof cameraCallChance>[0], sit: "calm" | "alert", calls: boolean) => {
    for (let i = 0; i < 500; i++) if (cameraCallRoll(`x${i}`, sit, cameraCallChance(sp, sit)) === calls) return `x${i}`;
    throw new Error("ingen individ");
  };
  it("tysta arter låter aldrig; andelen följer tabellen", () => {
    for (const sp of ["lynx", "otter", "hedgehog", "badger"] as const) expect(CAMERA_CALL[sp]).toBeUndefined();
    let n = 0;
    for (let i = 0; i < 2000; i++) if (cameraCallRoll(`r${i}`, "alert", 0.6)) n++;
    expect(n / 2000).toBeGreaterThan(0.55); expect(n / 2000).toBeLessThan(0.65);
  });
  it("ett lugnt djur låter först efter en stund i bild, högst en gång per kamerasession", () => {
    const id = idWhere("squirrel", "calm", true), d = new SoundDirector();
    const base = { id, species: "squirrel" as const, state: "graze" };
    expect(d.cameraCall({ ...base, tMs: 100_000, inFrameMs: 500 })).toBeNull();
    expect(d.cameraCall({ ...base, tMs: 101_000, inFrameMs: CAMERA_AUDIO.inFrameMs })?.sample).toBe("squirrel");
    expect(d.cameraCall({ ...base, tMs: 200_000, inFrameMs: 5000, state: "alert" })).toBeNull();
    d.cameraOpened();
    expect(d.cameraCall({ ...base, tMs: 300_000, inFrameMs: 5000 })).not.toBeNull(); // ny kamerasession, samma utfall
  });
  it("samma individ låter inte om utfallet blev tyst, och djur som inte är i bild låter inte", () => {
    const id = idWhere("roe_deer", "alert", false), d = new SoundDirector();
    for (let t = 0; t < 5; t++) expect(d.cameraCall({ tMs: 100_000 + t * 30_000, id, species: "roe_deer", state: "alert", inFrameMs: 3000 })).toBeNull();
    const id2 = idWhere("roe_deer", "alert", true);
    expect(d.cameraCall({ tMs: 300_000, id: id2, species: "roe_deer", state: "alert", inFrameMs: 0 })).toBeNull();
    expect(d.cameraCall({ tMs: 300_000, id: id2, species: "roe_deer", state: "graze", inFrameMs: 5000 })).toBeNull(); // rådjur är tysta när de är lugna
    expect(d.cameraCall({ tMs: 300_100, id: id2, species: "roe_deer", state: "alert", inFrameMs: 100 })).not.toBeNull(); // blir vaksamt i bild
  });
  it("inte nära ett annat djurläte och inte medan rösten talar", () => {
    const id = idWhere("wild_boar", "alert", true), d = new SoundDirector();
    expect(d.cameraCall({ tMs: 100_000, id, species: "wild_boar", state: "alert", inFrameMs: 2000, quiet: true })).toBeNull();
    const d2 = new SoundDirector();
    const first = idWhere("squirrel", "alert", true);
    expect(d2.cameraCall({ tMs: 100_000, id: first, species: "squirrel", state: "alert", inFrameMs: 2000 })).not.toBeNull();
    expect(d2.cameraCall({ tMs: 110_000, id, species: "wild_boar", state: "alert", inFrameMs: 2000 })).toBeNull(); // < 20 s
  });
});
