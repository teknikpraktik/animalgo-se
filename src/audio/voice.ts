import type { Lang } from "@/i18n";
import { ALL_SPECIES, SECRET_SPECIES, mediaName, type SpeciesId } from "@/engine/species";

/**
 * Röstens repliker (plan fas 3, del 1F). Filerna skapas i förväg (ElevenLabs) och ligger i `public/voice/<språk>/<id>.mp3`: inga anrop
 * under spelandet. Tre slags repliker: introduktionen (spelas bara när spelaren väljer den), situationshjälp (barnläget, sparsamt) och
 * artnamn (barnläget, vid varje lyckat foto). En situation kan ha flera varianter, så att rösten inte låter likadant varje gång.
 */
export const VOICE_INTRO = ["intro_1", "intro_2", "intro_4"] as const;

export type HelpSituation = "trail" | "animal" | "alert" | "flee" | "camera_ready" | "out_of_frame" | "camera_lost" | "missed";
export const VOICE_HELP: Record<HelpSituation, readonly string[]> = {
  trail: ["help_trail_1"],
  // Nya id:n sedan smygandet togs bort (2026-12-24), så att gamla cachade filer ("Smyg närmare") aldrig spelas.
  animal: ["help_animal_3", "help_animal_4"],
  alert: ["help_alert_2"],
  flee: ["help_flee_1", "help_flee_2"],
  camera_ready: ["help_camera_ready_1", "help_camera_ready_2"],
  out_of_frame: ["help_out_of_frame_1"],
  camera_lost: ["help_camera_lost_1"],
  missed: ["help_missed_1"],
};

export const speciesLine = (sp: SpeciesId) => `name_${mediaName(sp)}`;
/** Artens två fakta i Mina djur, upplästa (2026-12-25). */
export const factLine = (sp: SpeciesId) => `fact_${mediaName(sp)}`;

/** Alla repliker som ska finnas som filer för ett språk med röst. */
export function allVoiceLines(): string[] {
  return [...VOICE_INTRO, ...Object.values(VOICE_HELP).flat(), ...[...ALL_SPECIES, ...SECRET_SPECIES].flatMap((sp) => [speciesLine(sp), factLine(sp)])];
}

/**
 * Språk vars röstfiler finns. Ett språk läggs till här först när alla dess filer har godkänts och lagts in (testet `voice.test.ts`
 * kräver det). Profiler med ett språk som inte finns här spelar utan röst, som tidigare.
 */
export const VOICE_LANGS: readonly Lang[] = ["sv", "en"];

export const hasVoice = (lang: Lang) => VOICE_LANGS.includes(lang);
export const voiceUrl = (lang: Lang, id: string) => `/voice/${lang}/${id}.mp3`;
