import { describe, expect, it } from "vitest";
import { iosShortPx } from "@/app/_client/iosFit";

describe("underkanten i iOS-appen", () => {
  it("glappet är skärmens höjd minus fönstrets (iPhone 16e: 844 mot 797, uppmätt på telefonen)", () => {
    expect(iosShortPx(844, 390, 797)).toBe(47);
  });
  it("inget glapp när fönstret når underkanten, i liggande läge eller med orimliga mått", () => {
    expect(iosShortPx(844, 390, 844)).toBe(0);
    expect(iosShortPx(844, 390, 842)).toBe(0);
    expect(iosShortPx(390, 844, 300)).toBe(0);
    expect(iosShortPx(844, 390, 400)).toBe(0);
    expect(iosShortPx(0, 390, 797)).toBe(0);
  });
});
