import { FISH_GAME, fishInput, initialFish, type FishRules, type FishState } from "./fishingGame";

/**
 * Fiskets testlägen (fiskeuppgraderingen 2026-12-27): fasta utgångslägen för testsidan /field/fishing/?scen=…, e2e och skärmbilder.
 * Spelet fortsätter därifrån med samma regler; inget sparas (testsidan har ingen fångstsparning).
 */
export const FISH_SCENARIOS = ["wait", "nibble", "bite", "rush", "slack", "snap", "lost", "landed"] as const;
export type FishScenario = (typeof FISH_SCENARIOS)[number];

export function isFishScenario(v: string | null | undefined): v is FishScenario {
  return !!v && (FISH_SCENARIOS as readonly string[]).includes(v);
}

/** Utgångsläget för ett testläge: ett kast 25 m från vattnet, mot mitten av skärmen. */
export function scenarioState(name: FishScenario, rules: FishRules, fish: { strength: number; tempo: number; jumpy?: boolean }): FishState {
  const cast = fishInput(initialFish(), { kind: "cast", x: 0.68, y: 0.5, waterDistM: 25, tier: 2, strength: fish.strength, tempo: fish.tempo, jumpy: fish.jumpy }, rules, () => 0.99);
  const float: FishState = { ...cast, phase: "float", inPhaseMs: 1200, biteAtMs: null, nibbleAtMs: [], nibbleKind: [] };
  const fight: FishState = { ...float, phase: "fight", inPhaseMs: 0, pull: 0.5, tension: 0.5, lineM: 21, mode: "side", modeLeftMs: 2000, dir: 0.6, nextRushMs: 6000, rushLeftMs: 0, rushing: false };
  switch (name) {
    case "wait": return float;
    case "nibble": {
      const at = [2000, 3400, 5200, 6800, 8600, 10200];
      return { ...float, nibbleAtMs: at, nibbleKind: at.map((_, i) => (["shiver", "dip", "drag"] as const)[i % 3]) };
    }
    case "bite": return { ...float, biteAtMs: 2400 };
    case "rush": return { ...fight, mode: "rush", rushing: true, rushLeftMs: 5000, pull: 1, tension: 0.9, dir: 1 };
    case "slack": return { ...fight, mode: "toward", modeLeftMs: 7000, nextRushMs: 9000, pull: 0.3, tension: 0.25, dir: 0 };
    case "snap": return { ...fight, mode: "rush", rushing: true, rushLeftMs: 5000, pull: 1, tension: 0.9, dir: -1, lineM: cast.castM + FISH_GAME.spareLineM - 2 };
    case "lost": return { ...float, phase: "bite", inPhaseMs: Math.max(0, rules.hookWindowMs - 700), twitch: true };
    case "landed": return { ...fight, phase: "landed", lineM: FISH_GAME.landM };
  }
}
