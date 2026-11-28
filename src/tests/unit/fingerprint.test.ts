import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { worldFingerprint } from "@/sim/fingerprint";
import { simulateWalk } from "@/sim/balance";

const REF = path.join(import.meta.dirname, "..", "fixtures", "world-fingerprint.txt");

describe("världens fingeravtryck", () => {
  it("samma rutor och fönster ger samma individer som referensfilen", () => {
    const now = worldFingerprint();
    if (process.env.UPDATE_FINGERPRINT === "1" || !existsSync(REF)) writeFileSync(REF, now);
    expect(now).toBe(readFileSync(REF, "utf8"));
  });
});

describe("balans", () => {
  it("blandad miljö: ett möte per 0,7–2,5 minuter (tätare efter fälttest 1 och 2)", () => {
    const r = simulateWalk("mixed", { minutes: 30 });
    expect(r.minPerEncounter).toBeGreaterThanOrEqual(0.7);
    expect(r.minPerEncounter).toBeLessThanOrEqual(2.5);
  });
  it("natur oftare än bebyggelse", () => {
    expect(simulateWalk("nature", { minutes: 40 }).minPerEncounter).toBeLessThan(simulateWalk("urban", { minutes: 40 }).minPerEncounter);
  });
});
