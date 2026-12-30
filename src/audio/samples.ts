import { MEDIA_NAME, type SpeciesId } from "@/engine/species";
import type { Ambience } from "./director";

/**
 * Inspelade läten (public/sounds/*.mp3), skapade med ElevenLabs ljudeffekter (fälttest 2: "djurläten, olika fågelkvitter, rådjur, möss").
 * Varje art har ett eget läte med samma namn som arten. Övriga läten är bakgrund: fåglar och möss som hörs då och då under promenaden.
 * Filerna är mono, 64 kbit/s, högst 8 s. Saknas en fil (eller är ljudet inte inläst än) spelas det syntetiska ljudet i stället.
 */
export const BACKGROUND_SAMPLES = ["chaffinch", "great_tit", "robin", "blackbird", "woodpecker", "cuckoo", "crow", "mouse", "owl"] as const;
export type BackgroundSample = (typeof BACKGROUND_SAMPLES)[number];
export type SampleId = SpeciesId | BackgroundSample;

export const sampleUrl = (id: SampleId) => `/sounds/${MEDIA_NAME[id as SpeciesId] ?? id}.mp3`;

/** Bakgrundsläten per miljö, dag och natt. Vatten och öppet landskap har färre fåglar; natten har uggla och möss. */
export const BACKGROUND: Record<Exclude<Ambience, "none">, { day: BackgroundSample[]; night: BackgroundSample[] }> = {
  forest: { day: ["chaffinch", "great_tit", "robin", "blackbird", "woodpecker", "cuckoo", "chaffinch", "great_tit", "mouse"], night: ["owl", "mouse", "owl"] },
  urban: { day: ["blackbird", "great_tit", "crow", "robin"], night: ["owl", "blackbird"] },
  open: { day: ["crow", "cuckoo", "chaffinch", "mouse"], night: ["owl", "mouse"] },
  water: { day: ["crow", "blackbird", "chaffinch"], night: ["owl"] },
};

/**
 * Fiskets ljudeffekter (fiskeuppgraderingen 2026-12-27), skapade en gång med ElevenLabs ljudeffekter efter `scripts/fishing-sfx/prompts.tsv`
 * och efterbehandlade med `scripts/fishing-sfx/process.py` (mono, trimmad tystnad, korta toningar, försiktig nivå). De ligger i
 * public/sounds/fishing/ och cachas av service workern som andra ljud; under spelet hämtas inget från nätet.
 */
/** AR-fångsten (2026-12-27): fisken i håven (net), vattenrörelse i håven (water) och fisken som simmar iväg (release). */
export const FISH_SFX = ["cast", "landing", "bite", "hooked", "reel-click", "drag-creak", "surface", "snap", "net", "water", "release"] as const;
export type FishSfx = (typeof FISH_SFX)[number];
export const fishSfxUrl = (id: FishSfx) => `/sounds/fishing/${id}.mp3`;
/** Slirbromsens knarr (Per 2026-12-30: det gamla metalljudet var jobbigt), gjort med `scripts/fishing-sfx/creak.py`. Loopen: filen har 0,15 s marginal på båda sidor (MP3:ns avkodarfördröjning); loopen går mellan de här punkterna (s). */
export const DRAG_LOOP = { start: 0.15, end: 2.28 } as const;
