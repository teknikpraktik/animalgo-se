import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LEVEL_COLOR, PALETTE } from "@/config/palette";
import { MEDAL_COLOR } from "@/config/medals";

const css = (f: string) => readFileSync(`src/app/styles/${f}`, "utf8");
const tokens = css("tokens.css");
const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1];
const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

describe("designsystemet (docs/DESIGN.md)", () => {
  it("färgerna i palette.ts och medals.ts är desamma som i tokens.css", () => {
    for (const [k, v] of Object.entries(PALETTE)) expect(token(kebab(k)), k).toBe(v);
    for (const [k, v] of Object.entries(MEDAL_COLOR)) expect(token(k), k).toBe(v);
  });
  it("texten klarar 4,5:1 på båda materialen, på knapparna och på reservatens nivåer", () => {
    const p = PALETTE, pairs: [string, string][] = [
      [p.blueberry, p.paper], ["#5b5678", p.paper], ["#5b5678", token("paper-shade")!], [p.lakeDeep, p.paper], [token("berry-ink")!, p.paper], ["#8a4a12", p.paper], ["#a8213f", p.paper], ["#a8213f", "#ebe6ee"],
      [p.moon, p.blueberry], ["#cfc8e2", p.blueberry], ["#ffa3ae", p.blueberry], [p.peach, p.blueberry], [p.lake, p.blueberry],
      [p.blueberry, p.berry], [p.blueberry, p.lake], [p.blueberry, p.peach], [p.moon, "#3b3476"],
      ...LEVEL_COLOR.map((c): [string, string] => ["#ffffff", c]),
    ];
    for (const [a, b] of pairs) expect(contrast(a, b), `${a} på ${b}`).toBeGreaterThanOrEqual(4.5);
  });
  it("alla variabler som används finns", () => {
    const all = readdirSync("src/app/styles").map(css).join("\n"), src = walk("src/app").filter((f) => f.endsWith(".tsx")).map((f) => readFileSync(f, "utf8")).join("\n");
    const defined = new Set([...all.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]).concat(["--c", "--ios-short"]));
    for (const m of (all + src).matchAll(/var\((--[a-z0-9-]+)/g)) expect(defined.has(m[1]), m[1]).toBe(true);
  });
  it("manifestets och sidhuvudets ikoner finns, med maskerbara varianter, och inget pekar på den gamla identiteten", () => {
    const m = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as { theme_color: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(m.theme_color).toBe(PALETTE.blueberry);
    for (const i of m.icons) {
      const b = readFileSync(`public${i.src}`);
      expect(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.src).toBe(i.sizes);
    }
    expect(m.icons.filter((i) => i.purpose === "maskable").map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    for (const n of [16, 32, 48, 180, 192, 512, 1024]) expect(existsSync(`public/icons/utter-1-${n}.png`), String(n)).toBe(true);
    const code = walk("src/app").map((f) => readFileSync(f, "utf8")).join("\n");
    expect(code).not.toMatch(/icon-192|icon-512|apple-touch-icon\.png|barlow|forest-path|#1f231c|className="spark/i);
  });
});
