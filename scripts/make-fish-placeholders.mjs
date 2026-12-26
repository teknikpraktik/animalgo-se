// Platshållarbilder för fiskarna (fiske steg 3), en sidobild per art, tydligt märkta. Ersätts av Pers bildark
// (python3 -I scripts/import-sheet.py ark.png <art> public/animals) och placeholder: false i public/animals/manifest.json.
// Kör: node scripts/make-fish-placeholders.mjs <utkatalog>  (PNG med transparent bakgrund; konverteras till webp med Pillow).
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const out = process.argv[2] ?? "fish-png";
// Kroppens längd och höjd (i en 600 × 260-ruta), färger och särdrag.
const F = {
  perch: { len: 380, h: 120, back: "#4d6a2c", belly: "#e8dca0", fin: "#e0552b", bars: 6 },
  pike: { len: 520, h: 90, back: "#3f5a2a", belly: "#e9e4c2", fin: "#9a7a3a", spots: true, snout: 1.6 },
  roach: { len: 360, h: 115, back: "#56656e", belly: "#e8eaec", fin: "#d9542f", eye: "#c8322a" },
  bream: { len: 380, h: 190, back: "#5a4a2e", belly: "#c9a86a", fin: "#4a3c28" },
  zander: { len: 470, h: 100, back: "#5f6a66", belly: "#e6e6df", fin: "#7a807a", bars: 8, eyeBig: true },
  brown_trout: { len: 420, h: 115, back: "#5c5134", belly: "#e8d8a8", fin: "#8a7448", redSpots: true },
  salmon: { len: 500, h: 135, back: "#4f6572", belly: "#eef1f2", fin: "#5a6c78", xSpots: true },
};

function svg(f) {
  const cx = 300, cy = 130, L = f.len, H = f.h, x0 = cx - L / 2, x1 = cx + L / 2 - 70;
  const sn = f.snout ?? 1;
  const body = `M ${x0} ${cy} C ${x0 + 40 * sn} ${cy - H * 0.62}, ${x1 - 60} ${cy - H * 0.55}, ${x1} ${cy - 8} L ${x1} ${cy + 8} C ${x1 - 60} ${cy + H * 0.55}, ${x0 + 40 * sn} ${cy + H * 0.55}, ${x0} ${cy} Z`;
  let s = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${f.back}"/><stop offset=".55" stop-color="${f.back}"/><stop offset="1" stop-color="${f.belly}"/></linearGradient></defs>`;
  s += `<path d="M ${x1 - 5} ${cy} L ${x1 + 75} ${cy - H * 0.45} L ${x1 + 55} ${cy} L ${x1 + 75} ${cy + H * 0.45} Z" fill="${f.fin}"/>`; // stjärtfena
  s += `<path d="M ${cx - L * 0.12} ${cy - H * 0.42} Q ${cx} ${cy - H * 0.85} ${cx + L * 0.1} ${cy - H * 0.4} Z" fill="${f.fin}"/>`; // ryggfena
  s += `<path d="M ${cx - L * 0.05} ${cy + H * 0.38} Q ${cx + 10} ${cy + H * 0.7} ${cx + L * 0.08} ${cy + H * 0.36} Z" fill="${f.fin}"/>`;
  s += `<path d="${body}" fill="url(#g)" stroke="#00000040" stroke-width="2"/>`;
  if (f.bars) for (let i = 0; i < f.bars; i++) { const x = x0 + L * 0.25 + i * (L * 0.45 / f.bars); s += `<rect x="${x}" y="${cy - H * 0.42}" width="${L * 0.025}" height="${H * 0.5}" rx="5" fill="#1e2a14" opacity=".55"/>`; }
  if (f.spots) for (let i = 0; i < 26; i++) s += `<ellipse cx="${x0 + 80 + (i * 37) % (L - 160)}" cy="${cy - H * 0.25 + ((i * 23) % (H * 0.5))}" rx="9" ry="5" fill="#d8d5a0" opacity=".8"/>`;
  if (f.redSpots) for (let i = 0; i < 22; i++) s += `<circle cx="${x0 + 90 + (i * 41) % (L - 180)}" cy="${cy - H * 0.3 + ((i * 29) % (H * 0.5))}" r="5" fill="${i % 3 ? "#2a2018" : "#c8322a"}"/>`;
  if (f.xSpots) for (let i = 0; i < 14; i++) { const x = x0 + 100 + (i * 47) % (L - 220), y = cy - H * 0.32 + ((i * 17) % (H * 0.3)); s += `<path d="M ${x - 5} ${y - 5} L ${x + 5} ${y + 5} M ${x + 5} ${y - 5} L ${x - 5} ${y + 5}" stroke="#1e2a30" stroke-width="3"/>`; }
  const ex = x0 + L * 0.1 * sn, ey = cy - H * 0.12, er = f.eyeBig ? 13 : 9;
  s += `<circle cx="${ex}" cy="${ey}" r="${er}" fill="${f.eye ?? "#e8d27a"}"/><circle cx="${ex - 1}" cy="${ey}" r="${er * 0.55}" fill="#111"/>`;
  s += `<path d="M ${x0 + 4} ${cy + 6} Q ${x0 + 25 * sn} ${cy + 12} ${x0 + 40 * sn} ${cy + 4}" stroke="#00000070" stroke-width="3" fill="none"/>`;
  s += `<text x="${cx - 40}" y="${cy + H * 0.25}" font-family="sans-serif" font-size="14" fill="#ffffff" opacity=".75">PLATSHÅLLARE</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="260" viewBox="0 0 600 260">${s}</svg>`;
}

mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "/opt/pw-browsers/chromium" });
const p = await b.newPage({ viewport: { width: 600, height: 260 } });
for (const [id, f] of Object.entries(F)) {
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg(f)}</body></html>`);
  await p.screenshot({ path: `${out}/${id}.png`, omitBackground: true, clip: { x: 0, y: 0, width: 600, height: 260 } });
}
await b.close();
