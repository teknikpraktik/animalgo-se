"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { wrap180 } from "@/sensors/heading";

/**
 * Valfri sensorstyrning i fiskevyn (fiskeuppgraderingen 2026-12-27): när den är på ligger flötet kvar på samma ställe på vattnet medan man
 * vrider telefonen. Vrider man åt höger flyttas flötet åt vänster i bilden, och lutar man telefonen uppåt flyttas det nedåt. Riktningen
 * sparas vid kastet (eller med "centrera") och små rörelser filtreras bort.
 *
 * Sensorerna frågas först när man själv slår på styrningen (iOS kräver ett tryck). Nekas de, eller saknas de, fungerar fisket som vanligt
 * med samma drift och vågor. Spelets krafter påverkas aldrig, bara var flötet ritas.
 */

/** Kamerans synfält ungefär (grader) i stående läge: sidled och höjd. */
const FOV_X = 62, FOV_Y = 80;
/** Rörelser mindre än så här (grader) räknas inte (handens skakningar). */
const DEADBAND = 0.6;
/** Filtrets tidskonstant (ms). */
const TAU_MS = 140;

interface Orientation { yaw: number; pitch: number }

type OrientationCtor = { requestPermission?: () => Promise<"granted" | "denied"> };

export function useFishSensor() {
  const [available] = useState(() => typeof window !== "undefined" && "DeviceOrientationEvent" in window);
  const [on, setOn] = useState(false);
  const raw = useRef<Orientation | null>(null);
  const ref0 = useRef<Orientation | null>(null);
  const filt = useRef({ x: 0, y: 0, t: 0 });

  useEffect(() => {
    if (!on) return;
    const h = (e: DeviceOrientationEvent) => {
      const ios = (e as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      const alpha = e.alpha, beta = e.beta, gamma = e.gamma;
      if (beta == null || (alpha == null && ios == null)) return;
      const yaw = ios ?? 360 - (alpha ?? 0);
      // Liggande skärm: telefonens lutning framåt/bakåt blir gamma i stället för beta.
      const ang = typeof screen !== "undefined" && screen.orientation ? screen.orientation.angle : 0;
      const pitch = ang === 90 ? -(gamma ?? 0) : ang === 270 || ang === -90 ? (gamma ?? 0) : beta;
      raw.current = { yaw: ang ? yaw + ang : yaw, pitch };
      if (!ref0.current) ref0.current = { ...raw.current };
    };
    window.addEventListener("deviceorientation", h);
    return () => { window.removeEventListener("deviceorientation", h); raw.current = null; ref0.current = null; filt.current = { x: 0, y: 0, t: 0 }; };
  }, [on]);

  /** Slår på eller av. På: frågar om sensorerna (iOS) i den här gesten. */
  const toggle = useCallback(async () => {
    if (on) { setOn(false); return; }
    const C = (window as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent;
    try {
      if (C?.requestPermission && (await C.requestPermission()) !== "granted") return;
    } catch { return; }
    ref0.current = null;
    setOn(true);
  }, [on]);

  /** Sparar telefonens riktning nu som utgångsläge (vid kastet och med "centrera"). */
  const anchor = useCallback(() => { ref0.current = raw.current ? { ...raw.current } : null; filt.current = { x: 0, y: 0, t: filt.current.t }; }, []);

  /** Hur långt flötet ska flyttas i bilden (px), filtrerat. Noll när styrningen är av. */
  const offset = useCallback((): { x: number; y: number } => {
    const r = raw.current, r0 = ref0.current, f = filt.current;
    const now = performance.now(), dt = f.t ? Math.min(100, now - f.t) : 16;
    f.t = now;
    if (!on || !r || !r0) { f.x = 0; f.y = 0; return { x: 0, y: 0 }; }
    const dz = (v: number) => (Math.abs(v) < DEADBAND ? 0 : v - Math.sign(v) * DEADBAND);
    const W = window.innerWidth, H = window.innerHeight;
    const tx = (-dz(wrap180(r.yaw - r0.yaw)) / FOV_X) * W, ty = (dz(r.pitch - r0.pitch) / FOV_Y) * H;
    const a = 1 - Math.exp(-dt / TAU_MS);
    f.x += (Math.max(-1.5 * W, Math.min(1.5 * W, tx)) - f.x) * a;
    f.y += (Math.max(-1.5 * H, Math.min(1.5 * H, ty)) - f.y) * a;
    return { x: f.x, y: f.y };
  }, [on]);

  return { available, on, toggle, anchor, offset };
}
