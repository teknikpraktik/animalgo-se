import type { ModeRules } from "@/config/modes";

/**
 * Fotoögonblicket (plan fas 3, 1E): samma korta animation i båda lägena (blixt, frysning, frågetecknet tonas över i artens namn) och
 * högst ett ljud efter avtryckaren. Barnläget: artnamnet läses upp vid varje lyckat foto (om språket har röst). Vuxenläget: en
 * ljudsignatur vid ny art eller ny variant. Kort vibration vid ny art eller variant.
 */
export const PHOTO_MOMENT = {
  /** Hela animationen (ms) innan resultatrutan visas. */
  totalMs: 800,
  /** Blixten (ms). */
  flashMs: 140,
  /** Namnet tonas in från (ms) … */
  nameAtMs: 200,
  /** … under (ms). */
  nameFadeMs: 250,
  /** Namnet visas alltid minst så här länge (ms) från att det börjar tonas in; sparandet påverkar det inte (namnet visas före sparandet). */
  minNameMs: 600,
  /** Vibrationen vid ny art eller variant (ms). */
  vibrateMs: [40, 60, 40] as number[],
} as const;

/** När fotoögonblicket slutar (ms från avtryckaren): namnet hinner alltid visas minNameMs. Resultatrutan väntar dessutom på sparandet. */
export const momentEndsMs = (reveal: boolean) => (reveal ? Math.max(PHOTO_MOMENT.totalMs, PHOTO_MOMENT.nameAtMs + PHOTO_MOMENT.minNameMs) : PHOTO_MOMENT.totalMs);

export interface PhotoOutcome { inFrame: boolean; newSpecies: boolean; newVariant?: boolean }
export interface MomentPlan {
  /** Djuret kom med: namnet visas. */
  reveal: boolean;
  /** Tunn ljusring: ny art eller variant. */
  ring: boolean;
  /** Ljudet efter avtryckaren (högst ett): artnamnet, signaturen eller inget. */
  sound: "name" | "signature" | null;
  vibrate: boolean;
}

export function photoMoment(r: PhotoOutcome | null, mode: ModeRules, voice: boolean): MomentPlan {
  if (!r || !r.inFrame) return { reveal: false, ring: false, sound: null, vibrate: false };
  const discovery = r.newSpecies || !!r.newVariant;
  const sound = mode.speakSpeciesName && voice ? "name" : mode.discoverySignature && discovery ? "signature" : null;
  return { reveal: true, ring: discovery, sound, vibrate: discovery };
}
