import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { BRAND } from "@/config/brand";
import { sv } from "@/i18n/sv";
import { en } from "@/i18n/en";
import { DB_NAME } from "@/storage/idb";
import { EXPORT_FORMAT } from "@/storage/transfer";
import { WORLD } from "@/engine/config";

/** Det gamla arbetsnamnet. Byggs ihop så att den här filen inte träffar sig själv. */
const OLD_ID = new RegExp("tip" + "toe", "i");
const OLD = new RegExp(`${OLD_ID.source}|wild encounters`, "i");
/** Det tidigare produktnamnet (versalt; "spår" i betydelsen djurspår är tillåtet). */
const PREV = /SPÅR|\bSpår\b(?!e)/;

describe("varumärket Animal Go", () => {
  it("heter Animal Go i båda språken", () => {
    expect(sv["app.name"]).toBe("Animal Go");
    expect(en["app.name"]).toBe("Animal Go");
    expect(BRAND.name).toBe("Animal Go");
  });
  it("inga synliga texter nämner det gamla namnet eller felstavningar", () => {
    for (const dict of [sv, en]) for (const [k, v] of Object.entries(dict)) {
      expect(OLD.test(v), `${k}: ${v}`).toBe(false);
      expect(PREV.test(v), `${k}: ${v}`).toBe(false);
    }
  });
  it("PWA-manifestet och sidans metadata", () => {
    const m = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect(m.name).toBe("Animal Go");
    expect(m.short_name).toBe("Animal Go");
    expect(OLD.test(JSON.stringify(m))).toBe(false);
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toMatch(/title: BRAND\.title/);
    expect(layout).toMatch(/appleWebApp: \{ capable: true, title: BRAND\.name/);
    expect(layout).toMatch(/openGraph:/);
    expect(BRAND.title).toBe("Animal Go – Wildlife Adventure");
  });
});

describe("persistenta identifierare (spelarnas data och den delade världen)", () => {
  it("databas, exportformat och världsnyckel", () => {
    expect(DB_NAME).toBe("animal-go");
    expect(EXPORT_FORMAT).toBe("animal-go-profile");
    expect(WORLD.key).toBe("animal-go-world-v1");
  });
  it("lagringsnycklarna för språk, ljud, felsökning och tips", () => {
    expect(readFileSync("src/app/_client/i18n.tsx", "utf8")).toContain('"animal-go.lang"');
    expect(readFileSync("src/app/_client/audio.ts", "utf8")).toContain('"animal-go.sound"');
    expect(readFileSync("src/app/_client/SessionProvider.tsx", "utf8")).toContain('"animal-go.debug"');
    expect(readFileSync("src/app/walk/Walk.tsx", "utf8")).toContain("`animal-go.hint.${key}`");
  });
});

describe("det gamla arbetsnamnet", () => {
  it("finns inte kvar i koden, de publika filerna, e2e eller paketet", () => {
    const seen: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs|js|css|json|webmanifest|yml)$/.test(e.name) && OLD_ID.test(readFileSync(p, "utf8"))) seen.push(p);
      }
    };
    for (const d of ["src", "public", "e2e", ".github"]) walk(d);
    for (const f of ["package.json", "package-lock.json"]) if (OLD_ID.test(readFileSync(f, "utf8"))) seen.push(f);
    expect(seen).toEqual([]);
  });
});

describe("filnamn vid delning och export", () => {
  it("bara ASCII (annars sparar webbläsaren filen som download)", async () => {
    const { asciiFileName } = await import("@/config/brand");
    expect(asciiFileName("export-Åsa Öberg-2026-11-22.zip")).toBe("export-Asa_Oberg-2026-11-22.zip");
    expect(asciiFileName("djurfoto-ph1.jpg")).toBe("djurfoto-ph1.jpg");
  });
});
