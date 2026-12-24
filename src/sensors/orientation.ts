import { wrap180, wrap360 } from "./heading";

/**
 * Kamerans riktning ur telefonens orientering, för kameravyn (spik 1). Ren logik, testbar utan webbläsare.
 *
 * Bakre kameran pekar längs telefonens negativa z-axel. Med W3C:s Euler-vinklar (alpha kring jordens lodlinje, beta kring x, gamma kring y)
 * blir den axeln i världskoordinater
 *   v = (−sinγ·cosα − cosγ·sinβ·sinα,  −sinγ·sinα + cosγ·sinβ·cosα,  −cosγ·cosβ)
 * Kursen (yaw) räknas som i `compass.ts` (samma formel), och höjdvinkeln (pitch) är asin(v.z): 0 när telefonen hålls upprätt,
 * positiv när kameran pekar uppåt.
 */
export interface Euler { alpha: number; beta: number; gamma: number }

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function cameraAxis(e: Euler): { x: number; y: number; z: number } {
  const a = rad(e.alpha), b = rad(e.beta), g = rad(e.gamma);
  return {
    x: -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a),
    y: -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a),
    z: -Math.cos(g) * Math.cos(b),
  };
}

/** Kamerans kurs (0 = alpha-nollriktningen, medsols) och höjdvinkel i grader. Kursen är null när kameran pekar rakt upp eller ner. */
export function cameraYawPitch(e: Euler): { yawDeg: number | null; pitchDeg: number } {
  const v = cameraAxis(e);
  const pitchDeg = deg(Math.asin(Math.max(-1, Math.min(1, v.z))));
  const h = Math.hypot(v.x, v.y);
  // Samma tecken som compass.ts: alpha räknas moturs, kursen medsols.
  const yawDeg = h < 1e-3 ? null : wrap360(deg(Math.atan2(v.x, v.y)));
  return { yawDeg, pitchDeg };
}

/**
 * Gyroförankring: gyrots relativa kurs är jämn men saknar norr; kompassen har norr men darrar och släpar (iOS filtrerar kursen, och hålls
 * telefonen upprätt blir den osäker). Förskjutningen mellan gyro och kompass mäts därför en gång, när kameran öppnas och telefonen hålls
 * stilla (`calibrateMs` med gyrot under `maxRateDegS`), och låses sedan. Därefter styr bara gyrot: djuret står kvar på sin plats i
 * världen och följer inte med när kameran vrids (Per, fälttest: med en förskjutning som hela tiden drogs mot kompassen gled djuret med).
 * Innan låsningen används medelvärdet av mätningarna hittills. Saknas kompass förankras kursen med `anchor()`.
 */
export class AnchoredYaw {
  private offset: number | null = null;
  private locked = false;
  private stableSince: number | null = null;
  private sumSin = 0;
  private sumCos = 0;
  private lastGyro: number | null = null;
  private lastMs: number | null = null;
  constructor(private readonly calibrateMs = 600, private readonly maxRateDegS = 20) {}

  /** Gyrokurs (relativ eller absolut) och kompasskurs (absolut, eller null). Returnerar förankrad kurs 0–360, eller null innan första kompassvärdet. */
  push(gyroYawDeg: number, compassDeg: number | null, tMs: number): number | null {
    const dtMs = this.lastMs == null ? 0 : tMs - this.lastMs;
    const rate = this.lastGyro == null || dtMs <= 0 ? 0 : (Math.abs(wrap180(gyroYawDeg - this.lastGyro)) * 1000) / dtMs;
    this.lastGyro = gyroYawDeg; this.lastMs = tMs;
    if (!this.locked && compassDeg != null) {
      const want = wrap180(compassDeg - gyroYawDeg);
      if (rate > this.maxRateDegS) {
        // Telefonen vrids: kompassen släpar, så mätningen börjar om när den hålls stilla igen.
        this.stableSince = null; this.sumSin = 0; this.sumCos = 0;
        this.offset ??= want;
      } else {
        this.stableSince ??= tMs;
        this.sumSin += Math.sin((want * Math.PI) / 180); this.sumCos += Math.cos((want * Math.PI) / 180);
        this.offset = (Math.atan2(this.sumSin, this.sumCos) * 180) / Math.PI;
        if (tMs - this.stableSince >= this.calibrateMs) this.locked = true;
      }
    }
    return this.offset == null ? null : wrap360(gyroYawDeg + this.offset);
  }

  /** Utan kompass: förankra så att `gyroYawDeg` motsvarar `yawDeg` (t.ex. djurets bäring när vyn öppnas). */
  anchor(gyroYawDeg: number, yawDeg: number): void { this.offset = wrap180(yawDeg - gyroYawDeg); this.locked = true; }

  get anchored(): boolean { return this.offset != null; }
  /** Förskjutningen är mätt och låst: bara gyrot styr. */
  get isLocked(): boolean { return this.locked; }
  reset(): void { this.offset = null; this.locked = false; this.stableSince = null; this.sumSin = 0; this.sumCos = 0; this.lastGyro = null; this.lastMs = null; }
}

/**
 * Utjämning av kamerans höjdvinkel (fälttest 3): ett adaptivt lågpassfilter ("one-euro"). När telefonen hålls stilla filtreras darret bort
 * (gränsfrekvens `minCutoffHz`); när den lutas höjs gränsfrekvensen med vinkelhastigheten (`beta`), så att djuret inte släpar efter bilden.
 */
export class PitchFilter {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(private minCutoffHz = 0.7, private beta = 0.08, private dCutoffHz = 1) {}
  private static alpha(cutoffHz: number, dtS: number) { const tau = 1 / (2 * Math.PI * cutoffHz); return 1 / (1 + tau / dtS); }
  push(valueDeg: number, tMs: number): number {
    if (this.x == null || tMs <= this.t) { if (this.x == null) { this.x = valueDeg; this.t = tMs; } return this.x; }
    const dt = Math.min(0.5, (tMs - this.t) / 1000);
    this.t = tMs;
    const rawD = (valueDeg - this.x) / dt;
    this.dx += PitchFilter.alpha(this.dCutoffHz, dt) * (rawD - this.dx);
    const cutoff = this.minCutoffHz + this.beta * Math.abs(this.dx);
    this.x += PitchFilter.alpha(cutoff, dt) * (valueDeg - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}
