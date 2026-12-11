import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ALL_SPECIES, SPECIES } from "@/engine/species";
import { imagesFor, nearestPoses, poseName, type VariantImages } from "@/camera/variants";
import type { AnimalImages } from "@/app/_client/CameraView";

const manifest = JSON.parse(readFileSync(path.join(process.cwd(), "public/animals/manifest.json"), "utf8")) as {
  species: Record<string, { views: AnimalImages; variants?: Record<string, VariantImages> }>;
};
const allSrc = (v: AnimalImages) => (["side", "quarter", "front", "back"] as const).flatMap((k) => (v[k] ? [v[k]!.calm, v[k]!.alert, ...(v[k]!.rest ? [v[k]!.rest!] : [])] : [])).map((i) => i.src);

describe("variantbilder (fas 3, 1D)", () => {
  it("posens namn ur filnamnet", () => {
    expect(poseName("/animals/lynx/front-stand-flip.webp")).toBe("front-stand-flip");
    expect(poseName("/animals/squirrel/black/side-lie.webp")).toBe("side-lie");
  });
  it("närmaste pose: samma, utan spegling, samma hållning i närmaste vinkel, sedan den andra hållningen", () => {
    expect(nearestPoses("front-stand-flip").slice(0, 5)).toEqual(["front-stand-flip", "front-stand", "quarter-stand", "side-stand", "front-lie"]);
    expect(nearestPoses("side-lie")).toEqual(["side-lie", "quarter-lie", "front-lie", "side-stand", "quarter-stand", "front-stand"]);
  });
  it("en variant med bilder använder aldrig den vanliga individens bild; en variant utan bilder ritas som i dag", () => {
    const views = manifest.species.squirrel!.views;
    const v: VariantImages = { poses: { "side-stand": { src: "/v/side-stand.webp", aspect: 1 }, "front-lie": { src: "/v/front-lie.webp", aspect: 1 } } };
    const out = imagesFor(views, "black", { black: v });
    for (const src of allSrc(out)) expect(src.startsWith("/v/"), src).toBe(true);
    expect(views.side.calm.src).toBe("/animals/squirrel/side-stand.webp");
    expect(out.side.calm.src).toBe("/v/side-stand.webp");
    expect(imagesFor(views, "black", {})).toBe(views);
    expect(imagesFor(views, "black", { black: { poses: {} } })).toBe(views);
    expect(imagesFor(views, undefined, { black: v })).toBe(views);
  });
  it("hela ark: varje bild byts mot variantens bild av samma pose", () => {
    for (const sp of ALL_SPECIES) {
      const views = manifest.species[sp]!.views;
      const poses = Object.fromEntries(allSrc(views).map((s) => [poseName(s), { src: `/x/${poseName(s)}.webp`, aspect: 1 }]));
      for (const src of allSrc(imagesFor(views, "v", { v: { poses } }))) expect(src).toMatch(/^\/x\//);
      const out = imagesFor(views, "v", { v: { poses } });
      expect(poseName(out.side.calm.src)).toBe(poseName(views.side.calm.src));
    }
  });
  it("manifestets varianter: bara artens egna varianter, och alla filer finns", () => {
    for (const sp of ALL_SPECIES) for (const [id, v] of Object.entries(manifest.species[sp]!.variants ?? {})) {
      expect((SPECIES[sp].variants ?? []).map((x) => x.id), `${sp} ${id}`).toContain(id);
      for (const [pose, im] of Object.entries(v.poses)) {
        expect(nearestPoses(pose)[0]).toBe(pose);
        expect(existsSync(path.join(process.cwd(), "public", im.src)), im.src).toBe(true);
      }
    }
  });
});
