import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FISHING, fishingAt, fishingTier } from "@/engine/fishing";
import { makeEnvironment } from "@/geo/environment";
import { fromLocal, type LatLon } from "@/geo/geometry";
import { decodeFeatures, type MvtFeature, type MvtValue } from "@/geo/mvt";

const O: LatLon = { lat: 59.4, lon: 13.5 };
/** Kvadrat med sidan `side` m, sydvästra hörnet `x0`, `y0` m öster och norr om `o`. */
const square = (x0: number, y0: number, side: number, o = O): LatLon[] =>
  [[x0, y0], [x0 + side, y0], [x0 + side, y0 + side], [x0, y0 + side]].map(([x, y]) => fromLocal(o, { x, y }));
const water = (ring: LatLon[], props: Record<string, MvtValue> = { class: "lake" }, tile?: MvtFeature["tile"]): MvtFeature => ({ layer: "water", type: 3, props, polygons: [[ring]], ...(tile ? { tile } : {}) });
const at = (x: number, y: number, o = O) => fromLocal(o, { x, y });

describe("vattnets yta över rutgränser", () => {
  // Två grannrutor på z14 och en sjö som korsar gränsen. Varje ruta ger sin del plus en buffert på ca 20 m in i grannrutan, som kartans
  // tiles gör. Förut fick varje del sin egen yta; nu klipps delarna mot sina rutor och summeras per OSM-id.
  const z = 14, y = 4811, n = 2 ** z;
  const edge = ((8805 / n) * 360) - 180;
  const lat0 = 59.405, dLat = 200 / 111_320, dLon = 150 / (111_320 * Math.cos((lat0 * Math.PI) / 180));
  const buf = 20 / (111_320 * Math.cos((lat0 * Math.PI) / 180));
  const rect = (w: number, e: number): LatLon[] => [{ lat: lat0, lon: w }, { lat: lat0, lon: e }, { lat: lat0 + dLat, lon: e }, { lat: lat0 + dLat, lon: w }];
  const west = water(rect(edge - dLon, edge + buf), { class: "lake", id: 42 }, { z, x: 8804, y });
  const east = water(rect(edge - buf, edge + dLon), { class: "lake", id: 42 }, { z, x: 8805, y });
  const fullM2 = 300 * 200;

  it("delarna summeras till hela sjöns yta (inte bara den egna delen, och bufferten räknas inte två gånger)", () => {
    const env = makeEnvironment([west, east]);
    const w = env.watersNear({ lat: lat0 + dLat / 2, lon: edge - dLon - 30 / (111_320 * Math.cos((lat0 * Math.PI) / 180)) }, 80);
    expect(w).toHaveLength(1);
    expect(w[0].areaM2).toBeGreaterThan(fullM2 * 0.98);
    expect(w[0].areaM2).toBeLessThan(fullM2 * 1.02);
  });
  it("utan id slås delarna ändå ihop, eftersom de ligger intill varandra", () => {
    const env = makeEnvironment([{ ...west, props: { class: "lake" } }, { ...east, props: { class: "lake" } }]);
    for (const x of env.watersNear({ lat: lat0 + dLat / 2, lon: edge }, 80)) expect(x.areaM2).toBeCloseTo(fullM2, -3);
  });
  it("riktiga rutor: varje vatten ett id, ytan klipps mot rutan", () => {
    const f = decodeFeatures(new Uint8Array(readFileSync("src/tests/fixtures/mvt/14-8805-4811.pbf")), 14, 8805, 4811, new Set(["water"]));
    expect(f.every((x) => x.tile?.x === 8805 && x.props.id !== undefined)).toBe(true);
  });
});

describe("vatten som delas vid broar", () => {
  // Klarälven är flera ytor med olika id, delade vid broarna. Utan sammanslagning växlade nivån längs samma älv (1, 2 och 3 i Karlstad).
  const piece = (x0: number, id: number, cls = "river") => water(square(x0, 0, 150), { class: cls, id });
  it("två älvdelar 20 m isär räknas som en älv", () => {
    const env = makeEnvironment([piece(0, 1), piece(170, 2)]);
    expect(env.watersNear(at(75, -30), 80)[0].areaM2).toBeCloseTo(2 * 150 * 150, -2);
  });
  it("50 m isär: två vatten", () => {
    const env = makeEnvironment([piece(0, 1), piece(200, 2)]);
    expect(env.watersNear(at(75, -30), 80)[0].areaM2).toBeCloseTo(150 * 150, -2);
  });
  it("en sjö slås inte ihop med älven som rinner ut i den", () => {
    const env = makeEnvironment([piece(0, 1, "lake"), piece(150, 2, "river")]);
    expect(env.watersNear(at(75, -30), 80).find((w) => w.cls === "lake")!.areaM2).toBeCloseTo(150 * 150, -2);
  });
});

describe("fiskeplatser", () => {
  const lake = (side: number, props: Record<string, MvtValue> = { class: "lake" }, o = O) => makeEnvironment([water(square(0, 0, side, o), props)]);

  it("nivån följer ytan: 1, 5 och 10 ha", () => {
    expect(fishingTier({ areaM2: 9_999, cls: "lake", at: O })).toBeNull();
    expect(fishingTier({ areaM2: 10_000, cls: "lake", at: O })).toBe(1);
    expect(fishingTier({ areaM2: 50_000, cls: "river", at: O })).toBe(2);
    expect(fishingTier({ areaM2: 100_000, cls: "lake", at: O })).toBe(3);
    expect(FISHING.tierM2).toEqual([10_000, 50_000, 100_000]);
  });
  it("8 m från en sjö på 2,25 ha: fiskeplats nivå 1, kastet går mot sjön", () => {
    const r = fishingAt(lake(150), at(75, -8));
    expect(r.kind).toBe("spot");
    if (r.kind !== "spot") return;
    expect(r.tier).toBe(1);
    expect(r.water).toBe("lake");
    expect(r.distM).toBeCloseTo(8, 0);
    expect(Math.abs(r.bearingDeg)).toBeLessThan(2); // norrut
  });
  it("större sjöar ger högre nivå", () => {
    expect(fishingAt(lake(250), at(125, -5))).toMatchObject({ kind: "spot", tier: 2 });
    expect(fishingAt(lake(400), at(200, -5))).toMatchObject({ kind: "spot", tier: 3 });
  });
  it("en damm under 1 ha räknas inte", () => {
    expect(fishingAt(lake(80), at(40, -5)).kind).toBe("none");
  });
  it("fälttestet: bara 0–10 m från strandkanten (förut 12–80 m)", () => {
    expect(FISHING.maxM).toBe(10);
    expect(fishingAt(lake(400), at(200, -1)).kind).toBe("spot");
    expect(fishingAt(lake(400), at(200, -9.5)).kind).toBe("spot");
    expect(fishingAt(lake(400), at(200, -12)).kind).toBe("none");
    expect(fishingAt(lake(400), at(200, -40)).kind).toBe("none");
  });
  it("GPS:en i vattnet nära stranden räknas som stranden, och kastet går ut från stranden", () => {
    const r = fishingAt(lake(400), at(200, 6));
    expect(r).toMatchObject({ kind: "spot", tier: 3, distM: 0 });
    const w180 = (b: number) => ((b + 540) % 360) - 180;
    if (r.kind === "spot") expect(Math.abs(w180(r.bearingDeg))).toBeLessThan(2); // stranden i söder, vattnet norrut
    const e = fishingAt(lake(400), at(394, 200)); // 6 m från östra stranden
    if (e.kind === "spot") expect(Math.abs(w180(e.bearingDeg) + 90)).toBeLessThan(2); // västerut, ut i sjön
    expect(e.kind).toBe("spot");
  });
  it("längre ut i vattnet (is, båt): ingen fiskeplats", () => {
    expect(fishingAt(lake(150), at(75, 75)).kind).toBe("onWater");
    expect(fishingAt(lake(400), at(200, 15)).kind).toBe("onWater");
  });
  it("rutans buffert räknas inte som strand", () => {
    // En sjö som korsar en rutgräns: mitt på gränsen, långt från stranden, ligger buffertens kant bara några meter bort.
    const z = 14, y = 4811, n = 2 ** z, edge = ((8805 / n) * 360) - 180, lat0 = 59.405;
    const m = (dx: number) => dx / (111_320 * Math.cos((lat0 * Math.PI) / 180)), dLat = 300 / 111_320;
    const rect = (w: number, e: number): LatLon[] => [{ lat: lat0, lon: w }, { lat: lat0, lon: e }, { lat: lat0 + dLat, lon: e }, { lat: lat0 + dLat, lon: w }];
    const env = makeEnvironment([
      water(rect(edge - m(200), edge + m(20)), { class: "lake", id: 7 }, { z, x: 8804, y }),
      water(rect(edge - m(20), edge + m(200)), { class: "lake", id: 7 }, { z, x: 8805, y }),
    ]);
    expect(fishingAt(env, { lat: lat0 + dLat / 2, lon: edge + m(15) }).kind).toBe("onWater");
  });
  it("älv räknas som älv", () => {
    expect(fishingAt(lake(250, { class: "river" }), at(125, -5))).toMatchObject({ kind: "spot", water: "river" });
  });
  it("havet: Östersjökusten ja (nivå 3), västkusten nej", () => {
    const baltic = { lat: 59.3, lon: 18.1 }, westCoast = { lat: 57.7, lon: 11.8 };
    expect(fishingAt(lake(400, { class: "ocean" }, baltic), at(200, -5, baltic))).toMatchObject({ kind: "spot", tier: 3, water: "sea" });
    expect(fishingAt(lake(400, { class: "ocean" }, westCoast), at(200, -5, westCoast)).kind).toBe("none");
  });
  it("bassänger räknas aldrig", () => {
    expect(fishingAt(lake(400, { class: "swimming_pool" }), at(200, -5)).kind).toBe("none");
  });
});
