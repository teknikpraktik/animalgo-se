"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Narrator, type NarratorMemory } from "@/audio/narrator";
import { VOICE_INTRO, hasVoice, speciesLine, voiceUrl, type HelpSituation } from "@/audio/voice";
import { modeOf } from "@/config/modes";
import type { SpeciesId } from "@/engine/species";
import type { Lang } from "@/i18n";
import type { Profile } from "@/storage/repo";
import { audio } from "./audio";

interface Saved { memory: NarratorMemory; introOffered?: boolean }
const key = (profileId: string) => `animal-go.voice.${profileId}`;
const load = (profileId: string): Saved => { try { return JSON.parse(localStorage.getItem(key(profileId)) ?? "") as Saved; } catch { return { memory: {} }; } };
const save = (profileId: string, s: Saved) => { try { localStorage.setItem(key(profileId), JSON.stringify(s)); } catch { /* privat läge */ } };

/**
 * Röstguidningen (plan fas 3, 1F). Bara när profilens språk har röst (`VOICE_LANGS`); annars gör den ingenting och spelet är som förut.
 * - Situationshjälp (barnläget) enligt reglerna i `audio/narrator.ts`.
 * - Artnamnet vid lyckat foto (barnläget), via fotoögonblicket.
 * - Introduktionen erbjuds en gång per profil i båda lägena.
 * Det som sägs visas också som text (`caption`), så att spelet fungerar helt utan ljud.
 */
export function useVoiceGuide(o: { profile: Profile | null; lang: Lang; walkId: string | null; caption: (text: string) => void; text: (id: string) => string }) {
  const { lang, walkId } = o;
  const profileId = o.profile?.id ?? null, kind = o.profile?.kind;
  const active = !!profileId && hasVoice(lang);
  // Profilens id, inte objektet: vyn skapar nya objekt hela tiden, och promenadens räkning får inte börja om för det.
  const narrator = useMemo(() => (active && profileId ? new Narrator(load(profileId).memory ?? {}) : null), [active, profileId]);
  useEffect(() => { narrator?.startWalk(); }, [narrator, walkId]);
  const busy = useRef(false);
  const cur = useRef({ o, narrator, active, profileId, voiceHelp: modeOf(kind ? { kind } : null).voiceHelp });
  cur.current = { o, narrator, active, profileId, voiceHelp: modeOf(kind ? { kind } : null).voiceHelp };

  const [introOffer, setIntroOffer] = useState(false);
  useEffect(() => { setIntroOffer(active && !!profileId && !load(profileId).introOffered); }, [active, profileId]);
  const skipIntro = useCallback(() => { const id = cur.current.profileId; if (!id) return; save(id, { ...load(id), introOffered: true }); setIntroOffer(false); }, []);

  /** En situation uppstod. Stabil (samma funktion hela tiden). */
  const help = useCallback((sit: HelpSituation) => {
    const c = cur.current;
    if (!c.narrator || !c.profileId || !c.voiceHelp) return;
    const line = c.narrator.event(sit, Date.now(), busy.current || audio.speaking);
    if (!line) return;
    save(c.profileId, { ...load(c.profileId), memory: c.narrator.memory });
    c.o.caption(c.o.text(`voice.${line}`));
    void audio.voice(voiceUrl(c.o.lang, line));
  }, []);

  /** Artnamnet efter ett lyckat foto (fotoögonblicket har redan bestämt att det ska sägas). */
  const speakName = useCallback((sp: SpeciesId) => {
    const c = cur.current;
    if (!c.active) return;
    c.narrator?.spoke(Date.now());
    void audio.voice(voiceUrl(c.o.lang, speciesLine(sp)));
  }, []);

  /** Introduktionen: fyra korta repliker efter varandra, med text. Blockerar inget. */
  const playIntro = useCallback(async () => {
    skipIntro();
    for (const line of VOICE_INTRO) {
      const c = cur.current;
      c.o.caption(c.o.text(`voice.${line}`));
      c.narrator?.spoke(Date.now());
      const r = await audio.voice(voiceUrl(c.o.lang, line));
      // Utan ljud: texten får stå en stund innan nästa.
      await new Promise((ok) => setTimeout(ok, r === "played" ? 400 : 3500));
      while (audio.speaking) await new Promise((ok) => setTimeout(ok, 200));
    }
  }, [skipIntro]);

  /** Rösten ger situationshjälp (barnläget med röst): då ersätter den de skrivna engångstipsen. */
  const guiding = active && modeOf(kind ? { kind } : null).voiceHelp;
  return { active, guiding, help, speakName, busy, introOffer, playIntro, skipIntro };
}
