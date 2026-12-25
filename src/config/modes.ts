import type { Profile } from "@/storage/repo";

/**
 * Barn- och vuxenläge (plan fas 3, `docs/PLAN-FAS3.md`). Profilens typ styr bara röst och ljud efter avtryckaren: spelmekanik, svårighet,
 * djurvärld, gränssnitt och fotoanimation är identiska i båda lägena. Allt som skiljer lägena står här och ingen annanstans.
 */
export interface ModeRules {
  /** Situationshjälp med röst under promenaden (sparsamt, se `audio/narrator.ts`). */
  voiceHelp: boolean;
  /** Artnamnet läses upp vid varje lyckat foto. */
  speakSpeciesName: boolean;
  /** Ljudsignatur vid ny art eller ny variant (i barnläget ersätts den av artnamnet: högst ett ljud efter avtryckaren). */
  discoverySignature: boolean;
  /**
   * Korta förklaringar som text, bara där spelet annars är svårt att förstå (Per 2026-12-25): vad spåren och frågeteckenringen är (en gång
   * per telefon) och varför kameran stängdes. Inga uppmaningar. Barnen läser oftast inte; där sköter rösten det.
   */
  textHelp: boolean;
}

export const MODES: Record<Profile["kind"], ModeRules> = {
  child: { voiceHelp: true, speakSpeciesName: true, discoverySignature: false, textHelp: false },
  adult: { voiceHelp: false, speakSpeciesName: false, discoverySignature: true, textHelp: true },
};

/** Reglerna för en profil. Utan profil: vuxenläget (ingen röst). */
export const modeOf = (p: Pick<Profile, "kind"> | null | undefined): ModeRules => MODES[p?.kind ?? "adult"] ?? MODES.adult;
