import { PHOTO } from "@/engine/config";
import { canPhotograph as gpsPhotoOk, type GpsQuality } from "@/gps/types";

/**
 * Den öppna kamerans regler (2026-12-24, fotoavståndet 20 m). Kameraknappen visas inom `PHOTO.rangeM`, men när kameran väl är öppen är
 * den förlåtande: den hålls öppen och avtryckaren fungerar ända tills djuret är längre bort än `rangeM + closeExtraM`, även om ett annat
 * djur kommer närmare. Ren logik, testbar i Node.
 */

/** Avståndet där en öppen kamera stängs, och som bildens skärpa räknas mot. */
export const CAMERA_CLOSE_M = PHOTO.rangeM + PHOTO.closeExtraM;

export type CameraCloseReason = "missing" | "gone" | "flee" | "leave" | "far" | "run";

/**
 * Varför den öppna kameran ska stängas, eller null om den ska vara öppen. Springer spelaren, eller flyr djuret, stängs den som förut.
 * `closeM` är artens stängningsavstånd (photoRange; 30 m som standard, 120 m för mammuten).
 */
export function cameraCloseReason(c: { state: string; distM: number } | null, tempo?: string, closeM: number = CAMERA_CLOSE_M): CameraCloseReason | null {
  if (!c) return "missing";
  if (c.state === "gone" || c.state === "flee" || c.state === "leave") return c.state;
  if (c.distM > closeM) return "far";
  if (tempo === "run") return "run";
  return null;
}

/**
 * Avtryckaren i en öppen kamera: låst bara när GPS:en verkligen är för svag (då visas "För svag GPS för foto"). Att ett annat djur är
 * närmare, eller att djuret är mellan `rangeM` och stängningsavståndet, låser den inte.
 */
export function shutterState(quality: GpsQuality): { canShoot: boolean; blocked: null | "gps" } {
  const ok = gpsPhotoOk(quality);
  return { canShoot: ok, blocked: ok ? null : "gps" };
}
