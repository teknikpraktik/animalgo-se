import type { LatLon } from "./geometry";
import { tileRange, type TileFetcher } from "./blockers";

/**
 * Höjd och lokal upphöjning ur samma öppna höjddata som kartans terrängskuggning (Terrain Tiles på AWS, terrarium-kodade PNG, för Sverige
 * EU-DEM). Renen (Per 2026-12-25): "det räcker om du går upp i höglänt terräng, alltså terräng som är högre än omgivningen", till exempel
 * Bryngfjordsbacken i Karlstad (34 m fallhöjd, toppen 96 m ö.h.). Fast zoom, så att alla telefoner räknar på samma pixlar: samma djur.
 */
export const DEM_ZOOM = 12;
export const DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
/** Omgivningen: medelhöjden på en ring med den här radien runt punkten. */
export const PROMINENCE_RING_M = 400;
const RING_POINTS = 16;
/**
 * Så mycket högre än omgivningen (m) som räknas som höglänt. Uppmätt 2026-12-25: Bryngfjordsbackens topp ligger 30 m över ringen, och
 * med 20 m räknas ungefär de översta 10 ha av backen men bara 0,2 % av Karlstads tätort. Man måste gå upp, men en liten backe räcker.
 */
export const UPLAND_PROMINENCE_M = 20;

export interface Terrain {
  /** Höjd över havet (m), bilinjärt mellan pixlarna, eller null utanför de lästa rutorna. */
  elevationM(p: LatLon): number | null;
  /** Hur mycket högre punkten är än medelhöjden på ringen runt den (m), eller null om någon del saknas. */
  prominenceM(p: LatLon): number | null;
}

interface DemTile { w: number; h: number; e: Float32Array }

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  // PNG:s IDAT är zlib-data, vilket DecompressionStream kallar "deflate". Finns i webbläsare och i Node 18+.
  const ds = new DecompressionStream("deflate");
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** Avkodar en terrarium-PNG (8 bitar RGB eller RGBA, utan interlace) till höjder i meter: R·256 + G + B/256 − 32768. */
export async function decodeTerrarium(png: Uint8Array): Promise<DemTile> {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let p = 8, w = 0, h = 0, ct = 0, depth = 0, interlace = 0;
  const idat: Uint8Array[] = [];
  while (p + 8 <= png.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(png[p + 4], png[p + 5], png[p + 6], png[p + 7]);
    const d = png.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = d[8]; ct = d[9]; interlace = d[12]; }
    else if (type === "IDAT") idat.push(d);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 0;
  if (!w || !h || !bpp || depth !== 8 || interlace) throw new Error(`terrarium: PNG stöds inte (typ ${ct}, ${depth} bitar)`);
  const joined = new Uint8Array(idat.reduce((a, d) => a + d.length, 0));
  let o = 0;
  for (const d of idat) { joined.set(d, o); o += d.length; }
  const raw = await inflate(joined);
  const stride = w * bpp, px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[row + x - bpp] : 0, b = y ? px[up + x] : 0, c = x >= bpp && y ? px[up + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[row + x] = v & 255;
    }
  }
  const e = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) e[i] = px[i * bpp] * 256 + px[i * bpp + 1] + px[i * bpp + 2] / 256 - 32768;
  return { w, h, e };
}

export function makeTerrain(tiles: Map<string, DemTile>, z = DEM_ZOOM): Terrain {
  const n = 2 ** z;
  const elevationM = (p: LatLon): number | null => {
    const r = (p.lat * Math.PI) / 180;
    const X = ((p.lon + 180) / 360) * n, Y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
    const tx = Math.floor(X), ty = Math.floor(Y);
    const t = tiles.get(`${tx},${ty}`);
    if (!t) return null;
    // Pixelcentrum vid +0,5; den yttersta halva pixeln klämms mot rutans kant. Ringens punkter slås upp i den ruta de ligger i.
    const fx = Math.min(t.w - 1, Math.max(0, (X - tx) * t.w - 0.5)), fy = Math.min(t.h - 1, Math.max(0, (Y - ty) * t.h - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(t.w - 1, x0 + 1), y1 = Math.min(t.h - 1, y0 + 1), dx = fx - x0, dy = fy - y0;
    const g = (x: number, y: number) => t.e[y * t.w + x];
    return (g(x0, y0) * (1 - dx) + g(x1, y0) * dx) * (1 - dy) + (g(x0, y1) * (1 - dx) + g(x1, y1) * dx) * dy;
  };
  const prominenceM = (p: LatLon): number | null => {
    const e0 = elevationM(p);
    if (e0 === null) return null;
    const dLat = PROMINENCE_RING_M / 111_320, dLon = PROMINENCE_RING_M / (111_320 * Math.cos((p.lat * Math.PI) / 180));
    let s = 0;
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * 2 * Math.PI;
      const e = elevationM({ lat: p.lat + dLat * Math.cos(a), lon: p.lon + dLon * Math.sin(a) });
      if (e === null) return null;
      s += e;
    }
    return e0 - s / RING_POINTS;
  };
  return { elevationM, prominenceM };
}

/** Höjddata runt en punkt (radien plus ringen). Null om någon ruta inte kunde hämtas eller avkodas: då räknas bara fjällregionen. */
export async function loadTerrain(center: LatLon, radiusM: number, fetchTile: TileFetcher): Promise<Terrain | null> {
  const r = tileRange(center, radiusM + PROMINENCE_RING_M, DEM_ZOOM);
  const tiles = new Map<string, DemTile>();
  try {
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) {
      const buf = await fetchTile(DEM_ZOOM, x, y);
      if (!buf) return null;
      tiles.set(`${x},${y}`, await decodeTerrarium(buf));
    }
  } catch { return null; }
  return makeTerrain(tiles);
}

/** Hur länge en höjdruta får ta (ms). Miljön väntar på höjddatan, så en hängande hämtning får aldrig stoppa djuren. */
export const DEM_TIMEOUT_MS = 8000;

/** Hämtare för Terrain Tiles (PNG-bytes). Kastar vid fel eller tidsgräns (då cachas inget och bara fjällregionen räknas). */
export function demFetcher(fetchFn: typeof fetch = fetch, timeoutMs = DEM_TIMEOUT_MS): TileFetcher {
  return async (z, x, y) => {
    const res = await fetchFn(DEM_URL.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)), { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`dem ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
}
