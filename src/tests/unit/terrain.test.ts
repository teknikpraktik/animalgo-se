import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { DEM_ZOOM, UPLAND_PROMINENCE_M, decodeTerrarium, loadTerrain, makeTerrain } from "@/geo/terrain";
import { makeEnvironment } from "@/geo/environment";
import { uplandAt } from "@/engine/world";
import { SPECIES, speciesWeight } from "@/engine/species";

const FIX = path.join(import.meta.dirname, "..", "fixtures", "dem");
const bytes = (f: string) => new Uint8Array(fs.readFileSync(path.join(FIX, f)));

/** Minimal PNG (RGB, filter "up" på varannan rad) med höjderna från `h(x, y)`, terrarium-kodade. */
function png(w: number, hgt: number, h: (x: number, y: number) => number): Uint8Array {
  const raw = Buffer.alloc((w * 3 + 1) * hgt);
  const rows: number[][] = [];
  for (let y = 0; y < hgt; y++) {
    const row: number[] = [];
    for (let x = 0; x < w; x++) { const v = h(x, y) + 32768; row.push(Math.floor(v / 256), Math.floor(v) % 256, Math.round((v % 1) * 256)); }
    rows.push(row);
    const o = y * (w * 3 + 1), f = y % 2 ? 2 : 0;
    raw[o] = f;
    for (let i = 0; i < row.length; i++) raw[o + 1 + i] = f === 2 ? (row[i] - rows[y - 1][i]) & 255 : row[i];
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "ascii"), data, Buffer.alloc(4)]); // CRC läses inte
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

describe("höjddata (terrarium)", () => {
  it("avkodar höjder med filter, även under havsytan", async () => {
    const t = await decodeTerrarium(png(4, 3, (x, y) => x * 10 + y - 2));
    expect([t.w, t.h]).toEqual([4, 3]);
    expect(Array.from(t.e)).toEqual([-2, 8, 18, 28, -1, 9, 19, 29, 0, 10, 20, 30]);
  });

  it("Bryngfjordsbacken i Karlstad räknas som höglänt, stadens plana delar inte", async () => {
    const terrain = await loadTerrain({ lat: 59.4226, lon: 13.4581 }, 100, async (z, x, y) => (z === DEM_ZOOM ? bytes(`${z}_${x}_${y}.png`) : null));
    expect(terrain).not.toBeNull();
    const top = { lat: 59.4226, lon: 13.4581 };
    // Backens topp: 96 m ö.h. enligt SkiResort.com, och ungefär 30 m över omgivningen.
    expect(terrain!.elevationM(top)!).toBeGreaterThan(88);
    expect(terrain!.elevationM(top)!).toBeLessThan(102);
    expect(terrain!.prominenceM(top)!).toBeGreaterThanOrEqual(UPLAND_PROMINENCE_M + 5);
    const env = makeEnvironment([], terrain);
    expect(uplandAt(env, top)).toBe(true);
    // Vid foten av backen, nära Klarälven, och på åkrarna söder om den: inte höglänt.
    for (const p of [{ lat: 59.4155, lon: 13.4581 }, { lat: 59.4300, lon: 13.4900 }]) expect(uplandAt(env, p), JSON.stringify(p)).toBe(false);
  });

  it("utan höjddata gäller bara fjällregionen", () => {
    const env = makeEnvironment([]);
    expect(env.prominenceM!({ lat: 59.4226, lon: 13.4581 })).toBeNull();
    expect(uplandAt(env, { lat: 59.4226, lon: 13.4581 })).toBe(false);
    expect(uplandAt(env, { lat: 61.16, lon: 13.26 })).toBe(true);
  });

  it("en kulle på 30 m i platt land: toppen räknas, sluttningens nedre del inte; renen får vikt bara på toppen", async () => {
    // En kon mitt i rutan: 30 m hög, radie 20 px (~400 m på z12), på 50 m ö.h.
    const cone = await decodeTerrarium(png(256, 256, (x, y) => 50 + Math.max(0, 30 - 1.5 * Math.hypot(x - 128, y - 128))));
    const z = DEM_ZOOM, tx = 2201, ty = 1202, n = 2 ** z;
    const tiles = new Map([[`${tx},${ty}`, cone]]);
    const terrain = makeTerrain(tiles);
    const at = (px: number, py: number) => {
      const lon = ((tx + px / 256) / n) * 360 - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + py / 256)) / n))) * 180) / Math.PI;
      return { lat, lon };
    };
    const env = makeEnvironment([], terrain);
    expect(uplandAt(env, at(128.5, 128.5))).toBe(true);
    expect(uplandAt(env, at(128.5 + 15, 128.5))).toBe(false);
    const ctx = { habitat: "open" as const, forestNear: false, water: { distToWater: () => Infinity }, phase: "dawn" as const, level: 0 as const };
    expect(speciesWeight(SPECIES.reindeer, { ...ctx, upland: uplandAt(env, at(128.5, 128.5)) })).toBeGreaterThan(0);
    expect(speciesWeight(SPECIES.reindeer, { ...ctx, upland: uplandAt(env, at(160, 160)) })).toBe(0);
  });
});
