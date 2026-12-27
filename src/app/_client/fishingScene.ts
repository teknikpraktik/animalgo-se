"use client";

import { drawSwimming } from "./netScene";
import { FISH_GAME, activeNibble, castTarget, type FishState } from "@/play/fishingGame";

/**
 * Fiskets ritlager (fiskeuppgraderingen 2026-12-27, CLAUDE-FISKE.md): spö, lina, flöte, ringar, svall, stänk och fiskens skugga i Canvas 2D
 * ovanpå kamerabilden. Ritningen läser spelets tillstånd men ändrar det aldrig: kamerans och telefonens rörelse påverkar inte spelets krafter.
 *
 * Rörelserna är tidsbaserade: fjädrarna (spöets böj) räknas i fasta steg om 1/120 s, och utjämningar använder exp(−dt/τ), så att 30 och 60
 * bilder per sekund ser likadana ut. Ingen slump per bildruta: vågorna är summor av sinus med olika perioder, och stänkens droppar får sina
 * riktningar ur en fast tabell.
 */

/** Flötets bild (public/fishing/float.svg, 96×320): vattenlinjen ligger vid y ≈ 223 och flötet vrids runt (48, 223). */
const FLOAT = { w: 96, h: 320, waterY: 223, cx: 48, aboveH: 219 } as const;
const SEGMENTS = 16;
/** Ringarna på spöet (segmentindex), sista är toppringen. */
const GUIDES = [4, 7, 9, 11, 13, 16] as const;
/** Spöets fjäder: egenfrekvens och dämpning. Toppen hinner reagera strax efter ett ryck (cirka 0,1 s). */
const ROD_HZ = 2.4, ROD_ZETA = 0.42, ROD_MAX_BEND = 0.9;
const STEP_MS = 1000 / 120;
/** Spöets tjocklek vid fästet och toppen (px). */
const ROD_W0 = 15, ROD_W1 = 2.6;

/** Hur fiskevyn ritar en bildruta: tillståndet och det som bara rör bilden. */
export interface SceneInput {
  s: FishState;
  /** Långtryck vid kastet: 0–1 medan man håller, annars null; och var fingret är (andel av skärmen). */
  charge: number | null;
  chargeAt: { x: number; y: number } | null;
  /** Telefonens rörelse sedan kastet (sensorstyrning, px), eller noll. */
  offset: { x: number; y: number };
  /** Vevens varv per sekund (för slaklinan: vevar man inte när fisken simmar mot en blir linan slak). */
  crankTps: number;
}

interface Ring { x: number; y: number; t: number; dur: number; r0: number; r1: number; k: number }
interface Drop { x: number; y: number; vx: number; vy: number; t: number; dur: number; r: number }

/** Hur nära (m lina) fisken syns under ytan. */
export const FISH_SEEN_M = 7;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (dtMs: number, tauMs: number) => 1 - Math.exp(-dtMs / tauMs);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Stänkens riktningar: fast tabell (ingen slump per bildruta). */
const SPRAY = Array.from({ length: 16 }, (_, i) => ({ a: -Math.PI / 2 + Math.sin(i * 2.399) * 1.05, v: 0.55 + 0.45 * ((i * 0.618) % 1), r: 0.8 + ((i * 0.37) % 1) * 1.3 }));

export class FishingScene {
  private g: CanvasRenderingContext2D | null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private float: HTMLImageElement;
  /** Spöets böj (rad, positiv mot linan) och dess hastighet; restid för de fasta stegen. */
  private bend = 0;
  private bendV = 0;
  private acc = 0;
  /** Linans slak (0 spänd … 1 slak), flötets sjunkdjup (px) och flötets utjämnade läge och hastighet. */
  private slack = 0.6;
  private sink = 0;
  private pos: { x: number; y: number } | null = null;
  private vel = { x: 0, y: 0 };
  private rings: Ring[] = [];
  private drops: Drop[] = [];
  private clock = 0;
  /** När linan gick av: linans fria ände och när. Flötet driver kvar och bleknar. */
  private snapAt: { x: number; y: number; t: number } | null = null;
  private lastNibble = -1;
  private lastMode = "";
  private lastSpray = 0;
  /** Fisken på kroken (för att synas under ytan sent i kampen): bilden mörkad som i vatten, och storleken inom arten (0–1). */
  private fishSrc: HTMLImageElement | null = null;
  private fishDark: HTMLCanvasElement | null = null;
  private fishK = 0.5;
  private nextTailRing = 0;
  setFish(src: string | null, sizeK = 0.5): void {
    this.fishDark = null; this.fishK = sizeK;
    if (!src) { this.fishSrc = null; return; }
    const im = new Image();
    im.src = src;
    this.fishSrc = im;
  }
  /** Fisken som den syns genom vattnet: färgerna dämpade mot vattnets grönsvarta ton (en gång per fisk). */
  private fishSil(): HTMLCanvasElement | null {
    if (this.fishDark) return this.fishDark;
    const im = this.fishSrc;
    if (!im || !im.complete || !im.naturalWidth) return null;
    const c = document.createElement("canvas"), w = 360, h = Math.round((w * im.naturalHeight) / im.naturalWidth);
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    if (!g) return null;
    g.drawImage(im, 0, 0, w, h);
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(18,34,32,0.72)"; g.fillRect(0, 0, w, h);
    this.fishDark = c;
    return c;
  }
  /** Senaste flötets kontaktpunkt med vattnet (testerna läser den via vyn). */
  contact: { x: number; y: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, float: HTMLImageElement) {
    this.g = canvas.getContext("2d");
    this.float = float;
  }

  /** Canvasen följer vyns storlek; pixeltätheten begränsas till 2 (batteri). */
  resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr); this.canvas.height = Math.round(this.H * this.dpr);
  }

  /** Händelser från spelet som startar en effekt (ringar, stänk, fjädring). */
  event(kind: "cast" | "landing" | "nibble" | "bite" | "surface" | "snap" | "missed" | "reset", s: FishState): void {
    const p = this.pos ?? this.floatTarget(s);
    const k = this.scale(p.y);
    if (kind === "cast") { this.bendV += 9; this.snapAt = null; }
    if (kind === "landing") { for (let i = 0; i < 3; i++) this.ring(p.x, p.y, -i * 140, 900, k); this.splash(p.x, p.y, 10, k * 0.8); this.sink = this.visible(p.y) * 0.75; }
    if (kind === "nibble") this.ring(p.x, p.y, 0, 600, k * 0.6);
    if (kind === "bite") { this.ring(p.x, p.y, 0, 700, k); this.ring(p.x, p.y, -120, 700, k); this.bendV += 3.5; }
    if (kind === "surface") { this.ring(p.x, p.y, 0, 900, k * 1.3); this.ring(p.x, p.y, -160, 900, k * 1.3); this.splash(p.x, p.y, 16, k * 1.5); }
    if (kind === "snap") { this.snapAt = { x: p.x, y: p.y, t: this.clock }; this.bendV -= 3; }
    if (kind === "missed") { this.ring(p.x, p.y, 0, 800, k); }
    if (kind === "reset") { this.pos = null; this.snapAt = null; this.rings = []; this.drops = []; this.sink = 0; this.vel = { x: 0, y: 0 }; }
  }
  private ring(x: number, y: number, delayMs: number, dur: number, k: number) {
    if (this.rings.length >= 10) this.rings.shift();
    this.rings.push({ x, y, t: this.clock - delayMs, dur, r0: 6 * k + 4, r1: 46 * k + 18, k });
  }
  private splash(x: number, y: number, n: number, k: number) {
    for (let i = 0; i < n && this.drops.length < 40; i++) {
      const d = SPRAY[(i + this.drops.length) % SPRAY.length], v = (120 + 160 * d.v) * Math.max(0.5, k);
      this.drops.push({ x, y, vx: Math.cos(d.a) * v * 0.7, vy: Math.sin(d.a) * v, t: this.clock, dur: 520 + 200 * d.v, r: d.r * Math.max(0.7, k) });
    }
  }

  /** Synlig höjd ovanför vattnet (px): 30–42 px långt ut, mer nära land, för att flötet ska synas i solljus. */
  private visible(y: number): number {
    const yN = y / this.H;
    return lerp(30, 42, clamp01((yN - 0.14) / 0.5)) + Math.max(0, yN - 0.64) / 0.28 * 30;
  }
  private scale(y: number): number { return this.visible(y) / FLOAT.aboveH; }

  /** Spöets fäste och vilotopp (av skärmen), anpassade till kastets mål i sidled. */
  private rodBase(s: FishState) {
    const aimX = s.phase === "aim" ? 0.5 : s.at.x;
    return { bx: 0.06 * this.W, by: 1.03 * this.H, tx: (0.32 + (aimX - 0.5) * 0.1) * this.W, ty: 0.38 * this.H };
  }

  /** Var flötet (eller fisken under det) är: kastets mål, närmare land ju mindre lina som är ute, och fiskens drag åt sidan. */
  private floatTarget(s: FishState): { x: number; y: number } {
    const frac = s.castM > 0 ? clamp01(s.lineM / s.castM) : 1;
    const y = lerp(0.92, s.at.y, frac) * this.H;
    const side = s.phase === "fight" || s.phase === "missed" ? s.sideX * 0.14 * (0.3 + 0.7 * frac) : 0;
    const x = Math.max(0.06, Math.min(0.94, lerp(0.5, s.at.x, frac) + side)) * this.W;
    return { x, y };
  }

  /** Belastningen på spöet 0–1,2 (spänningen under drillningen). */
  private load(s: FishState, charge: number | null): number {
    switch (s.phase) {
      case "aim": return charge != null ? -0.5 * charge : 0;
      case "flight": return 0.08;
      case "float": return 0.06 + (s.twitch ? 0.1 : 0);
      case "bite": return 0.5;
      case "fight": return Math.min(1.2, s.tension);
      default: return 0;
    }
  }

  frame(dtMs: number, inp: SceneInput): void {
    const g = this.g;
    if (!g || this.W < 2) return;
    const dt = Math.min(100, Math.max(0, dtMs));
    this.clock += dt;
    const { s } = inp, t = this.clock;
    const { bx, by, tx, ty } = this.rodBase(s);
    const theta0 = Math.atan2(ty - by, tx - bx), L = Math.hypot(tx - bx, ty - by), seg = L / SEGMENTS;

    // Flötets läge: kastbågen under flykten, annars målet med vågornas drift; utjämnat så att fiskens drag blir mjukt.
    const showFloat = s.phase === "float" || s.phase === "bite" || s.phase === "fight" || s.phase === "missed" || (s.phase === "snapped" && !!this.snapAt);
    const tgt = this.floatTarget(s);
    if (s.phase === "float" || s.phase === "bite") tgt.x += 5 * Math.sin((2 * Math.PI * t) / 11000) + 2 * Math.sin((2 * Math.PI * t) / 6300 + 1);
    tgt.x += inp.offset.x; tgt.y += inp.offset.y;
    if (!this.pos || s.phase === "flight" || s.phase === "aim") { this.pos = { ...tgt }; this.vel = { x: 0, y: 0 }; }
    else {
      const a = ease(dt, s.phase === "fight" ? 140 : 220), nx = lerp(this.pos.x, tgt.x, a), ny = lerp(this.pos.y, tgt.y, a);
      if (dt > 0) { const b = ease(dt, 160); this.vel.x = lerp(this.vel.x, ((nx - this.pos.x) * 1000) / dt, b); this.vel.y = lerp(this.vel.y, ((ny - this.pos.y) * 1000) / dt, b); }
      this.pos = { x: nx, y: ny };
    }
    const p = this.pos, vis = this.visible(p.y), k = this.scale(p.y);

    // Smånappen: ett nytt nafs ger en liten ring och ljud (vyn spelar ljudet).
    const nib = activeNibble(s);

    // Flötets sjunkdjup och lutning.
    let sinkT = 0, tilt = 0, dx = 0;
    const waveY = 0.9 * Math.sin((2 * Math.PI * t) / 2300) + 0.6 * Math.sin((2 * Math.PI * t) / 3700 + 1.3);
    const waveTilt = 2.2 * Math.sin((2 * Math.PI * t) / 2900) + 1.2 * Math.sin((2 * Math.PI * t) / 4700 + 0.7);
    if (s.phase === "float") {
      sinkT = waveY; tilt = waveTilt;
      if (nib) {
        const u = nib.t;
        if (nib.kind === "shiver") { tilt += 7 * Math.sin(u * Math.PI * 4) * (1 - u); sinkT += 1.5 * Math.sin(u * Math.PI * 4); }
        else if (nib.kind === "dip") sinkT += vis * 0.28 * Math.sin(u * Math.PI);
        else { dx = 7 * Math.sin(u * Math.PI); tilt += 9 * Math.sin(u * Math.PI); }
      }
      // Landningen: flötet stiger med dämpad översväng.
      if (s.inPhaseMs < 900) sinkT += vis * 0.7 * Math.exp(-s.inPhaseMs / 220) * Math.cos((2 * Math.PI * s.inPhaseMs) / 480);
    } else if (s.phase === "bite") {
      const u = clamp01(s.inPhaseMs / 220);
      sinkT = vis * 1.3 * (1 - (1 - u) ** 3); tilt = 12 * Math.sin(s.inPhaseMs / 40) * (1 - u);
    } else if (s.phase === "fight") {
      // Flötet dras ner av spänningen: toppen syns vid lugnt drag, försvinner nästan när fisken drar hårt. Lutar mot linan.
      sinkT = vis * (0.25 + 0.62 * clamp01(s.tension)); tilt = 14 * Math.max(-1, Math.min(1, this.vel.x / 120)) - 10 * Math.sign(p.x - tx) * clamp01(s.tension);
    } else if (s.phase === "missed") {
      sinkT = vis * 1.2 * Math.exp(-s.inPhaseMs / 260) * Math.cos((2 * Math.PI * s.inPhaseMs) / 640) + waveY; tilt = waveTilt;
    } else if (s.phase === "snapped") {
      sinkT = waveY + vis * 0.1; tilt = waveTilt * 1.6;
    }
    if (s.phase === "fight" || s.phase === "bite") this.sink = lerp(this.sink, sinkT, ease(dt, 90));
    else if (s.phase === "float" && s.inPhaseMs < 900) this.sink = sinkT;
    else this.sink = lerp(this.sink, sinkT, ease(dt, 60));
    if (nib && this.lastNibble < 0) this.event("nibble", s);
    this.lastNibble = nib ? 1 : -1;
    // Rusningen börjar (fisken accelererar): ett stänk och ringar, och några droppar till under rusningens första sekunder.
    const mode = s.phase === "fight" ? s.mode : "";
    if (mode === "rush" && this.lastMode !== "rush") { this.splash(p.x, p.y, 10, k * 1.2); this.ring(p.x, p.y, 0, 700, k); this.lastSpray = t; }
    else if (mode === "rush" && t - this.lastSpray > 140) { this.splash(p.x, p.y, 2, k); this.lastSpray = t; }
    this.lastMode = mode;

    // Linans slak: slak när flötet ligger, spänd när fisken drar; slak igen om fisken simmar mot en och man inte vevar.
    let slackT = 0.6;
    if (s.phase === "fight") slackT = Math.max(0.04, 0.45 - 0.6 * s.tension) + (s.mode === "toward" && inp.crankTps < 0.3 ? 0.35 : 0);
    else if (s.phase === "bite") slackT = 0.15;
    else if (s.phase === "flight") slackT = 0.9;
    this.slack = lerp(this.slack, slackT, ease(dt, 160));

    // Spöets fjäder, i fasta steg (lika vid 30 och 60 bilder per sekund).
    const fc = { x: p.x + dx, y: p.y };
    const phi = Math.atan2(fc.y - ty, fc.x - tx), dTheta = wrapPi(phi - theta0);
    const ld = this.load(s, inp.charge);
    const bendT = ld < 0 ? ld : ld * Math.min(ROD_MAX_BEND, Math.abs(dTheta) * 0.8) * Math.sign(dTheta || 1);
    const w = 2 * Math.PI * ROD_HZ;
    this.acc += dt;
    while (this.acc >= STEP_MS) {
      const h = STEP_MS / 1000;
      this.bendV += (w * w * (bendT - this.bend) - 2 * ROD_ZETA * w * this.bendV) * h;
      this.bend += this.bendV * h;
      this.acc -= STEP_MS;
    }

    // Spöets segment: styv nederdel, mjuk topp (böjen fördelas med vikter som växer mot toppen).
    const pts: { x: number; y: number; a: number }[] = [{ x: bx, y: by, a: theta0 }];
    let wsum = 0;
    const wts = Array.from({ length: SEGMENTS }, (_, i) => { const v = ((i + 1) / SEGMENTS) ** 1.7; wsum += v; return v; });
    let ang = theta0;
    for (let i = 0; i < SEGMENTS; i++) {
      ang += (this.bend * wts[i]) / wsum;
      const q = pts[i];
      pts.push({ x: q.x + Math.cos(ang) * seg, y: q.y + Math.sin(ang) * seg, a: ang });
    }
    const tip = pts[SEGMENTS];

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);

    // Ringar och stänk (bakom flötet).
    this.rings = this.rings.filter((r) => t - r.t < r.dur);
    g.lineWidth = 1.2;
    for (const r of this.rings) {
      const u = (t - r.t) / r.dur;
      if (u < 0) continue;
      const rad = lerp(r.r0, r.r1, 1 - (1 - u) ** 2);
      g.strokeStyle = `rgba(255,255,255,${(0.55 * (1 - u) ** 1.5).toFixed(3)})`;
      g.beginPath(); g.ellipse(r.x, r.y, rad, rad * 0.3, 0, 0, Math.PI * 2); g.stroke();
    }

    // Fisken under ytan (AR-fångsten 2026-12-27): de sista metrarna syns den mörk genom vattnet, med huvudet vid linan, kroppen bakåt
    // och stjärtslag (fortare under en rusning). Utan bild (inte inläst): skuggan som förut.
    const fishImg = this.fishSil();
    if (s.phase === "fight" && s.lineM < FISH_SEEN_M && fishImg) {
      const near = 1 - s.lineM / FISH_SEEN_M, a = Math.min(0.75, 0.15 + 0.7 * near);
      const fw = (70 * k * 2.4 + 20) * 1.55 * (0.75 + 0.5 * this.fishK), fh = (fw * fishImg.height) / fishImg.width;
      // Simriktningen i sidled: fiskens drag (sidled och svallet); huvudet framåt, mot linan.
      const vx = Math.abs(this.vel.x) > 12 ? this.vel.x : s.dir * 40 || -1, right = vx > 0;
      const tilt = Math.max(-0.35, Math.min(0.35, (this.vel.y / (Math.abs(vx) + 60)) * 0.6));
      const beat = t / 1000 * (s.mode === "rush" ? 11 : 4.5) * (2 - this.fishK * 0.6);
      g.save();
      g.globalAlpha = a;
      g.translate(p.x + (right ? -1 : 1) * fw * 0.42, p.y + vis * 0.6 + fh * 0.25);
      g.rotate(right ? -tilt : tilt);
      if (right) g.scale(-1, 1);
      g.scale(1, 0.78);
      drawSwimming(g, fishImg, fw, fh, beat, s.mode === "rush" ? 0.12 : 0.07);
      g.restore();
      // Stjärten bryter ibland ytan som små ringar.
      if (near > 0.45 && t > this.nextTailRing) { this.nextTailRing = t + (s.mode === "rush" ? 450 : 1100); this.ring(p.x + (right ? -1 : 1) * fw * 0.85, p.y + vis * 0.4, 0, 700, k * 0.7); }
    } else if (s.phase === "fight" && s.lineM < 6) {
      const a = 0.32 * (1 - s.lineM / 6), sw = 70 * k * 2.4 + 20, ang2 = Math.atan2(this.vel.y * 0.4, this.vel.x || 1);
      g.save(); g.translate(p.x - Math.cos(ang2) * sw * 0.3, p.y + vis * 0.5); g.rotate(Math.abs(this.vel.x) > 10 ? ang2 * 0.3 : 0); g.scale(1, 0.32);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, sw);
      gr.addColorStop(0, `rgba(10,18,20,${a.toFixed(3)})`); gr.addColorStop(1, "rgba(10,18,20,0)");
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, sw, 0, Math.PI * 2); g.fill(); g.restore();
    }

    // Svallet: ett V med spetsen vid flötet, åt det håll fisken simmar.
    // Under en rusning drar fisken bort från spöet åt sitt håll även om flötet knappt rör sig på skärmen.
    const rushV = s.phase === "fight" && s.mode === "rush" ? { x: s.dir * 60 + Math.sign(p.x - tx || 1) * 40, y: -30 } : null;
    const vv = rushV && Math.hypot(this.vel.x, this.vel.y) < 60 ? rushV : this.vel;
    const sp = Math.hypot(vv.x, vv.y);
    if (s.phase === "fight" && sp > 14) {
      const dir = Math.atan2(vv.y, vv.x), len = Math.max(10, Math.min(70, sp * 0.35)) * (0.6 + k * 2.6), al = Math.min(1, sp / 120) * 0.6;
      g.lineCap = "round";
      for (const side of [-1, 1]) {
        const a2 = dir + Math.PI + side * 0.42, ex = p.x + Math.cos(a2) * len, ey = p.y + Math.sin(a2) * len * 0.45;
        const gr = g.createLinearGradient(p.x, p.y, ex, ey);
        gr.addColorStop(0, `rgba(255,255,255,${al.toFixed(3)})`); gr.addColorStop(1, "rgba(255,255,255,0)");
        g.strokeStyle = gr; g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(p.x, p.y); g.quadraticCurveTo(lerp(p.x, ex, 0.5) + side * 3, lerp(p.y, ey, 0.5), ex, ey); g.stroke();
      }
    }

    // Flötet: klipps vid vattenytan efter lutningen, så att den nedre delen försvinner; under ytan bara en kort bruten spegling.
    let contact: { x: number; y: number } | null = null;
    if (s.phase === "flight") {
      const end = this.floatTarget(s), u = clamp01(s.inPhaseMs / FISH_GAME.flightMs);
      const arc = (0.18 + 0.12 * (1 - s.at.y)) * this.H;
      const fx = lerp(tip.x, end.x, u), fy = lerp(tip.y, end.y, u) - arc * 4 * u * (1 - u);
      const kk = lerp(this.scale(end.y) * 1.8, this.scale(end.y), u);
      g.save(); g.translate(fx, fy); g.rotate(lerp(-0.6, 0, u));
      g.drawImage(this.float, -FLOAT.cx * kk, -FLOAT.waterY * kk, FLOAT.w * kk, FLOAT.h * kk); g.restore();
      contact = { x: fx, y: fy + (FLOAT.h - FLOAT.waterY) * kk };
    } else if (s.phase === "aim") {
      // Före kastet hänger flötet en bit under spötoppen.
      const sw = 0.12 * Math.sin((2 * Math.PI * t) / 1900), kk = this.scale(this.H * 0.5) * 1.2, len = 0.07 * this.H;
      const fx = tip.x + Math.sin(sw) * len, fy = tip.y + Math.cos(sw) * len;
      g.save(); g.translate(fx, fy); g.rotate(-sw);
      g.drawImage(this.float, -FLOAT.cx * kk, 0, FLOAT.w * kk, FLOAT.h * kk); g.restore();
      contact = { x: fx, y: fy };
    } else if (showFloat) {
      const fade = s.phase === "snapped" && this.snapAt ? clamp01(1 - (t - this.snapAt.t - 600) / 900) : 1;
      const above = vis - this.sink;
      const surf = p.y;
      if (above > -2 && fade > 0) {
        g.save(); g.globalAlpha = fade;
        g.beginPath(); g.rect(0, 0, this.W, surf); g.clip();
        g.translate(p.x + dx, surf + this.sink); g.rotate((tilt * Math.PI) / 180);
        g.drawImage(this.float, -FLOAT.cx * k, -FLOAT.waterY * k, FLOAT.w * k, FLOAT.h * k);
        g.restore();
        // Spegling: korta brutna streck under ytan, svag.
        const rl = Math.max(0, Math.min(vis * 0.45, above));
        g.save(); g.globalAlpha = 0.22 * fade;
        for (let i = 0; i < 4; i++) {
          const yy = surf + 2 + i * Math.max(2, rl / 4), wob = 1.6 * Math.sin(t / 260 + i * 1.7), wd = (9 - i * 1.2) * k * 9;
          if (yy > surf + rl + 2) break;
          g.fillStyle = i < 2 ? "#e03a2e" : "#f1ece2";
          g.fillRect(p.x + dx - wd / 2 + wob, yy, wd * (0.55 + 0.25 * Math.sin(i + t / 700)), 1.4);
        }
        g.restore();
      }
      contact = { x: p.x + dx - Math.sign(p.x - tip.x || 1) * 2 * Math.max(0.6, k * 6), y: surf };
    }
    this.contact = contact;
    // Sensorstyrningen kan föra flötet utanför bilden: en pil vid kanten visar åt vilket håll det ligger.
    if (showFloat && (p.x < 0 || p.x > this.W || p.y < 0 || p.y > this.H)) {
      const ex = Math.max(22, Math.min(this.W - 22, p.x)), ey = Math.max(70, Math.min(this.H - 70, p.y)), a = Math.atan2(p.y - ey, p.x - ex);
      g.save(); g.translate(ex, ey); g.rotate(a);
      g.fillStyle = "rgba(255,255,255,0.9)"; g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(12, 0); g.lineTo(-8, -11); g.lineTo(-3, 0); g.lineTo(-8, 11); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }

    // Stänk (framför flötet).
    this.drops = this.drops.filter((d) => t - d.t < d.dur);
    g.fillStyle = "rgba(255,255,255,0.85)";
    for (const d of this.drops) {
      const u = (t - d.t) / 1000, life = (t - d.t) / d.dur;
      const x = d.x + d.vx * u, y = d.y + d.vy * u + 0.5 * 900 * u * u;
      if (y > d.y + 4) continue;
      g.globalAlpha = 1 - life;
      g.beginPath(); g.arc(x, y, d.r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;

    // Linan: genom ringarna till toppen, sedan en kvadratisk Bézier till flötet i samma bildruta (inget glapp). Hänger med slaken.
    const guidePts = GUIDES.map((gi) => {
      const q = pts[gi], wdt = lerp(ROD_W0, ROD_W1, gi / SEGMENTS), off = 3 + wdt * 0.6;
      const nx = -Math.sin(q.a), ny = Math.cos(q.a); // normalen mot linans sida (nedåt/höger)
      return { x: q.x + nx * off, y: q.y + ny * off, a: q.a, r: lerp(2.6, 1.3, gi / SEGMENTS), nx, ny, off };
    });
    const lineEnd = contact && s.phase !== "snapped" && s.phase !== "landed" && s.phase !== "empty" ? contact : null;
    g.lineCap = "round"; g.lineJoin = "round";
    const strokeLine = (path: () => void) => {
      g.strokeStyle = "rgba(0,0,0,0.28)"; g.lineWidth = 2.1; g.beginPath(); path(); g.stroke();
      g.strokeStyle = "rgba(242,242,236,0.8)"; g.lineWidth = 1; g.beginPath(); path(); g.stroke();
    };
    const tipRing = guidePts[guidePts.length - 1];
    if (lineEnd) {
      const dist = Math.hypot(lineEnd.x - tipRing.x, lineEnd.y - tipRing.y);
      const sag = this.slack * 0.22 * dist, wind = 3 * Math.sin(t / 1700) * (0.3 + this.slack);
      const cx = (tipRing.x + lineEnd.x) / 2 + wind, cy = (tipRing.y + lineEnd.y) / 2 + sag;
      strokeLine(() => {
        g.moveTo(guidePts[0].x, guidePts[0].y);
        for (const q of guidePts) g.lineTo(q.x, q.y);
        g.quadraticCurveTo(cx, cy, lineEnd.x, lineEnd.y);
      });
    } else if (this.snapAt && s.phase === "snapped") {
      // Linbrott: den fria änden fjädrar tillbaka mot toppen och slingrar.
      const u = (t - this.snapAt.t) / 1000, back = Math.exp(-u / 0.16);
      const ex = lerp(tipRing.x, this.snapAt.x, back) + 18 * Math.sin(u * 30) * Math.exp(-u / 0.3);
      const ey = lerp(tipRing.y + 0.12 * this.H, this.snapAt.y, back);
      g.globalAlpha = clamp01(1.4 - u);
      strokeLine(() => {
        g.moveTo(guidePts[0].x, guidePts[0].y);
        for (const q of guidePts) g.lineTo(q.x, q.y);
        g.quadraticCurveTo((tipRing.x + ex) / 2 - 20 * (1 - back), (tipRing.y + ey) / 2 + 30, ex, ey);
      });
      g.globalAlpha = 1;
    } else {
      strokeLine(() => { g.moveTo(guidePts[0].x, guidePts[0].y); for (const q of guidePts) g.lineTo(q.x, q.y); });
    }

    // Spöet: avsmalnande mörk grafit med en smal längsgående glans, mässingslindningar och metallringar som följer tangenten.
    const left: { x: number; y: number }[] = [], right: { x: number; y: number }[] = [];
    pts.forEach((q, i) => {
      const wdt = lerp(ROD_W0, ROD_W1, i / SEGMENTS) / 2, a = i === 0 ? q.a : pts[i].a;
      left.push({ x: q.x + Math.sin(a) * wdt, y: q.y - Math.cos(a) * wdt });
      right.push({ x: q.x - Math.sin(a) * wdt, y: q.y + Math.cos(a) * wdt });
    });
    g.fillStyle = "#16181b";
    g.beginPath(); g.moveTo(left[0].x, left[0].y);
    for (const q of left) g.lineTo(q.x, q.y);
    for (let i = right.length - 1; i >= 0; i--) g.lineTo(right[i].x, right[i].y);
    g.closePath(); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 0.8; g.stroke();
    // Glansen.
    g.strokeStyle = "rgba(220,226,232,0.38)"; g.lineWidth = 1;
    g.beginPath();
    pts.forEach((q, i) => { const wdt = lerp(ROD_W0, ROD_W1, i / SEGMENTS) * 0.22, x = q.x + Math.sin(q.a) * wdt, y = q.y - Math.cos(q.a) * wdt; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); });
    g.stroke();
    // Handtaget nederst: lite tjockare och mattare.
    g.strokeStyle = "#2a2622"; g.lineWidth = 12; g.lineCap = "butt";
    g.beginPath(); g.moveTo(pts[0].x, pts[0].y); g.lineTo(pts[3].x, pts[3].y); g.stroke();
    // Lindningar och ringar.
    for (const q of guidePts) {
      const gi = GUIDES[guidePts.indexOf(q)], base = pts[gi], wdt = lerp(ROD_W0, ROD_W1, gi / SEGMENTS);
      g.save(); g.translate(base.x, base.y); g.rotate(base.a);
      g.fillStyle = "#b48a3c"; g.fillRect(-2, -wdt / 2 - 0.6, 4, wdt + 1.2);
      g.fillStyle = "rgba(255,230,170,0.55)"; g.fillRect(-2, -wdt / 2 - 0.6, 4, 0.9);
      g.restore();
      g.strokeStyle = "#9aa0a6"; g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(base.x + q.nx * wdt * 0.4, base.y + q.ny * wdt * 0.4); g.lineTo(q.x, q.y); g.stroke();
      g.strokeStyle = "#d5d9de"; g.lineWidth = 1;
      g.beginPath(); g.ellipse(q.x, q.y, q.r, q.r * 0.55, q.a, 0, Math.PI * 2); g.stroke();
    }

    // Långtrycket: en ring kring fingret som fylls, och var kastet landar.
    if (s.phase === "aim" && inp.charge != null && inp.chargeAt) {
      const cx = inp.chargeAt.x * this.W, cy = inp.chargeAt.y * this.H, tg = castTarget(inp.chargeAt.x, inp.chargeAt.y, inp.charge);
      g.lineWidth = 4; g.lineCap = "round";
      g.strokeStyle = "rgba(0,0,0,0.3)"; g.beginPath(); g.arc(cx, cy, 30, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "rgba(255,255,255,0.92)"; g.beginPath(); g.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * inp.charge); g.stroke();
      const mx = tg.x * this.W, my = tg.y * this.H;
      g.lineWidth = 1.5; g.strokeStyle = "rgba(255,255,255,0.8)";
      g.beginPath(); g.ellipse(mx, my, 16, 5, 0, 0, Math.PI * 2); g.stroke();
    }
  }
}
