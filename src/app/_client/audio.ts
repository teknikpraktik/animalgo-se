// Mönster från teknikpraktik/solosurvival@033a121 src/app/_client/audio.ts och src/audio/cue-player.ts (kategori B): ett AudioContext för
// hela appen, väckning efter iOS-avbrott, upplåsning i en användargest, ljud av/på sparat lokalt. Ljuden är nya (syntetiska).
"use client";

import type { SoundCue } from "@/audio/director";
import { playCue } from "@/audio/synth";
import { BACKGROUND_SAMPLES, DRAG_LOOP, FISH_SFX, fishSfxUrl, sampleUrl, type FishSfx, type SampleId } from "@/audio/samples";
import { LAND_SPECIES, isSecret } from "@/engine/species";

const KEY = "animal-go.sound";

export function soundEnabled(): boolean { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } }

/** Appens ljud. Skapas en gång (modulnivå). */
class AudioPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Djurläten och effekter går via `fx`, som sänks medan rösten talar (plan fas 3, 1F). */
  private fx: GainNode | null = null;
  /** Röstrepliker: avkodade buffertar per URL. */
  private voices = new Map<string, AudioBuffer>();
  private voiceEndsAt = 0;
  private listeners = new Set<() => void>();
  /** Inspelade läten: avkodade buffertar, och de som håller på att laddas. */
  private samples = new Map<SampleId, AudioBuffer>();
  private loading = new Set<SampleId>();
  /** Fiskets ljudeffekter (läses in när fiskevyn öppnas) och slingorna som spelar just nu. */
  private fish = new Map<FishSfx, AudioBuffer>();
  private fishLoading = new Set<FishSfx>();
  private loops = new Set<{ stop(): void }>();

  get enabled(): boolean { return soundEnabled(); }
  setEnabled(on: boolean): void {
    try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* privat läge */ }
    if (on) this.unlock();
    this.listeners.forEach((f) => f());
  }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };

  /** Anropas i en användargest (Starta promenad, tryck på kartan): skapar och väcker ljudet. */
  unlock(): void {
    if (typeof window === "undefined" || !this.enabled) return;
    try {
      // iOS 17+: "ambient" följer telefonens tysta läge (spec: Ljud följer telefonens tyst-läge) och blandas med annan musik.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = "ambient";
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC({ latencyHint: "playback" });
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.8;
        this.master.connect(this.ctx.destination);
        this.fx = this.ctx.createGain();
        this.fx.connect(this.master);
      }
      void this.ctx.resume().catch(() => undefined);
      this.preload();
    } catch { /* inget ljud */ }
  }

  /** Sidan döljs: allt ljud vilar (batteri). */
  setHidden(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend().catch(() => undefined); else void this.ctx.resume().catch(() => undefined);
  }

  /** Fiskevyn öppnas (och vid upplåsning): läser in fiskets ljud en gång. */
  preloadFishing(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const id of FISH_SFX) {
      if (this.fish.has(id) || this.fishLoading.has(id)) continue;
      this.fishLoading.add(id);
      void fetch(fishSfxUrl(id)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => new Promise<AudioBuffer>((ok, fail) => { void ctx.decodeAudioData(data, ok, fail)?.catch?.(fail); }))
        .then((b) => { this.fish.set(id, b); }).catch(() => undefined).finally(() => this.fishLoading.delete(id));
    }
  }
  private fishReady(): AudioContext | null {
    if (!this.enabled || !this.ctx || !this.fx || this.ctx.state !== "running") { if (this.enabled && this.ctx) void this.ctx.resume().catch(() => undefined); return null; }
    return this.ctx;
  }
  /** Spelar en av fiskets ljudeffekter. Falskt om ljudet är av, låst eller inte inläst än (då kan vyn välja det syntetiska ljudet). */
  fishSfx(id: FishSfx, gain = 1, rate = 1): boolean {
    const ctx = this.fishReady(), buf = this.fish.get(id);
    if (!ctx || !buf) return false;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; src.playbackRate.value = rate; g.gain.value = gain;
    src.connect(g).connect(this.fx!);
    src.start(ctx.currentTime + 0.005);
    return true;
  }
  /**
   * Slirbromsens slinga: startar tyst; `set` tonar mjukt till en ny nivå och hastighet, `stop` tonar ut och stoppar. Null om ljudet är av,
   * låst eller inte inläst. Alla slingor stoppas med `stopLoops` (fiskevyn stängs eller döljs).
   */
  fishLoop(id: FishSfx): { set(gain: number, rate?: number): void; stop(): void } | null {
    const ctx = this.fishReady(), buf = this.fish.get(id);
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; src.loop = true;
    if (id === "drag-creak") { src.loopStart = DRAG_LOOP.start; src.loopEnd = Math.min(buf.duration, DRAG_LOOP.end); }
    g.gain.value = 0;
    src.connect(g).connect(this.fx!);
    src.start(ctx.currentTime + 0.005, id === "drag-creak" ? DRAG_LOOP.start : 0);
    let alive = true;
    const h = {
      set: (gain: number, rate = 1) => {
        if (!alive) return;
        g.gain.setTargetAtTime(Math.max(0, gain), ctx.currentTime, 0.06);
        src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
      },
      stop: () => {
        if (!alive) return;
        alive = false; this.loops.delete(h);
        g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        try { src.stop(ctx.currentTime + 0.3); } catch { /* redan stoppad */ }
      },
    };
    this.loops.add(h);
    return h;
  }
  stopLoops(): void { for (const l of [...this.loops]) l.stop(); }

  /** Läser in alla inspelade läten (cirka 1,2 MB) i bakgrunden; service workern cachar filerna. */
  private preload(): void {
    for (const id of [...LAND_SPECIES, ...BACKGROUND_SAMPLES] as SampleId[]) void this.load(id);
  }
  private async load(id: SampleId): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.samples.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    try {
      const r = await fetch(sampleUrl(id));
      if (!r.ok) return;
      const data = await r.arrayBuffer();
      const buf = await new Promise<AudioBuffer>((ok, fail) => { void ctx.decodeAudioData(data, ok, fail)?.catch?.(fail); });
      this.samples.set(id, buf);
    } catch { /* reserven (syntetiskt ljud) används */ } finally { this.loading.delete(id); }
  }
  private playSample(buf: AudioBuffer, pan: number, gain: number): void {
    const ctx = this.ctx!, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = gain;
    src.connect(g);
    if (typeof ctx.createStereoPanner === "function") { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p).connect(this.fx!); } else g.connect(this.fx!);
    src.start(ctx.currentTime + 0.02);
  }

  play(c: SoundCue): "played" | "muted" | "locked" {
    if (!this.enabled) return "muted";
    if (!this.ctx || !this.master || this.ctx.state !== "running") { if (this.ctx) void this.ctx.resume().catch(() => undefined); return "locked"; }
    const buf = c.sample ? this.samples.get(c.sample) : undefined;
    if (buf) this.playSample(buf, c.pan, c.gain);
    // Det hemliga djurets läte läses in först när det har flyttat in och hörs (inte i förväg); det spelas när filen är inläst.
    else if (c.species && isSecret(c.species) && c.sample) void this.load(c.sample).then(() => { const b2 = this.samples.get(c.sample!); if (b2) this.playSample(b2, c.pan, c.gain); else if (this.ctx) playCue(this.ctx, this.fx ?? this.master!, c); });
    else { if (c.sample) void this.load(c.sample); playCue(this.ctx, this.fx ?? this.master, c); }
    return "played";
  }

  /** Talar rösten just nu? */
  get speaking(): boolean { return !!this.ctx && this.ctx.currentTime < this.voiceEndsAt; }

  /**
   * En röstreplik (förinspelad fil). Följer ljudinställningen och telefonens tysta läge som övriga ljud. Djurläten sänks medan rösten
   * talar. Ingen kö: talar rösten redan blir det inget. Resultatet säger om repliken hördes (textningen visas oavsett).
   */
  async voice(url: string): Promise<"played" | "muted" | "locked" | "busy" | "failed"> {
    if (!this.enabled) return "muted";
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.fx || ctx.state !== "running") { if (ctx) void ctx.resume().catch(() => undefined); return "locked"; }
    if (this.speaking) return "busy";
    let buf = this.voices.get(url);
    if (!buf) {
      try {
        const r = await fetch(url);
        if (!r.ok) return "failed";
        const data = await r.arrayBuffer();
        buf = await new Promise<AudioBuffer>((ok, fail) => { void ctx.decodeAudioData(data, ok, fail)?.catch?.(fail); });
        this.voices.set(url, buf);
      } catch { return "failed"; }
    }
    if (this.speaking) return "busy";
    const t0 = ctx.currentTime + 0.05, t1 = t0 + buf.duration;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.master);
    src.start(t0);
    this.voiceEndsAt = t1;
    const g = this.fx.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(0.3, t0);
    g.setValueAtTime(0.3, t1);
    g.linearRampToValueAtTime(1, t1 + 0.4);
    return "played";
  }
}

export const audio = new AudioPlayer();
