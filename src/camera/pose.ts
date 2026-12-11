import type { AnimalState } from "@/engine/engine";

/**
 * Djurets uttryck i kameran (plan fas 3, 1C). Bilden följer motorns tillstånd, utan nya spelregler:
 * - vilar → liggande bild; betar, strövar och går iväg → stående bild i den riktning djuret går;
 * - vaksamt → djuret stannar och vänder sig mot spelaren (bilden framifrån eller den handvalda vaksamma bilden ur manifestet).
 * Vändningen är bara visuell: oro, flykt, fotoavstånd och kamerans villkor är desamma som förut, och spelaren behöver aldrig stå still.
 */
export type Pose = "calm" | "alert" | "rest";

export function cameraPose(state: AnimalState): Pose {
  return state === "alert" ? "alert" : state === "rest" ? "rest" : "calm";
}

/** Kursen som bilden ritas efter: ett vaksamt djur tittar mot spelaren, annars djurets egen kurs. */
export function displayHeading(state: AnimalState, headingDeg: number, bearingFromPlayerDeg: number): number {
  return state === "alert" ? (bearingFromPlayerDeg + 180) % 360 : headingDeg;
}

/** Bilden som visas: källa och spegling. Två bilder med samma nyckel är samma bild. */
export interface Shown { src: string; aspect: number; mirror: boolean }
const same = (a: Shown, b: Shown) => a.src === b.src && a.mirror === b.mirror;

/**
 * Lugna posebyten: en ny bild visas högst en gång per `holdMs` (så att djuret inte flimrar när det växlar mellan tillstånd eller vinklar),
 * och den tonas in under `fadeMs` medan den förra tonas ut. Med reducerad rörelse byts bilden direkt.
 */
export class PoseHold {
  private cur: Shown | null = null;
  private prev: Shown | null = null;
  private changedAt = -Infinity;
  constructor(private readonly holdMs = 1500, private readonly fadeMs = 300) {}

  /** Önskad bild vid tiden `now` (ms). Returnerar bilden som visas, den förra (under övertoningen) och hur långt övertoningen har kommit (0–1). */
  update(want: Shown, now: number, instant = false): { cur: Shown; prev: Shown | null; k: number } {
    if (!this.cur) { this.cur = want; this.changedAt = now; }
    else if (!same(want, this.cur) && now - this.changedAt >= this.holdMs) {
      this.prev = instant ? null : this.cur;
      this.cur = want;
      this.changedAt = now;
    }
    const k = this.prev ? Math.min(1, (now - this.changedAt) / this.fadeMs) : 1;
    if (k >= 1) this.prev = null;
    return { cur: this.cur, prev: this.prev, k };
  }
}
