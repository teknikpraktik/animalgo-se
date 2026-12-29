/**
 * Fiskevyn (fiske, steg 2; Per 2026-12-26): kast, flöte, napp, mothugg och inveving med en spänningsmätare. Ren logik som stegas i tid,
 * så att den kan testas utan telefon. Vyn (`app/_client/FishingView.tsx`) ritar tillståndet och skickar in tryck och vevens varvtal.
 *
 * Förloppet: sikta → kastet flyger → flötet ligger → (napp → mothugg) → drillning → fisken i land, eller linan går av, fisken släpper,
 * eller man vevar in utan napp. Linan kan gå av för alla (Per); barnläget har en mer förlåtande spänning och längre tid att hugga.
 *
 * Uppgraderingen (Per 2026-12-27, CLAUDE-FISKE.md): långtryck laddar kastet, smånappen får olika slag, och fisken rör sig under kampen
 * (rusning, sidodrag, vila, mot spelaren) med uthållighet som minskar rusningarna och ett tempo per art (abborren korta ryck, gäddan långa
 * rusningar). Reglerna för hugg, linbrott, tappad fisk och fångst är oförändrade, och svårighetsgraden är kalibrerad mot den tidigare
 * (`src/tests/unit/fishingGame.test.ts`). Slumpen dras bara vid händelser (kast, rusningens början och slut), aldrig per bildruta, så att
 * samma inmatning ger samma förlopp vid 30 och 60 bilder per sekund.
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
  /** Långtryck: så lång tid (ms) tar det att ladda kastet fullt. */
  chargeMs: 1000,
  /** Kastmålet hålls inom den spelbara ytan: högst så här högt upp på skärmen (andel). */
  castTopY: 0.14,
  /** Uthållighet: hur fort fisken tröttnar (ms vid lugnt drag; en rusning tröttar 2,5 gånger fortare). */
  staminaMs: 40_000,
  /** Under det här varvtalet (varv/s) räknas veven som stilla. */
  idleTurnsPerS: 0.1,
  /**
   * En trött fisk ger sig (Per 2026-12-29, fälttest: vissa fiskar gick inte att få in). När uthålligheten är under `below` avtar kraften
   * jämnt; vid 0 är farten den tar lina med, rusningens längd och draget i linan så här stora andelar, och pausen så här många gånger
   * längre. Ovanför `below` är kampen densamma som förut, så att korta kamper inte ändras.
   */
  tired: { below: 0.65, take: 0.25, rush: 0.5, pull: 0.7, pause: 1.5 },
  /**
   * Hur mycket storleksfaktorn (FishState.size) verkar (fiskvikten 2026-12-27): rusningens längd, hur fort fisken tar lina under en
   * rusning och hur länge den orkar, var och en som 1 + verkan · (faktor − 1). Kalibrerad så att även en extremt stor lax går att landa.
   */
  sizeEffect: { rush: 1, take: 0.5, stamina: 0.6 },
} as const;

/** Fiskens rörelse under kampen. `rush` tar lina; de andra är lugnt drag (samma för linan, olika för ögat). */
export type FishMode = "rush" | "side" | "rest" | "toward";
/** Smånappets slag (vuxenläget): två snabba darrningar, en liten dykning eller ett drag åt sidan. */
export type NibbleKind = "shiver" | "dip" | "drag";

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
  /**
   * Storleksfaktorn (fiskvikten 2026-12-27, `sizeFactor` i engine/fishWeight.ts): 0,85–1,30, 1 för en normalstor fisk. En stor fisk rusar
   * längre, tar lina fortare och orkar längre; spänningen per rusning är densamma, så att en skicklig spelare alltid kan landa den.
   */
  size: number;
  /** Smånappens slag, ett per tid i `nibbleAtMs`. */
  nibbleKind: NibbleKind[];
  /** Kampen: fiskens rörelse, hur länge den varar, åt vilket håll den drar (−1 vänster … 1 höger) och var den är i sidled (−1 … 1). */
  mode: FishMode;
  modeLeftMs: number;
  dir: number;
  sideX: number;
  /** Uthållighet 1 → 0: en trött fisk rusar kortare och mer sällan. */
  stamina: number;
  /** Artens tempo (1 = som förut; under 1 korta täta ryck, över 1 långa rusningar), och om den bryter ytan. */
  tempo: number;
  jumpy: boolean;
  /** Lina som fisken drar ut just nu (m/s, slirbromsen): bara över 0 när linan faktiskt matas ut. */
  lineOutMps: number;
  /** Räknas upp varje gång fisken bryter ytan (stänk och ljud i vyn). */
  surfaceN: number;
}

export type FishInput =
  | { kind: "cast"; x: number; y: number; waterDistM: number; tier: 1 | 2 | 3; strength?: number; size?: number; power?: number; tempo?: number; jumpy?: boolean }
  | { kind: "hook" }
  | { kind: "reset" };

export const initialFish = (): FishState => ({
  phase: "aim", inPhaseMs: 0, lineM: 0, castM: 0, at: { x: 0.5, y: 0.5 }, tension: 0, strainMs: 0, pull: 0, rushing: false, twitch: false,
  biteAtMs: null, nibbleAtMs: [], nextRushMs: 0, rushLeftMs: 0, strength: 0.5, size: 1,
  nibbleKind: [], mode: "rest", modeLeftMs: 0, dir: 0, sideX: 0, stamina: 1, tempo: 1, jumpy: false, lineOutMps: 0, surfaceN: 0,
});

/**
 * Var kastet landar på skärmen. Ett kort tryck landar där man tryckte (som förut); ett långtryck (`power` 0–1) flyttar landningen uppåt,
 * längre ut, mot den spelbara ytans övre kant.
 */
export function castTarget(x: number, y: number, power = 0): { x: number; y: number } {
  const yy = Math.max(FISH_GAME.castTopY, clamp01(y));
  return { x: clamp01(x), y: lerp(yy, FISH_GAME.castTopY, clamp01(power)) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Storleksfaktorns verkan: 1 + verkan · (faktor − 1). */
const sized = (size: number, effect: number) => 1 + effect * (size - 1);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const enter = (s: FishState, phase: FishPhase, extra: Partial<FishState> = {}): FishState => ({ ...s, phase, inPhaseMs: 0, twitch: false, ...extra });

/** Hur trött fisken är, 0 (pigg) till 1 (slut), ur uthålligheten. */
export const tiredness = (stamina: number): number => clamp01((FISH_GAME.tired.below - stamina) / FISH_GAME.tired.below);

/** Ett tryck eller kast. Ogiltiga i fasen ignoreras. */
export function fishInput(s: FishState, i: FishInput, rules: FishRules, rand: () => number = Math.random): FishState {
  if (i.kind === "reset") return initialFish();
  if (i.kind === "cast" && s.phase === "aim") {
    const at = i.power ? castTarget(i.x, i.y, i.power) : { x: clamp01(i.x), y: clamp01(i.y) };
    const castM = i.waterDistM + lerp(FISH_GAME.castExtraM[0], FISH_GAME.castExtraM[1], clamp01(1 - at.y));
    const bites = rand() < FISH_GAME.biteChance[i.tier - 1];
    const biteAtMs = bites ? lerp(FISH_GAME.waitMs[0], FISH_GAME.waitMs[1], rand()) : null;
    // Nafs före nappet (vuxenläget): 0–2 korta ryck som inte ska huggas på.
    const nibbleAtMs: number[] = [];
    if (rules.nibbles && biteAtMs !== null) { const n = Math.floor(rand() * 3); for (let k = 0; k < n; k++) nibbleAtMs.push(lerp(800, biteAtMs - 700, rand())); }
    nibbleAtMs.sort((a, b) => a - b);
    const kinds: NibbleKind[] = ["shiver", "dip", "drag"];
    const nibbleKind = nibbleAtMs.map(() => kinds[Math.min(2, Math.floor(rand() * 3))]);
    return enter(s, "flight", {
      castM, lineM: castM, at, biteAtMs, nibbleAtMs, nibbleKind, strength: i.strength ?? 0.5, size: i.size ?? 1, tension: 0, strainMs: 0,
      tempo: i.tempo ?? 1, jumpy: !!i.jumpy, stamina: 1, sideX: 0, dir: 0, mode: "rest", modeLeftMs: 0, lineOutMps: 0, surfaceN: 0,
    });
  }
  if (i.kind === "hook") {
    if (s.phase === "bite") return enter(s, "fight", { nextRushMs: lerp(1200, 3000, rand()) * s.tempo, rushLeftMs: 0, pull: 0.4, mode: "side", modeLeftMs: 1200, dir: rand() < 0.5 ? -0.6 : 0.6 });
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
      // Tempot (arten) skalar både rusningen och pausen, så att andelen rusning är densamma; uthålligheten kortar rusningarna och
      // förlänger pauserna när fisken tröttnar.
      let { nextRushMs, rushLeftMs, mode, modeLeftMs, dir, surfaceN } = s;
      const fresh = STAMINA_RUSH[0] + STAMINA_RUSH[1] * s.stamina;
      const tired = tiredness(s.stamina), weak = (atZero: number) => lerp(1, atZero, tired);
      let rushing = rushLeftMs > 0;
      if (rushing) {
        rushLeftMs -= dtMs;
        if (rushLeftMs <= 0) {
          rushing = false; nextRushMs = (lerp(2000, 5000, rand()) * s.tempo * weak(FISH_GAME.tired.pause)) / fresh;
          const r = rand();
          mode = r < 0.4 ? "side" : r < 0.7 ? "rest" : "toward"; modeLeftMs = lerp(900, 2200, rand()); dir = mode === "side" ? (rand() < 0.5 ? -0.6 : 0.6) : 0;
        }
      } else {
        nextRushMs -= dtMs; modeLeftMs -= dtMs;
        if (nextRushMs <= 0) {
          rushing = true; rushLeftMs = lerp(800, 1800, rand()) * (0.7 + 0.6 * s.strength) * s.tempo * fresh * sized(s.size, FISH_GAME.sizeEffect.rush) * weak(FISH_GAME.tired.rush);
          mode = "rush"; dir = rand() < 0.5 ? -1 : 1;
          // Öringen och laxen hoppar, gäddan ibland: fisken bryter ytan i början av rusningen.
          if (rand() < (s.jumpy ? 0.6 : 0.15)) surfaceN++;
        } else if (modeLeftMs <= 0) {
          // Mellan rusningarna: lugnt drag åt sidan, vila eller mot spelaren, som växlar mjukt.
          const r = rand();
          mode = r < 0.4 ? "side" : r < 0.7 ? "rest" : "toward"; modeLeftMs = lerp(900, 2200, rand()); dir = mode === "side" ? (rand() < 0.5 ? -0.6 : 0.6) : 0;
        }
      }
      if (rushing) mode = "rush";
      // Sidled: fisken drar mjukt åt sitt håll; vila och mot spelaren drar tillbaka mot mitten. Ingen slump här.
      const sideX = Math.max(-1, Math.min(1, s.sideX + (dir * 0.9 - s.sideX) * Math.min(1, dtMs / (rushing ? 900 : 1600))));
      const target = rushing ? weak(FISH_GAME.tired.pull) : 0.3 + 0.25 * s.strength;
      const pull = s.pull + (target - s.pull) * Math.min(1, dtMs / 250);
      const reel = Math.min(1.5, crank / FISH_GAME.refTurnsPerS);
      const tension = rules.tensionScale * (0.75 * pull * (0.6 + 0.4 * s.strength) + 0.55 * reel);
      // Ju mer över gränsen, desto fortare går linan av: hård vevning genom en rusning håller inte ens i barnläget.
      const strainMs = tension > 1 ? s.strainMs + dtMs * (1 + 3 * (tension - 1)) : Math.max(0, s.strainMs - dtMs * 2);
      const takeMps = rushing ? (1 + s.strength) * sized(s.size, FISH_GAME.sizeEffect.take) * weak(FISH_GAME.tired.take) : 0.1;
      const lineM = s.lineM + ((takeMps - crank * FISH_GAME.reelPerTurnM) * dtMs) / 1000;
      // Vevar ingen under det lugna draget hämtar fisken sig i stället för att tröttna: utan vevning tar den till slut all lina.
      const drain = rushing ? 2.5 : crank < FISH_GAME.idleTurnsPerS ? -1 : 1;
      const stamina = clamp01(s.stamina - (dtMs / (FISH_GAME.staminaMs * sized(s.size, FISH_GAME.sizeEffect.stamina))) * drain);
      // Slirbromsen: lina som faktiskt matas ut (fisken tar mer än man vevar in).
      const lineOutMps = Math.max(0, takeMps - crank * FISH_GAME.reelPerTurnM);
      const next = { ...s, inPhaseMs: t, pull, rushing, nextRushMs, rushLeftMs, tension, strainMs, lineM: Math.max(0, lineM), mode, modeLeftMs, dir, sideX, stamina, lineOutMps, surfaceN };
      if (strainMs >= rules.breakMs || lineM > s.castM + FISH_GAME.spareLineM) return enter(next, "snapped");
      if (lineM <= FISH_GAME.landM) return enter(next, "landed", { tension: 0 });
      return next;
    }
    default:
      return { ...s, inPhaseMs: t };
  }
}

/**
 * Uthållighetens verkan på rusningarna: faktorn är `a + b · uthållighet`. En pigg fisk rusar längre än förut, en trött kortare. Kalibrerad
 * så att fångsttider och linbrott i genomsnitt blir som före uppgraderingen (testet "svårighetsgraden är oförändrad").
 */
export const STAMINA_RUSH = [0.8, 0.25] as const;

/** Smånappet som pågår just nu (för flötets rörelse), eller null. */
export function activeNibble(s: FishState): { kind: NibbleKind; t: number } | null {
  if (s.phase !== "float") return null;
  for (let k = 0; k < s.nibbleAtMs.length; k++) { const d = s.inPhaseMs - s.nibbleAtMs[k]; if (d >= 0 && d < 350) return { kind: s.nibbleKind[k] ?? "shiver", t: d / 350 }; }
  return null;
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
