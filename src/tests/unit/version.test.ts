import { describe, expect, it } from "vitest";
import { versionLabel } from "@/app/_client/build";

describe("versionsraden på startsidan", () => {
  it("version, byggtid i svensk tid och kort commit", () => {
    expect(versionLabel("0.1.0", "2026-12-24T14:05:00Z", "5bdefc6c6a73")).toBe("v0.1.0 · 24/12 15:05 · 5bdefc6");
    // Sommartid: UTC+2.
    expect(versionLabel("0.1.0", "2026-07-01T09:30:00Z", "abcdef123456")).toBe("v0.1.0 · 1/7 11:30 · abcdef1");
  });
  it("utan byggtid (lokalt): bara version och commit", () => {
    expect(versionLabel("0.1.0", null, "dev")).toBe("v0.1.0 · dev");
    expect(versionLabel("0.1.0", "inte ett datum", "dev")).toBe("v0.1.0 · dev");
  });
});
