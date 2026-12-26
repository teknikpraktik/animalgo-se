/**
 * Fiskevyn (fiske, steg 2; Per 2026-12-26): kast, flöte, napp, mothugg och inveving med en spänningsmätare. Ren logik som stegas i tid,
 * så att den kan testas utan telefon. Vyn (`app/_client/FishingView.tsx`) ritar tillståndet och skickar in tryck och vevens varvtal.
 *
 * Förloppet: sikta → kastet flyger → flötet ligger → (napp → mothugg) → drillning → fisken i land, eller linan går av, fisken släpper,
 * eller man vevar in utan napp. Linan kan gå av för alla (Per); barnläget har en mer förlåtande spänning och längre tid att hugga.
 */

export type FishPhase = "aim" | "flight" | "float" | "bite" | "fight" | "landed" | "snapped" | "missed" | "empty";

export interface FishRules {
  /** Hur länge man hinner hugga efter nappet (ms). */
  hookWindowMs: number;
  /** Hur länge spänningen får ligga över gränsen innan linan går av (ms). */
  breakMs: number;
  /** Skalar spänningen: under 1 är mätaren mer förlåtande. */
  tensionScale: number;
  /** Små ryck i flötet före det riktiga nappet. Ett hugg på ett ryck skrämmer fisken. */
  nibbles: boolean;
}

export const FISH_RULES: Record<"adult" | "child", FishRules> = {
  adult: { hookWindowMs: 1200, breakMs: 1000, tensionScale: 1, nibbles: true },
  child: { hookWindowMs: 2200, breakMs: 1400, tensionScale: 0.8, nibbles: false },
};

export const FISH_GAME = {
  flightMs: 900,
  /** Kastet når vattnet plus 2–20 m ut, efter hur högt upp på skärmen man trycker. */
  castExtraM: [2, 20] as const,
  /** Chansen att det nappar på ett kast, per nivå (1–3 ha … 10 ha). */
  biteChance: [0.55, 0.65, 0.75] as const,
  /** Väntan till nappet (ms). */
  waitMs: [2500, 9000] as const,
  /** Utan napp: hur länge flötet ligger innan man förstår att inget nappar (vevar man in tidigare blir det också tomt). */
  idleMs: 12_000,
  /** Meter lina per vevvarv, och det varvtal (varv/s) som ger full vevkraft i spänningen. */
  reelPerTurnM: 1.5,
  refTurnsPerS: 1.5,
  /** Fisken är i land när så här mycket lina är kvar (m). */
  landM: 1.5,
  /** Linan tar slut när fisken dragit ut så här mycket mer än kastet (m): den går av. */
  spareLineM: 25,
} as const;

export interface FishState {
  phase: FishPhase;
  /** Tid i nuvarande fas (ms). */
  inPhaseMs: number;
  /** Lina ute (m). */
  lineM: number;
  castM: number;
  /** Var kastet landade på skärmen (0–1), för flötet. */
  at: { x: number; y: number };
  /** Spänning 0–1+ (över 1 är för mycket), och hur länge den legat över gränsen. */
  tension: number;
  strainMs: number;
  /** Fiskens drag 0–1 och om den rusar just nu. */
  pull: number;
  rushing: boolean;
  /** Flötet rycker (ett napp eller ett nafs), för animationen. */
  twitch: boolean;
  /** Planerat: tid till nappet (null = inget napp på det här kastet), nafs före, och nästa rusning. */
  biteAtMs: number | null;
  nibbleAtMs: number[];
  nextRushMs: number;
  rushLeftMs: number;
  /** Fiskens styrka 0–1 (steg 3 sätter den per art). */
  strength: number;
}

export type FishInput =
  | { kind: "cast"; x: number; y: number; waterDistM: number; tier: 1 | 2 | 3; strength?: number }
  | { kind: "hook" }
  | { kind: "reset" };

export const initialFish = (): FishState => ({
  phase: "aim", inPhaseMs: 0, lineM: 0, castM: 0, at: { x: 0.5, y: 0.5 }, tension: 0, strainMs: 0, pull: 0, rushing: false, twitch: false,
  biteAtMs: null, nibbleAtMs: [], nextRushMs: 0, rushLeftMs: 0, strength: 0.5,
});

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const enter = (s: FishState, phase: FishPhase, extra: Partial<FishState> = {}): FishState => ({ ...s, phase, inPhaseMs: 0, twitch: false, ...extra });

/** Ett tryck eller kast. Ogiltiga i fasen ignoreras. */
export function fishInput(s: FishState, i: FishInput, rules: FishRules, rand: () => number = Math.random): FishState {
  if (i.kind === "reset") return initialFish();
  if (i.kind === "cast" && s.phase === "aim") {
    const castM = i.waterDistM + lerp(FISH_GAME.castExtraM[0], FISH_GAME.castExtraM[1], clamp01(1 - i.y));
    const bites = rand() < FISH_GAME.biteChance[i.tier - 1];
    const biteAtMs = bites ? lerp(FISH_GAME.waitMs[0], FISH_GAME.waitMs[1], rand()) : null;
    // Nafs före nappet (vuxenläget): 0–2 korta ryck som inte ska huggas på.
    const nibbleAtMs: number[] = [];
    if (rules.nibbles && biteAtMs !== null) { const n = Math.floor(rand() * 3); for (let k = 0; k < n; k++) nibbleAtMs.push(lerp(800, biteAtMs - 700, rand())); }
    return enter(s, "flight", { castM, lineM: castM, at: { x: clamp01(i.x), y: clamp01(i.y) }, biteAtMs, nibbleAtMs: nibbleAtMs.sort((a, b) => a - b), strength: i.strength ?? 0.5, tension: 0, strainMs: 0 });
  }
  if (i.kind === "hook") {
    if (s.phase === "bite") return enter(s, "fight", { nextRushMs: lerp(1200, 3000, rand()), rushLeftMs: 0, pull: 0.4 });
    // Hugger man på ett nafs skräms fisken (bara där nafs finns, alltså inte i barnläget).
    if (s.phase === "float" && s.twitch) return enter(s, "missed");
  }
  return s;
}

/** Stegar tiden `dtMs` framåt. `turnsPerS` är vevens varvtal (bara inveving räknas). */
export function fishStep(s: FishState, dtMs: number, turnsPerS: number, rules: FishRules, rand: () => number = Math.random): FishState {
  const t = s.inPhaseMs + dtMs;
  const crank = Math.max(0, turnsPerS);
  switch (s.phase) {
    case "flight":
      return t >= FISH_GAME.flightMs ? enter(s, "float") : { ...s, inPhaseMs: t };
    case "float": {
      const lineM = Math.max(0, s.lineM - (crank * FISH_GAME.reelPerTurnM * dtMs) / 1000);
      if (lineM <= FISH_GAME.landM) return enter(s, "empty", { lineM });
      if (s.biteAtMs !== null && t >= s.biteAtMs) return enter(s, "bite", { lineM, twitch: true });
      if (s.biteAtMs === null && t >= FISH_GAME.idleMs) return enter(s, "empty", { lineM });
      const twitch = s.nibbleAtMs.some((n) => t >= n && t < n + 350);
      return { ...s, inPhaseMs: t, lineM, twitch };
    }
    case "bite":
      return t >= rules.hookWindowMs ? enter(s, "missed") : { ...s, inPhaseMs: t, twitch: true };
    case "fight": {
      // Fisken drar lugnt och rusar ibland. Under en rusning tar den lina, och vevar man samtidigt stiger spänningen över gränsen.
      let { nextRushMs, rushLeftMs } = s;
      let rushing = rushLeftMs > 0;
      if (rushing) { rushLeftMs -= dtMs; if (rushLeftMs <= 0) { rushing = false; nextRushMs = lerp(2000, 5000, rand()); } }
      else { nextRushMs -= dtMs; if (nextRushMs <= 0) { rushing = true; rushLeftMs = lerp(800, 1800, rand()) * (0.7 + 0.6 * s.strength); } }
      const target = rushing ? 1 : 0.3 + 0.25 * s.strength;
      const pull = s.pull + (target - s.pull) * Math.min(1, dtMs / 250);
      const reel = Math.min(1.5, crank / FISH_GAME.refTurnsPerS);
      const tension = rules.tensionScale * (0.75 * pull * (0.6 + 0.4 * s.strength) + 0.55 * reel);
      // Ju mer över gränsen, desto fortare går linan av: hård vevning genom en rusning håller inte ens i barnläget.
      const strainMs = tension > 1 ? s.strainMs + dtMs * (1 + 3 * (tension - 1)) : Math.max(0, s.strainMs - dtMs * 2);
      const takeMps = rushing ? 1 + s.strength : 0.1;
      const lineM = s.lineM + ((takeMps - crank * FISH_GAME.reelPerTurnM) * dtMs) / 1000;
      const next = { ...s, inPhaseMs: t, pull, rushing, nextRushMs, rushLeftMs, tension, strainMs, lineM: Math.max(0, lineM) };
      if (strainMs >= rules.breakMs || lineM > s.castM + FISH_GAME.spareLineM) return enter(next, "snapped");
      if (lineM <= FISH_GAME.landM) return enter(next, "landed", { tension: 0 });
      return next;
    }
    default:
      return { ...s, inPhaseMs: t };
  }
}

/** Fasen är ett slut (resultatrutan visas). */
export const fishDone = (p: FishPhase) => p === "landed" || p === "snapped" || p === "missed" || p === "empty";

/**
 * Vevens varvtal ur fingrets vinkel runt vevens mitt. Medurs (inveving) räknas positivt; bakåt ignoreras. Varvtalet jämnas ut över ca 300 ms.
 */
export class CrankMeter {
  private last: number | null = null;
  private rate = 0;
  private lastT = 0;
  /** Fingret i (dx, dy) från mitten, skärmkoordinater (y nedåt), vid tiden tMs. */
  move(dx: number, dy: number, tMs: number): void {
    if (Math.hypot(dx, dy) < 8) return; // för nära mitten: vinkeln är osäker
    const a = Math.atan2(dy, dx);
    if (this.last !== null) {
      let d = a - this.last;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      const dt = Math.max(1, tMs - this.lastT);
      const inst = Math.max(0, d) / (2 * Math.PI) / (dt / 1000);
      const k = Math.min(1, dt / 300);
      this.rate += (Math.min(6, inst) - this.rate) * k;
    }
    this.last = a;
    this.lastT = tMs;
  }
  release(): void { this.last = null; }
  /** Varvtalet nu; avtar när fingret står still eller släpper. */
  turnsPerS(tMs: number): number {
    const idle = tMs - this.lastT;
    return idle > 150 ? this.rate * Math.max(0, 1 - (idle - 150) / 300) : this.rate;
  }
}
