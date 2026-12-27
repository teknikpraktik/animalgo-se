import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { HOME_ART } from "@/app/_client/Home";

describe("startsidans illustration", () => {
  it("finns i båda formaten, med rätt mått, och förcachas av service workern", () => {
    for (const f of [HOME_ART.avif, HOME_ART.webp]) expect(existsSync(`public${f}`), f).toBe(true);
    // Bredd och höjd ur webp-filens VP8-huvud (14 bitar var).
    const b = readFileSync(`public${HOME_ART.webp}`);
    expect(b.toString("latin1", 12, 16)).toBe("VP8 ");
    expect([b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]).toEqual([HOME_ART.width, HOME_ART.height]);
    expect(readFileSync("public/sw.js", "utf8")).toContain(`"${HOME_ART.avif}"`);
  });
});
