/**
 * Fångsten i håven (AR-fångsten 2026-12-27): håven glider upp nerifrån över kamerabilden, fisken ligger i vattnet i håven och rör sig
 * lugnt, med ringar och ljusreflexer som egna lager. "Släpp tillbaka" sänker håven, och fisken simmar ut och bleknar medan ringarna
 * blir kvar. Fisken är alltid levande och i vatten: ingen krok, inget blod, aldrig på land.
 *
 * Samma ritfunktion ritar skärmen och fångstbilden (`draw` med kamerabilden under), så att fotot får samma komposition som skärmen.
 * Håven är en gemensam bild för alla arter (/fishing/net.webp, transparent mellan maskorna, så att kameran syns igenom).
 */

/** Håvbilden: storlek och bågens inre ellips (bildens pixlar, uppmätt i net.webp). */
export const NET_IMG = { w: 1024, h: 760, hoop: { cx: 512, cy: 284, rx: 466, ry: 244 }, handleRow: 758 } as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (u: number) => 1 - (1 - u) ** 3;
const easeIn = (u: number) => u * u;

/** Tider (ms): håven glider in, släppet. */
export const NET_TIMES = { enterMs: 700, releaseMs: 1900, stillReleaseMs: 450 } as const;

/**
 * Ritar fisken simmande: bilden (huvudet åt vänster) i lodräta skivor som böljar mer mot stjärten, centrerad i origo. `beat` är
 * stjärtslagets fas (radianer), `amp` dess storlek (andel av höjden). Med amp 0 ritas bilden orörd.
 */
export function drawSwimming(g: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, w: number, h: number, beat: number, amp: number): void {
  if (amp <= 0) { g.drawImage(img, -w / 2, -h / 2, w, h); return; }
  const N = 22, sw = img.width / N;
  for (let i = 0; i < N; i++) {
    const f = i / (N - 1);
    // Huvudet (vänster) ligger still; böljan växer kvadratiskt mot stjärten och vandrar bakåt.
    const dy = amp * h * Math.max(0, f - 0.25) ** 2 * 1.8 * Math.sin(beat - f * 2.6);
    const dx = -w / 2 + (i * w) / N;
    g.drawImage(img, i * sw, 0, sw + 0.6, img.height, dx, -h / 2 + dy, w / N + 0.6, h);
  }
}

interface Ring { x: number; y: number; t: number; dur: number; r0: number; r1: number; a: number }

export interface NetLayout { s: number; left: number; top: number; hx: number; hy: number; hrx: number; hry: number }

/** Var håven ligger på en skärm W × H: bågen strax under mitten, skaftet ut genom nederkanten. */
export function netLayout(W: number, H: number): NetLayout {
  const netW = Math.min(W * 0.96, H * 0.62, 620), s = netW / NET_IMG.w;
  const hy = H * 0.54, top = hy - NET_IMG.hoop.cy * s, left = (W - netW) / 2;
  return { s, left, top, hx: left + NET_IMG.hoop.cx * s, hy, hrx: NET_IMG.hoop.rx * s, hry: NET_IMG.hoop.ry * s };
}

export class NetScene {
  private rings: Ring[] = [];
  private nextRing = 0;
  /** När håven började glida in och när släppet började (ms, samma klocka som `draw`). */
  private enterAt: number;
  private releaseAt: number | null = null;
  private splashed = false;

  /**
   * `sizeK` 0–1: fiskens storlek inom arten (`visualSize`), som styr hur stor den är i håven. `still`: reducerad rörelse (ingen glidning,
   * ingen bölja, släppet tonar bara ut).
   */
  constructor(private net: HTMLImageElement, private fish: HTMLImageElement | null, private sizeK: number, private still: boolean, now: number, private onSplash?: () => void) {
    this.enterAt = still ? now - NET_TIMES.enterMs : now;
  }

  release(now: number): void {
    if (this.releaseAt !== null) return;
    this.releaseAt = now;
  }
  /** Släppet är klart (fisken borta, håven nere). */
  released(now: number): boolean {
    return this.releaseAt !== null && now - this.releaseAt >= (this.still ? NET_TIMES.stillReleaseMs : NET_TIMES.releaseMs);
  }

  private ring(x: number, y: number, t: number, dur: number, r0: number, r1: number, a: number) {
    if (this.rings.length > 14) this.rings.shift();
    this.rings.push({ x, y, t, dur, r0, r1, a });
  }

  /** Ritar håven, fisken och vattnet (inte kamerabilden) på en yta W × H vid tiden `now`. */
  draw(g: CanvasRenderingContext2D, W: number, H: number, now: number): void {
    const L = netLayout(W, H), still = this.still;
    const enterU = clamp01((now - this.enterAt) / NET_TIMES.enterMs);
    const relU = this.releaseAt === null ? 0 : clamp01((now - this.releaseAt) / (still ? NET_TIMES.stillReleaseMs : NET_TIMES.releaseMs));
    // Håven: glider upp nerifrån, sänks vid släppet (och tonar ut när den är under ytan).
    const dy = (1 - easeOut(enterU)) * H * 0.65 + (still ? 0 : easeIn(clamp01(relU / 0.7)) * H * 0.32);
    const netA = still ? 1 - relU : 1 - clamp01((relU - 0.35) / 0.45);
    const hx = L.hx, hy = L.hy + dy, rx = L.hrx, ry = L.hry;

    // Plasket när håven når fram, och ringarna vid släppet.
    if (enterU >= 1 && !this.splashed) {
      this.splashed = true; this.onSplash?.();
      for (let i = 0; i < 3; i++) this.ring(hx, hy, now + i * 160, 1300, rx * 0.15, rx * 0.95, 0.5);
    }
    if (this.releaseAt !== null && relU > 0 && relU < 0.4 && now > this.nextRing) { this.nextRing = now + 260; this.ring(hx - rx * 0.2, L.hy, now, 2200, rx * 0.1, rx * 1.4, 0.55); }
    // Fisken rör sig i håven: små ringar vid stjärten då och då.
    if (this.releaseAt === null && enterU >= 1 && !still && now > this.nextRing) { this.nextRing = now + 1500 + ((now * 7) % 900); this.ring(hx + rx * 0.3, hy + ry * 0.1, now, 1400, 3, rx * 0.35, 0.35); }

    const ellipse = () => { g.beginPath(); g.ellipse(hx, hy, rx, ry, 0, 0, Math.PI * 2); };
    const fishW = rx * 2 * (0.3 + 0.62 * clamp01(this.sizeK));
    const fishH = this.fish && this.fish.naturalWidth ? (fishW * this.fish.naturalHeight) / this.fish.naturalWidth : 0;
    const t = now / 1000;
    const swimOut = still ? 0 : easeIn(clamp01((relU - 0.12) / 0.88));
    const fishA = still ? 1 - relU : 1 - clamp01((relU - 0.3) / 0.6);
    const fx = hx - swimOut * W * 0.85 + (still ? 0 : Math.sin(t * 0.9) * rx * 0.02), fy = hy + ry * 0.08 + (still ? 0 : Math.sin(t * 0.7 + 1) * ry * 0.03);

    // 1. Håven (maskorna bakom fisken) och vattnet i den.
    g.save();
    g.globalAlpha = netA;
    g.drawImage(this.net, L.left, L.top + dy, NET_IMG.w * L.s, NET_IMG.h * L.s);
    g.save(); ellipse(); g.clip();
    const wg = g.createLinearGradient(0, hy - ry, 0, hy + ry);
    wg.addColorStop(0, "rgba(70,120,125,0.28)"); wg.addColorStop(1, "rgba(25,60,65,0.42)");
    g.fillStyle = wg; g.fillRect(hx - rx, hy - ry, rx * 2, ry * 2);
    g.restore();
    g.restore();

    // 2. Fisken: i vattnet, med lugna stjärtslag (snabbare när den simmar ut). Ingen skugga ovanför ytan.
    if (fishH && fishA > 0) {
      g.save();
      g.globalAlpha = 0.95 * fishA;
      g.translate(fx, fy); g.rotate(still ? -0.05 : -0.05 + Math.sin(t * 0.8) * 0.03);
      drawSwimming(g, this.fish!, fishW, fishH, t * (relU > 0 ? 9 : 2.6), still ? 0 : relU > 0 ? 0.16 : 0.07);
      g.restore();
    }

    // 3. Ytan ovanpå fisken: en svag vattenton, ljusreflexer som vandrar, och glans överst (egna lager, inom bågen).
    g.save();
    g.globalAlpha = netA;
    ellipse(); g.clip();
    const sg = g.createLinearGradient(0, hy - ry, 0, hy + ry);
    sg.addColorStop(0, "rgba(160,200,205,0.14)"); sg.addColorStop(0.45, "rgba(40,90,95,0.24)"); sg.addColorStop(1, "rgba(18,45,50,0.4)");
    g.fillStyle = sg; g.fillRect(hx - rx, hy - ry, rx * 2, ry * 2);
    g.globalCompositeOperation = "lighter";
    for (let k = 0; k < 5; k++) {
      const px = hx + Math.sin(t * 0.33 + k * 1.7) * rx * 0.7, py = hy + Math.cos(t * 0.27 + k * 2.3) * ry * 0.6;
      const r = rx * (0.18 + 0.06 * Math.sin(t + k));
      const cg = g.createRadialGradient(px, py, 0, px, py, r);
      cg.addColorStop(0, "rgba(255,255,240,0.10)"); cg.addColorStop(1, "rgba(255,255,240,0)");
      g.fillStyle = cg; g.beginPath(); g.ellipse(px, py, r, r * 0.4, 0.2, 0, Math.PI * 2); g.fill();
    }
    const band = hy - ry * 0.55 + Math.sin(t * 0.5) * ry * 0.08;
    const bg = g.createLinearGradient(0, band - ry * 0.18, 0, band + ry * 0.18);
    bg.addColorStop(0, "rgba(255,255,255,0)"); bg.addColorStop(0.5, "rgba(255,255,255,0.09)"); bg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = bg; g.fillRect(hx - rx, band - ry * 0.2, rx * 2, ry * 0.4);
    g.restore();

    // 4. Bågen och skaftet ovanpå fisken: håvbilden utanför den inre ellipsen, och skaftet förlängt till nederkanten.
    g.save();
    g.globalAlpha = netA;
    g.beginPath(); g.rect(0, 0, W, H); g.ellipse(hx, hy, rx * 0.985, ry * 0.97, 0, 0, Math.PI * 2); g.clip("evenodd");
    g.drawImage(this.net, L.left, L.top + dy, NET_IMG.w * L.s, NET_IMG.h * L.s);
    g.restore();
    const handleBottom = L.top + dy + NET_IMG.h * L.s - 1;
    if (handleBottom < H && netA > 0) {
      g.save(); g.globalAlpha = netA;
      g.drawImage(this.net, 0, NET_IMG.handleRow, NET_IMG.w, 1, L.left, handleBottom, NET_IMG.w * L.s, H - handleBottom + 1);
      g.restore();
    }

    // 5. Ringarna på ytan (ovanpå allt; de blir kvar när håven är borta).
    this.rings = this.rings.filter((r) => now - r.t < r.dur);
    g.save(); g.lineWidth = Math.max(1, W / 300);
    for (const r of this.rings) {
      const u = (now - r.t) / r.dur;
      if (u < 0) continue;
      const rad = lerp(r.r0, r.r1, easeOut(u));
      g.strokeStyle = `rgba(255,255,255,${(r.a * (1 - u) ** 1.5).toFixed(3)})`;
      g.beginPath(); g.ellipse(r.x, r.y, rad, rad * 0.32, 0, 0, Math.PI * 2); g.stroke();
    }
    g.restore();
  }
}

/** Ritar kamerabilden som skärmens `object-fit: cover`, så att fotot och skärmen har samma utsnitt. Utan kamera: en vattenyta. */
export function drawCover(g: CanvasRenderingContext2D, v: HTMLVideoElement | null, W: number, H: number): void {
  if (v && v.videoWidth > 0 && v.style.display !== "none") {
    const k = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
    g.drawImage(v, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#9fb7c4"); gr.addColorStop(0.4, "#3f5f6b"); gr.addColorStop(1, "#2c4a55");
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
}

/** Fiskens bild för fisket (utklippt ur arken, /fishing/fish/<art>.webp). Fältboken behåller sina sidobilder. */
export const fishSwimSrc = (sp: string) => `/fishing/fish/${sp}.webp`;
