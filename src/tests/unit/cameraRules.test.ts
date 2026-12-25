import { describe, expect, it } from "vitest";
import { BEHAVIOR, PHOTO } from "@/engine/config";
import { CAMERA_CLOSE_M, cameraCloseReason, shutterState } from "@/play/cameraRules";
import { distanceQuality } from "@/camera/projection";

// Fotoavståndet 30 m igen (2026-12-25; 20 m under 2026-12-24): kameraknappen vid 30 m, den öppna kameran är förlåtande till 35 m.
describe("den öppna kameran", () => {
  it("fotoavståndet är 30 m och kameran stängs först efter 35 m", () => {
    expect(PHOTO.rangeM).toBe(30);
    expect(CAMERA_CLOSE_M).toBe(35);
    // Djuren börjar gå undan först innanför fotoavståndet, så att de går att fotografera innan dess.
    expect(BEHAVIOR.comfortMaxM).toBeLessThan(PHOTO.rangeM);
  });
  it("en öppen kamera kan ta foto på 33 m och stängs efter 35 m", () => {
    expect(cameraCloseReason({ state: "calm", distM: 33 }, "walk")).toBeNull();
    expect(shutterState("ok")).toEqual({ canShoot: true, blocked: null });
    expect(cameraCloseReason({ state: "alert", distM: 34.9 }, "walk")).toBeNull();
    expect(cameraCloseReason({ state: "calm", distM: 35.5 }, "walk")).toBe("far");
  });
  it("springer spelaren, eller flyr djuret, stängs kameran som förut", () => {
    expect(cameraCloseReason({ state: "calm", distM: 10 }, "run")).toBe("run");
    expect(cameraCloseReason({ state: "flee", distM: 10 }, "walk")).toBe("flee");
    expect(cameraCloseReason({ state: "leave", distM: 10 }, "walk")).toBe("leave");
    expect(cameraCloseReason({ state: "gone", distM: 10 }, "walk")).toBe("gone");
    expect(cameraCloseReason(null, "walk")).toBe("missing");
  });
  it("ett närmare djur låser inte avtryckaren: den beror bara på GPS:en", () => {
    // Avtryckaren tar inget fotomål alls; att ett annat djur blir kameraknappens mål påverkar den inte.
    expect(shutterState.length).toBe(1);
    expect(shutterState("fair").canShoot).toBe(true);
  });
  it("svag GPS låser avtryckaren och visar texten om för svag GPS", () => {
    for (const q of ["weak", "poor", "unavailable"] as const) expect(shutterState(q)).toEqual({ canShoot: false, blocked: "gps" });
  });
  it("bildens skärpa räknas mot stängningsavståndet: suddigare vid 30 m men inte helt, suddigast vid 35 m", () => {
    expect(distanceQuality(PHOTO.rangeM, CAMERA_CLOSE_M)).toBeGreaterThan(0.2);
    expect(distanceQuality(20, CAMERA_CLOSE_M)).toBeGreaterThan(0.6);
    expect(distanceQuality(CAMERA_CLOSE_M, CAMERA_CLOSE_M)).toBe(0);
    expect(distanceQuality(12, CAMERA_CLOSE_M)).toBe(1);
  });
});
