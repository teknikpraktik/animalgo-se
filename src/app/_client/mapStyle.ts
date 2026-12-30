// Origin: teknikpraktik/solosurvival@033a121 src/app/_client/mapStyle.ts (omskriven: ljus friluftsstil med terrängskuggning)
import type { StyleSpecification } from "maplibre-gl";
import { DEM_URL } from "@/geo/terrain";

/**
 * Friluftskarta i sagobildens färger, men ljus nog för att läsas i solsken. Data från OpenFreeMap (OpenMapTiles-schema, OpenStreetMap), samma tiles som spelets miljö läser, så att
 * stigar, vatten och skog på kartan är exakt det som djuren förhåller sig till. Terrängskuggning ur öppna höjddata (Terrain Tiles på AWS,
 * för Sverige EU-DEM).
 * - Gratis, ingen nyckel. Villkor: https://openfreemap.org/tos/ (vanlig webbläsaranvändning är tillåten; massnedladdning är det inte, så
 *   appen och service workern förhandshämtar ALDRIG kartrutor). Höjddata: https://registry.opendata.aws/terrain-tiles/
 * - Attribution visas alltid i kartvyn, se MAP_ATTRIBUTION.
 * - Naturtyper som tydliga ytor (skog, öppen mark, åker, myr med streck, berg, sand), naturreservat med en svag ton, vatten och vattendrag
 *   i djupblått, stigar mörklila och streckade, vägar med kant. Etiketter för orter, sjöar, vattendrag, toppar och reservat.
 */
export const MAP_ATTRIBUTION = { text: "© OpenStreetMap · OpenFreeMap · © OpenMapTiles · Höjd: EU-DEM (Copernicus)", href: "https://www.openstreetmap.org/copyright" };

/** Tiles och typsnitt kommer från samma värd. */
export const OMT_TILEJSON = "https://tiles.openfreemap.org/planet";
export const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
/** Terrain Tiles (terrarium-kodade PNG, 256 px, CORS öppet). */
export const DEM_TILES = DEM_URL;
/** Myrens streckmönster ritas i koden (inga sprites att hämta), se `marshPattern`. */
export const MARSH_PATTERN = "marsh";

const w = (...stops: (number | number[])[]) => ["interpolate", ["exponential", 1.4], ["zoom"], ...stops.flat()] as unknown as number;
const lin = (...stops: (number | number[])[]) => ["interpolate", ["linear"], ["zoom"], ...stops.flat()] as unknown as number;

/** Färgerna är tagna ur startsidans bild (Per 2026-12-30): kvällsljus på marken, blågrön granskog, djupblå sjö, persika och lila. */
export const PALETTE = {
  paper: "#f6e6cf",
  wood: "#6ea08a",
  woodEdge: "#2f5f6c",
  grass: "#cfd493",
  scrub: "#a9bd86",
  farmland: "#f3cf9c",
  wetland: "#a9cbc4",
  marsh: "#5f8fa3",
  rock: "#c9bdd0",
  ice: "#eef0fa",
  sand: "#ffdcae",
  settled: "#eed6c0",
  industrial: "#d5c6d6",
  leisure: "#bfcf8f",
  reserve: "#2f6a68",
  building: "#cfa274",
  buildingEdge: "#4a3568",
  water: "#3f6db0",
  waterEdge: "#213f80",
  waterway: "#3f6db0",
  path: "#5b4a78",
  minor: "#fffaf0",
  minorCase: "#8d7aa8",
  major: "#ffd9a6",
  majorCase: "#7a5a92",
  motorway: "#ffab91",
  label: "#211b50",
  halo: "#fff9f0",
  waterLabel: "#fff3dc",
  waterHalo: "#213f80",
  reserveLabel: "#1f4f55",
} as const;

const MAJOR = ["primary", "secondary", "tertiary"];
/** Stigar i naturen (kraftiga) och gångvägar, trottoarer och cykelbanor (tunna och ljusa), så att stigarna syns i tätorten också. */
/** Rubriktypsnittet i kartan (samma fil som i fonts.css). */
const TITLE_FONT = "Fraunces Soft";
const TRAILS = ["path", "bridleway"];
const WALKWAYS = ["footway", "cycleway", "pedestrian", "steps"];
const halo = { "text-halo-color": PALETTE.halo, "text-halo-width": 1.6, "text-halo-blur": 0.8 };
const waterHalo = { "text-halo-color": PALETTE.waterHalo, "text-halo-width": 1.6, "text-halo-blur": 0.6 };
const NAME = ["coalesce", ["get", "name:sv"], ["get", "name"]] as unknown as string;

export const MAP_STYLE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  // Ortnamnen har samma typsnitt som rubrikerna i appen.
  "font-faces": { [TITLE_FONT]: "/fonts/fraunces-soft-latin-1.woff2" },
  sources: {
    omt: { type: "vector", url: OMT_TILEJSON, attribution: "OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors" },
    // Hela jorden som en yta, för papperstexturen (bakgrundslagrets mönster ritas inte med bilder som skapas i koden).
    paper: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]] } } },
    dem: { type: "raster-dem", tiles: [DEM_TILES], tileSize: 256, maxzoom: 12, encoding: "terrarium", attribution: "Terrain Tiles (Mapzen, AWS), EU-DEM: Copernicus" },
  },
  layers: [
    // --- Papper: allt är målat ovanpå en papperstextur; ytorna är halvgenomskinliga så att pappret syns igenom. ---
    { id: "bg", type: "background", paint: { "background-color": PALETTE.paper } },
    { id: "paper", type: "fill", source: "paper", paint: { "fill-pattern": "paper" } },
    // --- Markanvändning och naturtyper ---
    { id: "settled", type: "fill", source: "omt", "source-layer": "landuse", filter: ["in", "class", "residential", "suburb", "neighbourhood", "commercial", "retail", "school", "kindergarten", "university", "college", "hospital"], paint: { "fill-color": PALETTE.settled, "fill-opacity": 0.55 } },
    { id: "industrial", type: "fill", source: "omt", "source-layer": "landuse", filter: ["in", "class", "industrial", "railway", "quarry", "garages"], paint: { "fill-color": PALETTE.industrial, "fill-opacity": 0.6 } },
    { id: "farmland", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "farmland"], paint: { "fill-color": PALETTE.farmland, "fill-opacity": 0.75 } },
    { id: "grass", type: "fill", source: "omt", "source-layer": "landcover", filter: ["all", ["==", "class", "grass"], ["!=", "subclass", "scrub"]], paint: { "fill-color": PALETTE.grass, "fill-opacity": 0.8 } },
    { id: "scrub", type: "fill", source: "omt", "source-layer": "landcover", filter: ["all", ["==", "class", "grass"], ["==", "subclass", "scrub"]], paint: { "fill-color": PALETTE.scrub, "fill-opacity": 0.8 } },
    { id: "leisure", type: "fill", source: "omt", "source-layer": "landuse", filter: ["in", "class", "cemetery", "playground", "pitch", "stadium", "garden"], paint: { "fill-color": PALETTE.leisure, "fill-opacity": 0.8 } },
    { id: "open-wash", type: "fill", source: "omt", "source-layer": "landcover", filter: ["in", "class", "grass", "farmland"], paint: { "fill-pattern": "wash-light", "fill-opacity": 0.6 } },
    // Grundfärg under mönstret: syns om mönstret inte hunnit läggas till när en ruta ritas.
    { id: "wood-base", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "wood"], paint: { "fill-color": PALETTE.wood } },
    { id: "wood", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "wood"], paint: { "fill-pattern": "wood" } },
    { id: "wood-trees", type: "fill", source: "omt", "source-layer": "landcover", minzoom: 13, filter: ["==", "class", "wood"], paint: { "fill-pattern": "trees", "fill-opacity": lin(13, 0, 14, 0.9) } },
    // Pigmentet samlas i kanten, som när akvarell torkar.
    { id: "wood-edge", type: "line", source: "omt", "source-layer": "landcover", filter: ["==", "class", "wood"], paint: { "line-color": PALETTE.woodEdge, "line-width": w(10, 1.5, 16, 4), "line-blur": w(10, 1.5, 16, 3.5), "line-opacity": 0.55 } },
    { id: "rock", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "rock"], paint: { "fill-color": PALETTE.rock, "fill-opacity": 0.85 } },
    { id: "sand", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "sand"], paint: { "fill-color": PALETTE.sand, "fill-opacity": 0.85 } },
    { id: "ice", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "ice"], paint: { "fill-color": PALETTE.ice } },
    { id: "wetland", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", "class", "wetland"], paint: { "fill-color": PALETTE.wetland, "fill-opacity": 0.85 } },
    { id: "wetland-marsh", type: "fill", source: "omt", "source-layer": "landcover", minzoom: 12, filter: ["==", "class", "wetland"], paint: { "fill-pattern": MARSH_PATTERN, "fill-opacity": 0.7 } },
    // --- Terräng ---
    { id: "hillshade", type: "hillshade", source: "dem", paint: { "hillshade-exaggeration": lin(10, 0.4, 13, 0.2, 16, 0.08), "hillshade-shadow-color": "rgba(56, 44, 104, 0.8)", "hillshade-highlight-color": "rgba(255, 214, 178, 0.45)", "hillshade-accent-color": "#5065ac", "hillshade-illumination-direction": 315 } },
    // --- Naturreservat och nationalparker: bara en svag ton och namnet (ingen gränslinje; den förväxlades med spelets egna reservat). ---
    { id: "reserve-fill", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": PALETTE.reserve, "fill-opacity": 0.06 } },
    // --- Vatten: blå vask med mörkare kant och ljusa moln ---
    { id: "water-base", type: "fill", source: "omt", "source-layer": "water", filter: ["!=", "class", "swimming_pool"], paint: { "fill-color": PALETTE.water } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", filter: ["!=", "class", "swimming_pool"], paint: { "fill-pattern": "water" } },
    { id: "water-edge", type: "line", source: "omt", "source-layer": "water", filter: ["!=", "class", "swimming_pool"], paint: { "line-color": PALETTE.waterEdge, "line-width": w(10, 1.2, 16, 3.5), "line-blur": w(10, 1, 16, 2.5), "line-opacity": 0.7 } },
    { id: "waterway-small", type: "line", source: "omt", "source-layer": "waterway", minzoom: 13, filter: ["in", "class", "ditch", "drain"], paint: { "line-color": PALETTE.waterway, "line-opacity": 0.5, "line-width": w(13, 0.5, 18, 1.5), "line-blur": 0.5 } },
    { id: "waterway-stream", type: "line", source: "omt", "source-layer": "waterway", filter: ["in", "class", "stream", "canal"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.waterway, "line-width": w(10, 0.7, 14, 1.6, 18, 4), "line-blur": 0.6 } },
    { id: "waterway-river", type: "line", source: "omt", "source-layer": "waterway", filter: ["==", "class", "river"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.waterway, "line-width": w(8, 0.9, 14, 2.8, 18, 9), "line-blur": 0.6 } },
    // --- Byggnader: varm ton med tuschkant och en liten skugga ---
    { id: "building-shadow", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#2c2258", "fill-opacity": 0.28, "fill-translate": [1.5, 1.5] } },
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 13, paint: { "fill-color": PALETTE.building, "fill-opacity": 0.9 } },
    { id: "building-ink", type: "line", source: "omt", "source-layer": "building", minzoom: 14, paint: { "line-color": PALETTE.buildingEdge, "line-width": w(14, 0.4, 18, 1.1), "line-opacity": 0.75 } },
    // --- Vägar och stigar: tusch och blyerts (kant under, fyllnad över) ---
    { id: "minor-case", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: ["all", ["in", "class", "minor", "service"], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.minorCase, "line-width": w(12, 1.2, 18, 10.5), "line-blur": 0.6 } },
    { id: "major-case", type: "line", source: "omt", "source-layer": "transportation", filter: ["all", ["in", "class", "motorway", "trunk", ...MAJOR], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.majorCase, "line-width": w(8, 1.2, 12, 3.5, 18, 17), "line-blur": 0.6 } },
    // Stigarna får en ljus kant, så att de syns i den mörka skogen.
    { id: "path-glow", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: ["all", ["any", ["==", "class", "track"], ["all", ["==", "class", "path"], ["in", "subclass", ...TRAILS, ...WALKWAYS]]], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round" }, paint: { "line-color": PALETTE.paper, "line-width": w(12, 2, 15, 4.4, 18, 8), "line-opacity": 0.8, "line-blur": 0.8 } },
    // Alla stigar, gång- och cykelbanor och traktorvägar ser likadana ut: mörkgrå, streckade, tydliga både i skog och i tätort.
    { id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: ["all", ["any", ["==", "class", "track"], ["all", ["==", "class", "path"], ["in", "subclass", ...TRAILS, ...WALKWAYS]]], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round" }, paint: { "line-color": PALETTE.path, "line-width": w(12, 0.8, 15, 1.6, 18, 2.8), "line-dasharray": [2, 1.6], "line-opacity": 0.9 } },
    { id: "minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: ["all", ["in", "class", "minor", "service"], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.minor, "line-width": w(12, 0.6, 18, 8) } },
    // Järnväg: kraftig mörk linje med vita streck (klassisk järnvägssignatur), så att den aldrig förväxlas med en stig.
    { id: "railway", type: "line", source: "omt", "source-layer": "transportation", filter: ["all", ["==", "class", "rail"], ["!=", "brunnel", "tunnel"]], layout: { "line-join": "round" }, paint: { "line-color": "#2c2258", "line-width": w(10, 1.6, 14, 3.5, 18, 7) } },
    { id: "railway-dash", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: ["all", ["==", "class", "rail"], ["!=", "brunnel", "tunnel"]], paint: { "line-color": "#f7f1e3", "line-width": w(12, 1, 14, 1.8, 18, 4), "line-dasharray": [3, 3] } },
    { id: "major", type: "line", source: "omt", "source-layer": "transportation", filter: ["all", ["in", "class", ...MAJOR], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.major, "line-width": w(8, 0.8, 12, 2.4, 18, 14) } },
    { id: "motorway", type: "line", source: "omt", "source-layer": "transportation", filter: ["all", ["in", "class", "motorway", "trunk"], ["!=", "brunnel", "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.motorway, "line-width": w(8, 0.8, 12, 2.4, 18, 14) } },
    // --- Etiketter ---
    { id: "label-waterway", type: "symbol", source: "omt", "source-layer": "waterway", minzoom: 13, filter: ["in", "class", "river", "stream", "canal"], layout: { "symbol-placement": "line", "text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": 12, "text-letter-spacing": 0.05 }, paint: { "text-color": PALETTE.waterLabel, ...waterHalo } },
    { id: "label-water", type: "symbol", source: "omt", "source-layer": "water_name", layout: { "text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": lin(10, 11, 16, 15), "text-max-width": 8 }, paint: { "text-color": PALETTE.waterLabel, ...waterHalo } },
    { id: "label-reserve", type: "symbol", source: "omt", "source-layer": "park", minzoom: 11, filter: ["has", "name"], layout: { "text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": 12, "text-max-width": 9 }, paint: { "text-color": PALETTE.reserveLabel, ...halo } },
    { id: "label-peak", type: "symbol", source: "omt", "source-layer": "mountain_peak", minzoom: 11, filter: ["==", "class", "peak"], layout: { "text-field": ["case", ["has", "ele"], ["concat", "▲ ", NAME, "\n", ["to-string", ["get", "ele"]], " m"], ["concat", "▲ ", NAME]], "text-font": ["Noto Sans Regular"], "text-size": 11, "text-anchor": "top" }, paint: { "text-color": "#4a3568", ...halo } },
    { id: "label-place", type: "symbol", source: "omt", "source-layer": "place", filter: ["in", "class", "city", "town", "village", "hamlet", "suburb", "quarter", "neighbourhood", "isolated_dwelling", "locality"], layout: { "text-field": NAME, "text-font": [TITLE_FONT], "text-size": ["match", ["get", "class"], "city", 17, "town", 15, "village", 13, 11.5], "text-max-width": 8 }, paint: { "text-color": PALETTE.label, ...halo } },
  ],
};

/** Spårens tassavtryck (32 × 32 px, pixelRatio 2): trampdyna och fyra tår med ljus kant, pekar uppåt (framåt). */
export const PAW_IMAGE = "paw";
/** Tassavtryck i djurets metallfärg (brons, silver, guld): bildens namn är `paw-<metall>`. */
export const pawImageId = (medal: string) => `${PAW_IMAGE}-${medal}`;
export function pawImage(hex = "#5a3418"): { width: number; height: number; data: Uint8Array } {
  const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const n = 32, data = new Uint8Array(n * n * 4);
  const blobs: [number, number, number, number][] = [[16, 21, 7, 6], [8.5, 11.5, 2.8, 3.6], [13.5, 7.5, 2.8, 3.8], [18.5, 7.5, 2.8, 3.8], [23.5, 11.5, 2.8, 3.6]];
  const inside = (x: number, y: number, grow: number) => blobs.some(([cx, cy, rx, ry]) => ((x - cx) / (rx + grow)) ** 2 + ((y - cy) / (ry + grow)) ** 2 <= 1);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, px = x + 0.5, py = y + 0.5;
    if (inside(px, py, 0)) { data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255; }
    else if (inside(px, py, 1.6)) { data[i] = 0xfb; data[i + 1] = 0xf9; data[i + 2] = 0xf3; data[i + 3] = 210; }
  }
  return { width: n, height: n, data };
}

/** Myrens mönster: korta blå streck på genomskinlig botten (16 × 16 px), som på friluftskartor. */
export function marshPattern(): { width: number; height: number; data: Uint8Array } {
  const n = 16, data = new Uint8Array(n * n * 4);
  const dash = (y: number, x0: number, x1: number) => { for (let x = x0; x <= x1; x++) { const i = (y * n + x) * 4; data[i] = 0x6f; data[i + 1] = 0x9f; data[i + 2] = 0xb3; data[i + 3] = 220; } };
  dash(4, 1, 6); dash(12, 9, 14);
  return { width: n, height: n, data };
}
