/**
 * Kartans målade texturer, ritade i koden (inga bildfiler eller sprites att hämta), i samma stil som startsidans sagobild (Per 2026-12-30):
 * penseldrag, granskog i blågrönt med ljus från kvällssolen, och sjö i djupblått med persikofärgade solglimtar.
 * Alla är sömlösa (brus med periodiskt rutnät) och deterministiska, så att kartan ser likadan ut varje gång.
 */
export interface Texture { width: number; height: number; data: Uint8Array }

/** Heltalshash → 0..1. */
function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Sömlöst värdebrus: rutnätet har perioden `p` celler över bildens sida. */
function noise(u: number, v: number, p: number, seed: number): number {
  const x = u * p, y = v * p;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const m = (i: number) => ((i % p) + p) % p;
  const a = hash(m(x0), m(y0), seed), b = hash(m(x0 + 1), m(y0), seed), c = hash(m(x0), m(y0 + 1), seed), d = hash(m(x0 + 1), m(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Fraktalt brus 0..1 (oktaver med dubblad period). */
function fbm(u: number, v: number, p: number, seed: number, octaves = 4): number {
  let s = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) { s += amp * noise(u, v, p << o, seed + o); norm += amp; amp *= 0.5; }
  return s / norm;
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/**
 * Akvarellvask: moln av ljusare och mörkare pigment. RGB är en ton (vit eller mörk), alfa styrs av bruset. Läggs ovanpå en ytas
 * grundfärg så att den blir ojämn som målad.
 */
export function washTexture(tone: string, strength = 1, seed = 1, size = 256): Texture {
  const [r, g, b] = hex(tone);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const n = fbm(u, v, 3, seed, 5);
    // Kontrast: tydliga moln med mjuka kanter, plus en svag kornighet där pigmentet lägger sig.
    const cloud = Math.max(0, Math.min(1, (n - 0.42) * 3.2));
    const grain = hash(x, y, seed + 99) * 0.18;
    const i = (y * size + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = clamp((cloud * 0.8 + grain) * 255 * strength);
  }
  return { width: size, height: size, data };
}

/**
 * Målad yta med penseldrag (opak, så att överlappande polygoner och rutornas kanter inte syns som skarvar). Bruset är utdraget på
 * bredden (`stretch`), så att det blir drag som i startsidans himmel och sjö. `glint` ger glesa ljusa stråk i en egen färg (kvällssolen i vattnet).
 */
export function brushedTexture(base: string, dark: string, light: string, seed: number, o: { stretch?: number; amount?: number; glint?: string; glintAt?: number } = {}, size = 256): Texture {
  const c0 = hex(base), cd = hex(dark), cl = hex(light), cg = o.glint ? hex(o.glint) : null;
  const stretch = o.stretch ?? 6, amount = o.amount ?? 0.6;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // Dragen vågar sig lite, så att de inte blir ränder.
    const wv = v + (noise(u, v, 4, seed + 31) - 0.5) * 0.05;
    const stroke = noise(u, wv, 4, seed + 1) * 0.35 + strokeNoise(u, wv, 5, 5 * stretch, seed + 2) * 0.4 + strokeNoise(u, wv, 10, 10 * stretch, seed + 3) * 0.25 - 0.5;
    const t = Math.max(-1, Math.min(1, stroke * 3 + (hash(x, y, seed + 7) - 0.5) * 0.1));
    const tgt = t < 0 ? cd : cl, k = Math.abs(t) * amount;
    const g = cg ? Math.max(0, Math.min(1, (strokeNoise(u, wv, 8, 84, seed + 5) * 0.7 + noise(u, v, 3, seed + 6) * 0.3 - (o.glintAt ?? 0.74)) * 9)) * 0.6 : 0;
    const i = (y * size + x) * 4;
    for (let j = 0; j < 3; j++) { const c = c0[j] + (tgt[j] - c0[j]) * k; data[i + j] = clamp(cg ? c + (cg[j] - c) * g : c); }
    data[i + 3] = 255;
  }
  return { width: size, height: size, data };
}

/** Sömlöst brus med olika många celler på bredden och höjden (utdragna penseldrag). */
function strokeNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px, y = v * py, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const mx = (i: number) => ((i % px) + px) % px, my = (i: number) => ((i % py) + py) % py;
  const a = hash(mx(x0), my(y0), seed), b = hash(mx(x0 + 1), my(y0), seed), c = hash(mx(x0), my(y0 + 1), seed), d = hash(mx(x0 + 1), my(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * Trädkronor sedda uppifrån, på genomskinlig botten: flikiga kronor med mörk skugga, blågrön kropp och kvällsljus på ena sidan. Uppifrån, för
 * att kartan vrids med spelaren: ritade granar från sidan skulle stå upp och ner halva tiden.
 */
export function treeTexture(size = 192): Texture {
  const data = new Uint8Array(size * size * 4);
  const shade = hex("#1d4a5c"), tones = ["#2f6a68", "#3a7a6c", "#4c8a68", "#33707a"].map(hex), lit = hex("#b9c27a");
  const cells = 8, step = size / cells;
  const put = (x: number, y: number, c: number[], a: number) => {
    const i = ((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4, a0 = data[i + 3] / 255, out = a + a0 * (1 - a);
    if (out <= 0) return;
    for (let k = 0; k < 3; k++) data[i + k] = clamp((c[k] * a + data[i + k] * a0 * (1 - a)) / out);
    data[i + 3] = clamp(out * 255);
  };
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) {
    if (hash(cx, cy, 5) < 0.2) continue;
    const px = (cx + 0.15 + hash(cx, cy, 1) * 0.7) * step, py = (cy + 0.15 + hash(cx, cy, 2) * 0.7) * step;
    const rad = 6 + hash(cx, cy, 3) * 5, lobes = 7 + Math.floor(hash(cx, cy, 4) * 4), turn = hash(cx, cy, 6) * 6.283, tone = tones[Math.floor(hash(cx, cy, 8) * tones.length)];
    const edge = (dx: number, dy: number) => rad * (0.86 + 0.14 * Math.cos(Math.atan2(dy, dx) * lobes + turn));
    for (let y = Math.floor(py - rad - 3); y <= py + rad + 5; y++) for (let x = Math.floor(px - rad - 3); x <= px + rad + 5; x++) {
      const sx = x + 0.5 - px - 2, sy = y + 0.5 - py - 2.5;
      put(x, y, shade, Math.max(0, Math.min(1, edge(sx, sy) + 0.5 - Math.hypot(sx, sy))) * 0.45);
    }
    for (let y = Math.floor(py - rad - 2); y <= py + rad + 2; y++) for (let x = Math.floor(px - rad - 2); x <= px + rad + 2; x++) {
      const dx = x + 0.5 - px, dy = y + 0.5 - py, d = Math.hypot(dx, dy), a = Math.max(0, Math.min(1, edge(dx, dy) + 0.5 - d));
      if (!a) continue;
      // Ljuset kommer från nordväst; korta drag från mitten och utåt.
      const l = Math.max(0, Math.min(1, -(dx + dy) / (rad * 1.7) + 0.12)), ray = 0.5 + 0.5 * Math.cos(Math.atan2(dy, dx) * lobes + turn), k = l * (0.3 + 0.5 * ray), dk = (1 - ray) * 0.3 * Math.min(1, d / rad);
      put(x, y, tone.map((c, j) => (c + (lit[j] - c) * k) * (1 - dk) + shade[j] * dk), a * 0.92);
    }
  }
  return { width: size, height: size, data };
}

function clamp(x: number): number { return Math.max(0, Math.min(255, Math.round(x))); }

/** Alla kartans texturer per bild-id i stilen. Skapas först när kartan ber om dem (`styleimagemissing`). */
export const MAP_TEXTURES: Record<string, () => Texture> = {
  paper: () => brushedTexture("#f6e6cf", "#ecd0b6", "#fff6e6", 11, { stretch: 3, amount: 0.55 }),
  "wash-light": () => washTexture("#fff3dc", 0.6, 21),
  wood: () => brushedTexture("#6ea08a", "#4b827f", "#97b98a", 37, { stretch: 2, amount: 0.6 }),
  water: () => brushedTexture("#3f6db0", "#2c4f94", "#6d94cb", 53, { stretch: 7, amount: 0.65, glint: "#ffb59c", glintAt: 0.71 }),
  trees: () => treeTexture(),
};
