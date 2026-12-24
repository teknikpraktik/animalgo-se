import { describe, expect, it } from "vitest";
import { homeShortPx } from "@/app/_client/homeFit";

describe("startsidans underkant i iOS-appen", () => {
  it("förlängs med glappet när sidan slutar ovanför skärmens underkant (iPhone 16e: 844 mot 797)", () => {
    expect(homeShortPx(844, 390, 797, 797)).toBe(47);
  });
  it("ändras inte när sidan redan når underkanten, i liggande läge eller med orimliga mått", () => {
    expect(homeShortPx(844, 390, 844, 844)).toBe(0);
    expect(homeShortPx(844, 390, 844, 842)).toBe(0);
    expect(homeShortPx(390, 844, 390, 300)).toBe(0);
    expect(homeShortPx(844, 390, 400, 400)).toBe(0);
    expect(homeShortPx(0, 390, 797, 797)).toBe(0);
  });
});
