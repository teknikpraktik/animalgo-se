import type { EngineEvent } from "@/engine/engine";
import { SPECIES, isSecret, type SpeciesId } from "@/engine/species";
import { MAMMOTH } from "@/engine/config";
import type { Habitat } from "@/geo/environment";
import { bearingDeg, haversineM, type LatLon } from "@/geo/geometry";
import { hash32 } from "@/engine/hash";
import { wrap180 } from "@/sensors/heading";
import { BACKGROUND, type SampleId } from "./samples";

/**
 * Ljudregi (spec: UX → Ljud). Ren logik: vilka ljud som spelas, inte hur. Uppspelningen (syntetiska ljud i WebAudio) ligger i synth.ts.
 * - Närhetsljud när ett djur kommer inom hörhåll, med panorering efter ungefärlig riktning; en gång per individ, nedkylning och gruppering
 *   (som i Outbreak).
 * - Frys-momentets förvarning har ett eget, tydligt ljud.
 * - Då och då ett inspelat bakgrundsläte (fågel, mus) efter miljö och dygn. Inget ambientbrus (borttaget efter fälttest 2).
 * - Djurens läten är inspelade (samples.ts); det syntetiska ljudet (`kind`) är reserven.
 */
export type SoundKind =
  | "rustle" | "twig" | "call" | "chatter" | "grunt" | "hoot" // närhet
  | "flee" | "splash" | "wings" // flykt
  | "chime" | "shutter" // belöning, kamera
  | "ambient"; // bakgrundsläte (fåglar, möss): bara inspelat

export interface SoundCue {
  kind: SoundKind;
  /** −1 vänster … 1 höger */ pan: number;
  /** 0–1 */ gain: number;
  species?: SpeciesId;
  /** Inspelat läte som spelas i stället för det syntetiska ljudet (`kind` är reserven). */
  sample?: SampleId;
}
export type Ambience = "forest" | "water" | "urban" | "open" | "none";

export const AUDIO = {
  /** Djuret låter när man närmar sig det inom så här många meter (fälttest 2: "när man är 50–100 m därifrån låter djuret"). */
  hearM: 100,
  /** ... en gång per närmande: går man längre bort än hearM × detta och kommer tillbaka låter det igen. */
  rearmFactor: 1.5,
  /** Minst så här lång tid (ms) mellan två djurläten, så att de inte låter i mun på varandra; det som väntar spelas efteråt. */
  cooldownMs: 8000,
  /** Vattnet hörs inom så här många meter. */
  waterM: 60,
  /** Bakgrundsläten (fåglar, möss): ett läte med så här långt mellanrum (ms), slumpat i intervallet. Svag volym. 10 × glesare efter fälttest 2. */
  backgroundMs: [120_000, 350_000] as [number, number],
  backgroundGain: [0.18, 0.4] as [number, number],
} as const;

/**
 * Läte i kameran (plan fas 3, 1C): inte varje gång ett djur kommer i bild. Chansen beror på art och situation (lugnt eller vaksamt);
 * arter som sällan låter när de blir iakttagna (t.ex. lodjur, utter, igelkott) är tysta. Utfallet är bestämt per individ och situation,
 * så samma möte låter likadant om man öppnar kameran igen.
 */
export const CAMERA_CALL: Partial<Record<SpeciesId, { calm: number; alert: number }>> = {
  roe_deer: { calm: 0, alert: 0.6 }, squirrel: { calm: 0.3, alert: 0.6 }, red_fox: { calm: 0, alert: 0.3 },
  capercaillie: { calm: 0.25, alert: 0.4 }, reindeer: { calm: 0.2, alert: 0.3 }, white_tailed_eagle: { calm: 0.2, alert: 0.3 },
  wild_boar: { calm: 0.3, alert: 0.4 }, moose: { calm: 0, alert: 0.15 }, cat: { calm: 0.25, alert: 0.35 }, red_deer: { calm: 0, alert: 0.2 }, beaver: { calm: 0, alert: 0.3 },
};
export const CAMERA_AUDIO = {
  /** Ett lugnt djur ska ha varit i bild så här länge (ms) innan det kan låta. */
  inFrameMs: 1200,
  /** Minst så här lång tid (ms) sedan förra djurlätet. */
  quietMs: 20_000,
} as const;
export const cameraCallChance = (species: SpeciesId, situation: "calm" | "alert") => CAMERA_CALL[species]?.[situation] ?? 0;
/** Låter individen i den här situationen? Bestämt (samma svar varje gång). */
export const cameraCallRoll = (id: string, situation: "calm" | "alert", chance: number) => chance > 0 && hash32("camcall", id, situation) / 2 ** 32 < chance;

/** Närhetsljud per art: varningsläte för rådjur (skall), skrik för räv, kvitter för ekorre, grymtning för vildsvin, annars prassel/kvist. */
const PROXIMITY: Partial<Record<SpeciesId, SoundKind>> = {
  mammoth: "grunt", roe_deer: "call", red_fox: "call", squirrel: "chatter", wild_boar: "grunt", capercaillie: "hoot", white_tailed_eagle: "hoot", moose: "twig", brown_bear: "twig", reindeer: "grunt", cat: "call", red_deer: "call",
};

/** Panorering ur djurets bäring relativt den riktning spelaren tittar (null = okänd riktning: mitten). */
export function panFor(player: LatLon, animal: LatLon, headingDeg: number | null): number {
  if (headingDeg == null) return 0;
  return Math.sin((wrap180(bearingDeg(player, animal) - headingDeg) * Math.PI) / 180);
}

/** Starkare nära, svagt vid hörhållets gräns. */
export const gainFor = (distM: number, hearM: number = AUDIO.hearM) => Math.max(hearM > AUDIO.hearM ? 0.06 : 0.15, Math.min(1, 1 - distM / (hearM * 1.15)));
/** Hörhåll per art: mammuten hörs på MAMMOTH.soundM (400 m), övriga på AUDIO.hearM (100 m). */
export const hearFor = (sp: SpeciesId): number => (isSecret(sp) ? MAMMOTH.soundM : AUDIO.hearM);
/** Mammuten låter igen så här ofta medan man är inom hörhåll (den bor kvar och går inte undan). */
export const SECRET_REPEAT_MS = 90_000;

export interface HeardAnimal { id: string; species: SpeciesId; pos: LatLon; gone?: boolean }

export class SoundDirector {
  /** Individ → när den senast hördes (ms). */
  private heard = new Map<string, number>();
  private nextBackgroundMs: number | null = null;
  private rng = 0x2f6b1d;
  private rand(): number { this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0; return this.rng / 2 ** 32; }
  private lastProximityMs = -Infinity;
  private waiting: { id: string; cue: SoundCue }[] = [];
  /** När ett djur senast lät (närhet, flykt, stopp eller i kameran). */
  private lastAnimalMs = -Infinity;
  /** Kamerasessionen: individer som redan lät i kameran, och situationer som redan avgjorts. */
  private camCalled = new Set<string>();
  private camRolled = new Set<string>();

  /** Ett steg: djuren som finns (även de som inte syns än) och motorns händelser. Returnerar ljud att spela nu. */
  update(o: { tMs: number; player: LatLon | null; headingDeg: number | null; animals: HeardAnimal[]; events: EngineEvent[]; ambience?: Ambience; night?: boolean }): SoundCue[] {
    const out: SoundCue[] = [];
    const { player } = o;
    const pos = new Map(o.animals.map((a) => [a.id, a]));
    const at = (id: string) => pos.get(id)?.pos ?? null;
    // Händelser: flykt, dykning, inflyttning. De är viktiga och hörs alltid (ingen nedkylning).
    for (const e of o.events) {
      const p = at(e.id), pan = player && p ? panFor(player, p, o.headingDeg) : 0, g = player && p ? gainFor(haversineM(player, p)) : 0.6;
      if (e.type === "flee") {
        const sp = pos.get(e.id)?.species;
        const esc = sp ? SPECIES[sp].escape : "run";
        out.push({ kind: esc === "fly" ? "wings" : "flee", pan, gain: g, ...(sp ? { species: sp } : {}) });
      }
      if (e.type === "gone" && e.reason === "dove") out.push({ kind: "splash", pan, gain: g });
      if (e.type === "appear" && e.via === "moved_in") out.push({ kind: "chime", pan: 0, gain: 0.7 });
      if (e.type === "appear") this.heard.delete(e.id); // ett nytt djur ska höras när det kommer inom hörhåll
      // Ett djur som stannar efter en flykt låter: man hör var det tog vägen.
      if (e.type === "halt") { const sp = pos.get(e.id)?.species; if (sp) out.push({ kind: PROXIMITY[sp] ?? "rustle", pan, gain: g, species: sp, sample: sp }); }
    }
    // Närhet: ett djur låter när man närmar sig det (inom hearM), en gång per närmande.
    if (player) {
      for (const a of o.animals) {
        if (a.gone) continue;
        const d = haversineM(player, a.pos), hearM = hearFor(a.species);
        if (d > hearM * AUDIO.rearmFactor) { this.heard.delete(a.id); continue; }
        const last = this.heard.get(a.id);
        if (isSecret(a.species) && last != null && o.tMs - last >= SECRET_REPEAT_MS) this.heard.delete(a.id);
        if (d > hearM || this.heard.has(a.id)) continue;
        this.heard.set(a.id, o.tMs);
        const cue: SoundCue = { kind: PROXIMITY[a.species] ?? (a.id.charCodeAt(a.id.length - 1) % 2 ? "rustle" : "twig"), pan: panFor(player, a.pos, o.headingDeg), gain: gainFor(d, hearM), species: a.species, sample: a.species };
        this.waiting.push({ id: a.id, cue });
      }
    }
    // Ett djurläte i taget; de som väntar spelas efter nedkylningen (inget djur som man närmar sig blir tyst).
    if (this.waiting.length && o.tMs - this.lastProximityMs >= AUDIO.cooldownMs) {
      out.push(this.waiting.shift()!.cue);
      this.lastProximityMs = o.tMs;
    }
    // Bakgrund: en fågel eller en mus då och då, efter miljö och dygn. Inte samtidigt som ett djurläte.
    if (o.ambience && o.ambience !== "none") {
      const [b0, b1] = AUDIO.backgroundMs;
      this.nextBackgroundMs ??= o.tMs + b0 / 2 + (b1 - b0) * this.rand() / 2;
      if (o.tMs >= this.nextBackgroundMs) {
        this.nextBackgroundMs = o.tMs + b0 + (b1 - b0) * this.rand();
        if (!out.length) {
          const pool = BACKGROUND[o.ambience][o.night ? "night" : "day"];
          const [g0, g1] = AUDIO.backgroundGain;
          out.push({ kind: "ambient", sample: pool[Math.floor(this.rand() * pool.length)], pan: this.rand() * 1.6 - 0.8, gain: g0 + (g1 - g0) * this.rand() });
        }
      }
    }
    if (out.some((c) => c.species)) this.lastAnimalMs = o.tMs;
    return out;
  }

  /** Kameran öppnas för ett djur: en ny kamerasession. */
  cameraOpened(): void { this.camCalled.clear(); this.camRolled.clear(); }

  /**
   * Läte i kameran. Ett lugnt djur kan låta när det varit i bild en stund, ett vaksamt när det blir vaksamt i bild. Högst en gång per
   * individ och kamerasession, inte nära ett annat djurläte och inte medan rösten talar (`quiet`). Returnerar ljudet att spela, eller null.
   */
  cameraCall(o: { tMs: number; id: string; species: SpeciesId; state: string; inFrameMs: number; quiet?: boolean }): SoundCue | null {
    if (o.inFrameMs <= 0 || this.camCalled.has(o.id) || o.quiet) return null;
    const situation = o.state === "alert" ? "alert" : o.state === "rest" || o.state === "graze" || o.state === "wander" ? "calm" : null;
    if (!situation || (situation === "calm" && o.inFrameMs < CAMERA_AUDIO.inFrameMs)) return null;
    if (o.tMs - this.lastAnimalMs < CAMERA_AUDIO.quietMs) return null;
    const key = `${o.id}|${situation}`;
    if (this.camRolled.has(key)) return null;
    this.camRolled.add(key);
    if (!cameraCallRoll(o.id, situation, cameraCallChance(o.species, situation))) return null;
    this.camCalled.add(o.id);
    this.lastAnimalMs = o.tMs;
    return { kind: PROXIMITY[o.species] ?? "rustle", pan: 0, gain: 0.8, species: o.species, sample: o.species };
  }

  reset(): void { this.heard.clear(); this.waiting = []; this.lastProximityMs = -Infinity; this.lastAnimalMs = -Infinity; this.nextBackgroundMs = null; this.cameraOpened(); }
}

/** Ambient efter miljön: vatten nära går före, sedan skog/park, bebyggelse, öppet. */
export function ambienceFor(habitat: Habitat, waterDistM: number): Ambience {
  if (waterDistM <= AUDIO.waterM) return "water";
  if (habitat === "forest" || habitat === "wetland" || habitat === "park") return "forest";
  if (habitat === "urban") return "urban";
  return "open";
}
