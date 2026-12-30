import { describe, expect, it } from "vitest";
import { NET_IMG, NET_TIMES, NetScene, netLayout } from "@/app/_client/netScene";
import { FISH_WEIGHT, maxWeightG, visualSize } from "@/engine/fishWeight";
import { FISH_SPECIES } from "@/engine/species";
import { FISH_SFX } from "@/audio/samples";
import { existsSync, readFileSync } from "node:fs";

describe("AR-fångsten: håven", () => {
  it("håven ligger inom skärmen: bågen i bredd, strax under mitten, på mobiler och i liggande format", () => {
    for (const [W, H] of [[360, 780], [390, 844], [430, 932], [844, 390]]) {
      const L = netLayout(W, H);
      expect(L.hx - L.hrx, `${W}×${H}`).toBeGreaterThan(0);
      expect(L.hx + L.hrx).toBeLessThan(W);
      expect(L.hy - L.hry).toBeGreaterThan(H * 0.2);
      expect(L.hy + L.hry).toBeLessThan(H * 0.9);
      expect(L.hrx / L.s).toBeCloseTo(NET_IMG.hoop.rx, 6);
    }
  });

  it("fiskens storlek i håven följer vikten: 0 för minsta, 1 för största och växande", () => {
    for (const sp of FISH_SPECIES) {
      expect(visualSize(sp, FISH_WEIGHT[sp]![0][0])).toBeCloseTo(0, 9);
      expect(visualSize(sp, maxWeightG(sp))).toBeCloseTo(1, 9);
      let prev = -1;
      for (let g = FISH_WEIGHT[sp]![0][0]; g <= maxWeightG(sp); g += 50) { const v = visualSize(sp, g); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
    }
    // Längden växer som kubikroten ur vikten: en åttondel så tung fisk är ungefär halva längden (inom artens spann).
    expect(visualSize("pike", 2500)).toBeLessThan(visualSize("pike", 20_000) * 0.6);
  });

  it("släppet tar sin tid och är kortare med reducerad rörelse", () => {
    const img = {} as HTMLImageElement;
    const a = new NetScene(img, null, 0.5, false, 0), b = new NetScene(img, null, 0.5, true, 0);
    expect(a.released(10_000)).toBe(false);
    a.release(1000); b.release(1000);
    a.release(1500); // ett andra tryck flyttar inte släppet
    expect(a.released(1000 + NET_TIMES.releaseMs - 1)).toBe(false);
    expect(a.released(1000 + NET_TIMES.releaseMs)).toBe(true);
    expect(b.released(1000 + NET_TIMES.stillReleaseMs)).toBe(true);
    expect(NET_TIMES.stillReleaseMs).toBeLessThan(NET_TIMES.releaseMs / 3);
  });

  it("bilderna och ljuden finns: en bild per fisk, håven, och håvens tre ljud", () => {
    for (const sp of FISH_SPECIES) expect(existsSync(`public/fishing/fish/${sp}.webp`), sp).toBe(true);
    expect(existsSync("public/fishing/net.webp")).toBe(true);
    for (const id of ["net", "water", "release", "drag-creak"] as const) {
      expect(FISH_SFX).toContain(id);
      expect(readFileSync(`public/sounds/fishing/${id}.mp3`).length).toBeGreaterThan(2000);
    }
  });
});
