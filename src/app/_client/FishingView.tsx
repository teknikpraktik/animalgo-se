"use client";

import { useEffect, useRef, useState } from "react";
import { CrankMeter, FISH_GAME, FISH_RULES, fishDone, fishInput, fishStep, initialFish, type FishPhase, type FishRules, type FishState } from "@/play/fishingGame";
import { wrap180 } from "@/sensors/heading";
import { drawWeightG, formatWeight, sizeFactor, type CatchRecordOutcome } from "@/engine/fishWeight";
import { FISH_BITE, pickFish } from "@/engine/fishing";
import { isSecret, type SpeciesId } from "@/engine/species";
import type { Discovery } from "@/engine/collection";
import { NOUNS } from "@/i18n/nouns";
import { audio } from "./audio";
import { cameraErrorKind, openRearCamera, stopStream } from "./camera";
import { useLang, useT } from "./i18n";
import { FishingScene } from "./fishingScene";
import { useFishSensor } from "./fishingSensor";

/** Fiskeplatsen vyn öppnas för: avståndet till vattnet, bäringen dit och nivån (engine/fishing.ts). */
export interface FishingTarget { distM: number; bearingDeg: number; tier: 1 | 2 | 3; water: "lake" | "river" | "sea" }

/** Vad fångsten betydde för samlingen (sessionen sparar den). */
export interface CatchResult { discovery: Discovery; speciesIndividuals: number; record?: CatchRecordOutcome }

/** Kastet tillåts bara åt vattnet: telefonen får peka högst så här mycket vid sidan av (med kompass). */
const AIM_TOLERANCE_DEG = 60;

/** Spänningsmätarens skala: mätaren går till 1,2, och risken (linan börjar slitas) börjar vid 1. */
const TENSION_MAX = 1.2;
/** Ett tryck kortare än så här är ett vanligt kast; längre laddar kastet (FISH_GAME.chargeMs till fullt). */
const TAP_MS = 180;
/** Vevens klick: ett per åttondels varv, högst ett per 55 ms. */
const CLICK_DEG = 45, CLICK_MIN_MS = 55;

/** Fiskets bilder (public/fishing/): flötet ritas i canvasen och läses in en gång; rullen och veven är egna bilder (egna gradient-id). */
let floatImg: HTMLImageElement | null = null;
function floatImage(): HTMLImageElement {
  if (!floatImg) { floatImg = new Image(); floatImg.decoding = "async"; floatImg.src = "/fishing/float.svg"; }
  return floatImg;
}

/**
 * Fiskevyn (fiske steg 2) som ett överlägg, som kameran: kamerabilden i bakgrunden (eller vatten om kameran saknas), tryck på vattnet för
 * att kasta, tryck när flötet dras ner, veva in med veven och håll spänningen under gränsen. Fångst och släpp: fångstbilden (kamerabilden
 * med fisken) sparas och fisken räknas i samlingen (steg 3), sedan släpps den tillbaka.
 *
 * Fiskeuppgraderingen (2026-12-27, CLAUDE-FISKE.md): spö, lina, flöte och vattnets rörelser ritas i en canvas (fishingScene.ts) ovanpå
 * kamerabilden; rullen och veven är SVG-bilderna. Spelets klocka och canvasen går i samma requestAnimationFrame, och React ritar om bara när
 * något som syns i gränssnittet ändras (fas, meter lina, råd), inte varje bildruta.
 */
export function FishingView(props: {
  target: FishingTarget;
  child: boolean;
  /** Korta förklaringar som text (vuxenläget; barnen läser oftast inte). */
  textHelp: boolean;
  /** Telefonens kurs (kompass), eller null. Utan kurs kan man kasta åt alla håll. */
  getHeading: () => number | null;
  onClose: () => void;
  onLog?: (event: string, data?: Record<string, unknown>) => void;
  /** Slumpen (testsidan och e2e: fast värde). */
  rand?: () => number;
  /** Lottar fisken vid kastet (sessionen vet reservatsnivån). Saknas: efter vattnet, utan reservat. */
  pickSpecies?: () => SpeciesId;
  /** Fiskens bild (manifestet). */
  fishImage: (sp: SpeciesId) => string | undefined;
  /** Sparar fångsten. Saknas (testsidan): inget sparas. */
  onCatch?: (sp: SpeciesId, shot: { blob: Blob; width: number; height: number }, weightG: number) => Promise<CatchResult | null>;
  /** Testsidan: väljer vikten (g) i stället för att lotta den. */
  pickWeight?: (sp: SpeciesId) => number;
  /** Fisken är i land (barnläget: artnamnet läses upp). */
  onLanded?: (sp: SpeciesId) => void;
  /** Testläge: spelet börjar i det här tillståndet (testsidan, `fishingScenarios.ts`). */
  initial?: FishState;
}) {
  const t = useT();
  const { lang } = useLang();
  const rules: FishRules = props.child ? FISH_RULES.child : FISH_RULES.adult;
  const rand = props.rand ?? Math.random;
  /** Spelets tillstånd: ägs av klockan (ref), inte av React. `ui` är det lilla som gränssnittet visar. */
  const sRef = useRef<FishState>(props.initial ?? initialFish());
  const [ui, setUi] = useState(() => uiOf(sRef.current, null));
  const uiRef = useRef(ui);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<FishingScene | null>(null);
  const [camOk, setCamOk] = useState<boolean | null>(null);
  const crank = useRef(new CrankMeter());
  const crankEl = useRef<HTMLDivElement>(null);
  const crankLayer = useRef<HTMLDivElement>(null);
  const spool = useRef<HTMLImageElement>(null);
  const tensionMark = useRef<HTMLElement>(null);
  const floatMark = useRef<HTMLSpanElement>(null);
  const [turn, setTurn] = useState<"left" | "right" | null>(null);
  const logRef = useRef(props.onLog);
  logRef.current = props.onLog;
  const propsRef = useRef(props);
  propsRef.current = props;
  /** Fisken på kroken (lottas vid kastet, visas först när den är i land). */
  const species = useRef<SpeciesId | null>(props.initial ? (props.pickSpecies?.() ?? "perch") : null);
  /** Fiskens vikt (g): lottas med arten vid kastet, ändras inte under kampen och visas först när fisken är i land. */
  const weight = useRef<number | null>(null);
  if (weight.current === null && species.current) weight.current = props.pickWeight?.(species.current) ?? drawWeightG(species.current);
  const [caught, setCaught] = useState<{ species: SpeciesId; weightG: number; result: CatchResult | null | undefined } | null>(null);
  /** Långtrycket vid kastet: var och när fingret trycktes ner (ett finger i taget). */
  const press = useRef<{ id: number; x: number; y: number; t0: number } | null>(null);
  /** Veven: fingret som håller den, senaste vinkeln och klickens räknare. */
  const grip = useRef<{ id: number; deg: number | null; acc: number; lastClick: number } | null>(null);
  const sensor = useFishSensor();
  const sensorRef = useRef(sensor);
  sensorRef.current = sensor;

  // Kamerabilden. Utan kamera (nekad, saknas) visas en vattenyta i stället: fisket fungerar ändå.
  useEffect(() => {
    let stream: MediaStream | null = null, dead = false;
    openRearCamera().then((st) => {
      if (dead) { stopStream(st); return; }
      stream = st;
      if (video.current) { video.current.srcObject = st; void video.current.play().catch(() => undefined); }
      setCamOk(true);
    }).catch((e) => { setCamOk(false); logRef.current?.("fishing_camera", { error: cameraErrorKind(e) }); });
    return () => { dead = true; stopStream(stream); };
  }, []);

  // Fasbyten: ljud, vibration, ritlagrets effekter, fångsten och loggen. Anropas en gång per byte (från klockan eller en gest).
  const onPhase = useRef((from: FishPhase, s: FishState) => {
    const sc = scene.current;
    if (s.phase === "flight") { audio.fishSfx("cast", 0.8); sc?.event("cast", s); }
    if (s.phase === "float" && from === "flight") { if (!audio.fishSfx("landing", 0.7)) audio.play({ kind: "splash", pan: 0, gain: 0.35 }); sc?.event("landing", s); }
    if (s.phase === "bite") {
      if (!audio.fishSfx("hooked", 0.85)) audio.play({ kind: "splash", pan: 0, gain: 0.55 });
      sc?.event("bite", s);
      buzz([60, 40, 120]);
    }
    if (s.phase === "fight") { buzz(30); }
    if (s.phase === "snapped") { if (!audio.fishSfx("snap", 0.9)) audio.play({ kind: "twig", pan: 0, gain: 0.9 }); sc?.event("snap", s); buzz(250); }
    if (s.phase === "missed") sc?.event("missed", s);
    if (s.phase === "landed" && species.current) {
      const sp = species.current;
      if (!audio.fishSfx("surface", 0.8)) audio.play({ kind: "splash", pan: 0, gain: 0.8 });
      audio.play({ kind: "chime", pan: 0, gain: 0.6 });
      propsRef.current.onLanded?.(sp);
      const g = weight.current ?? drawWeightG(sp);
      setCaught({ species: sp, weightG: g, result: undefined });
      // Fångstbilden: kamerabilden (eller vattnet) med fisken, och den sparas i samlingen med vikten. En gång per fångst.
      void catchPhoto(video.current, propsRef.current.fishImage(sp)).then(async (shot) => {
        const r = propsRef.current.onCatch && shot ? await propsRef.current.onCatch(sp, shot, g) : null;
        setCaught((c) => (c && c.species === sp ? { ...c, result: r } : c));
        // Nytt personbästa: en andra, ljusare klang (följer ljudinställningen som alla ljud).
        if (r?.record?.kind === "record") audio.play({ kind: "chime", pan: 0, gain: 0.8 });
      });
    }
    if (fishDone(s.phase)) audio.stopLoops();
    logRef.current?.(`fishing_${s.phase}`, { castM: Math.round(s.castM), lineM: Math.round(s.lineM), ...(s.phase === "landed" && species.current ? { species: species.current } : {}) });
  });

  /** Byter spelets tillstånd: fasbyte → händelser; gränssnittet ritas om bara när det som syns ändras. */
  const advice = useRef<{ kind: Advice; since: number }>({ kind: null, since: 0 });
  const commit = useRef((next: FishState) => {
    const prev = sRef.current;
    sRef.current = next;
    if (next.phase !== prev.phase) onPhase.current(prev.phase, next);
    const u = uiOf(next, advice.current.kind);
    const o = uiRef.current;
    if (u.phase !== o.phase || u.lineM !== o.lineM || u.zone !== o.zone || u.advice !== o.advice) { uiRef.current = u; setUi(u); }
  });

  // Testläget börjar i en fas: dess händelser körs som vid ett vanligt byte (t.ex. fångsten i "landed").
  useEffect(() => {
    if (props.initial && props.initial.phase !== "aim") onPhase.current("aim", props.initial);
    audio.preloadFishing();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Spelets klocka och canvasen: samma bildruta. dt begränsas till 100 ms (efter en paus hoppar spelet inte).
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const sc = new FishingScene(cv, floatImage());
    scene.current = sc;
    sc.resize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => sc.resize()) : null;
    ro?.observe(cv);
    let raf = 0, last = performance.now(), drag: ReturnType<typeof audio.fishLoop> = null, dragTry = 0, spin = 0, lastSurface = sRef.current.surfaceN, lastMark = "";
    const loop = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last));
      last = now;
      const tps = crank.current.turnsPerS(now);
      const prev = sRef.current;
      const next = fishStep(prev, dt, tps, rules, rand);
      // Råd (vuxenläget): "Veva lugnare" när spänningen närmar sig gränsen, "Ta in slack" när fisken simmar mot en och man inte vevar.
      if (propsRef.current.textHelp && next.phase === "fight") {
        const want: Advice = next.tension > 0.95 ? "slow" : next.mode === "toward" && tps < 0.3 && next.tension < 0.35 ? "slack" : null;
        if (want !== advice.current.kind && (want || now - advice.current.since > 900)) advice.current = { kind: want, since: now };
      } else advice.current = { kind: null, since: now };
      if (next !== prev || uiRef.current.advice !== advice.current.kind) commit.current(next);
      const s = sRef.current;
      // Fisken bryter ytan: stänk och ljud.
      if (s.surfaceN !== lastSurface) { lastSurface = s.surfaceN; sc.event("surface", s); audio.fishSfx("surface", 0.6); }
      // Slirbromsen hörs bara när linan faktiskt matas ut under drillningen.
      if (s.phase === "fight") {
        if (!drag && now > dragTry) { drag = audio.fishLoop("drag"); dragTry = now + 500; }
        const out = s.lineOutMps;
        drag?.set(out > 0.05 ? Math.min(0.55, 0.22 + out * 0.18) : 0, 0.85 + Math.min(0.4, out * 0.2));
        // Spolen snurrar när fisken tar lina, utan att veven rör sig.
        if (out > 0.05 && spool.current) { spin = (spin + out * dt * 0.36) % 360; spool.current.style.transform = `rotate(${(-spin).toFixed(1)}deg)`; }
      } else if (drag) { drag.stop(); drag = null; }
      // Spänningsmätarens markör och flötets testmarkör: direkt i DOM, utan React.
      if (tensionMark.current) tensionMark.current.style.bottom = `${(Math.min(TENSION_MAX, s.tension) / TENSION_MAX) * 100}%`;
      const pr = press.current;
      const charge = pr && s.phase === "aim" ? Math.max(0, Math.min(1, (now - pr.t0 - TAP_MS) / (FISH_GAME.chargeMs - TAP_MS))) : null;
      sc.frame(dt, { s, charge, chargeAt: pr ? { x: pr.x, y: pr.y } : null, offset: sensorRef.current.offset(), crankTps: tps });
      const c = sc.contact, m = c ? `${Math.round(c.x)},${Math.round(c.y)}` : "";
      if (floatMark.current && m !== lastMark) { lastMark = m; floatMark.current.style.transform = c ? `translate(${c.x}px, ${c.y}px)` : "translate(-99px, -99px)"; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // Sidan döljs: slingorna stoppas (klockan står ändå still utan bildrutor).
    const vis = () => { if (document.hidden) { audio.stopLoops(); drag = null; } };
    document.addEventListener("visibilitychange", vis);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); document.removeEventListener("visibilitychange", vis); drag?.stop(); audio.stopLoops(); scene.current = null; };
  }, [rules, rand]);

  // Hög spänning: korta vibrationer, så att man känner den utan att titta på mätaren.
  const straining = ui.phase === "fight" && ui.zone === "red";
  useEffect(() => {
    if (!straining) return;
    const h = setInterval(() => { buzz(40); }, 220);
    return () => clearInterval(h);
  }, [straining]);

  // Siktet: pekar telefonen bort från vattnet visas en pil, och kastet väntar.
  useEffect(() => {
    if (ui.phase !== "aim") { setTurn(null); return; }
    const upd = () => {
      const h = propsRef.current.getHeading();
      const off = h == null ? 0 : wrap180(propsRef.current.target.bearingDeg - h);
      setTurn(Math.abs(off) <= AIM_TOLERANCE_DEG ? null : off < 0 ? "left" : "right");
    };
    upd();
    const iv = setInterval(upd, 250);
    return () => clearInterval(iv);
  }, [ui.phase]);

  const rel = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const hook = () => { const cur = sRef.current; if (cur.phase === "bite" || cur.phase === "float") commit.current(fishInput(cur, { kind: "hook" }, rules, rand)); };

  // Vattnet: ett kort tryck kastar dit man tryckte; ett långtryck laddar kastet (längre ut) och kastar när man släpper. Napp: tryck = hugg.
  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    audio.unlock(); audio.preloadFishing();
    if ((e.target as Element).closest?.(".fish-reel, .fish-bottom, .fish-result, .fish-tools")) return;
    const cur = sRef.current;
    if (cur.phase === "aim") {
      if (press.current) return; // ett finger i taget
      const { x, y } = rel(e);
      if (turn || y < 0.12 || y > 0.8) return; // inte på knapparna, och inte rakt ner vid fötterna
      press.current = { id: e.pointerId, x, y, t0: performance.now() };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } else if (cur.phase === "bite" || cur.phase === "float") hook();
  };
  const onStageUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pr = press.current;
    if (!pr || pr.id !== e.pointerId) return;
    press.current = null;
    const cur = sRef.current;
    if (cur.phase !== "aim") return;
    const held = performance.now() - pr.t0;
    const power = held <= TAP_MS ? 0 : Math.min(1, (held - TAP_MS) / (FISH_GAME.chargeMs - TAP_MS));
    const sp = propsRef.current.pickSpecies?.() ?? pickFish(propsRef.current.target, 0, rand);
    species.current = sp;
    // Vikten lottas oberoende av tidigare fångster (Math.random, inte spelets slump, så att testsidans fasta slump inte ger samma vikt).
    const g = propsRef.current.pickWeight?.(sp) ?? drawWeightG(sp);
    weight.current = g;
    sensorRef.current.anchor();
    const b = FISH_BITE[sp];
    commit.current(fishInput(cur, { kind: "cast", x: pr.x, y: pr.y, power, waterDistM: propsRef.current.target.distM, tier: propsRef.current.target.tier, strength: b.strength, size: sizeFactor(sp, g), tempo: b.tempo, jumpy: b.jumpy }, rules, rand));
  };
  // Avbruten gest (systemet tog över): inget kast.
  const onStageCancel = (e: React.PointerEvent<HTMLDivElement>) => { if (press.current?.id === e.pointerId) press.current = null; };

  // Veven: vinkeln runt vevens mitt. Pekaren fångas, så att veven följer fingret även utanför cirkeln. Handtaget ritas under fingret
  // (fälttestet 2026-12-26). Ett nytt grepp ger aldrig gratis varv (mätaren nollställs), och bara det första fingret räknas.
  const crankMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const gp = grip.current;
    if (!gp || gp.id !== e.pointerId) return;
    const el = crankEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const now = performance.now();
    crank.current.move(dx, dy, now);
    if (Math.hypot(dx, dy) < 8) return; // mitten: ingen vinkel
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Handtaget i crank.svg pekar uppåt (−90°): lagret vrids så att handtaget hamnar under fingret.
    if (crankLayer.current) crankLayer.current.style.transform = `rotate(${(deg + 90).toFixed(1)}deg)`;
    // Klicken följer vinkeln (medurs), glesas ut vid snabb vevning.
    if (gp.deg != null) {
      const d = ((deg - gp.deg + 540) % 360) - 180;
      if (d > 0) {
        gp.acc += d;
        while (gp.acc >= CLICK_DEG) {
          gp.acc -= CLICK_DEG;
          if (now - gp.lastClick >= CLICK_MIN_MS) { gp.lastClick = now; audio.fishSfx("reel-click", 0.45); }
        }
      }
    }
    gp.deg = deg;
  };
  const crankDown = (e: React.PointerEvent<HTMLDivElement>) => {
    audio.unlock();
    if (grip.current) return; // ett finger i taget
    e.currentTarget.setPointerCapture?.(e.pointerId);
    crank.current.release();
    grip.current = { id: e.pointerId, deg: null, acc: 0, lastClick: 0 };
    // Tar man veven vid nappet räknas det som ett hugg (barnen vevar ofta direkt).
    if (sRef.current.phase === "bite") hook();
    crankMove(e);
  };
  const crankUp = (e: React.PointerEvent<HTMLDivElement>) => { if (grip.current?.id === e.pointerId) { grip.current = null; crank.current.release(); } };

  const reset = () => {
    crank.current.release(); species.current = null; setCaught(null); press.current = null;
    scene.current?.event("reset", sRef.current);
    commit.current(fishInput(sRef.current, { kind: "reset" }, rules, rand));
  };
  const phase = ui.phase;
  const showReel = phase === "float" || phase === "bite" || phase === "fight";
  const done = fishDone(phase);
  const tensionPct = Math.round((Math.min(TENSION_MAX, sRef.current.tension) / TENSION_MAX) * 100);

  return (
    <div className="camview fishview" role="dialog" aria-modal="true" aria-label={t("fishing.title")} data-testid="fishing" data-phase={phase}>
      <div className={`cam-stage ${camOk === false ? "fish-water" : ""}`} onPointerDown={onStageDown} onPointerUp={onStageUp} onPointerCancel={onStageCancel} data-testid="fish-stage">
        <video ref={video} className="cam-video" playsInline muted autoPlay style={{ display: camOk ? undefined : "none" }} />
        <canvas ref={canvas} className="fish-canvas" aria-hidden="true" />
        {/* Flötets kontaktpunkt med vattnet (för testerna; osynlig). */}
        {(phase === "float" || phase === "bite" || phase === "fight") && <span ref={floatMark} className="fish-float-mark" data-testid="fish-float" aria-hidden="true" />}
      </div>

      <div className="cam-top">
        {phase === "aim" && props.textHelp && <span className="chip" data-testid="fish-aim">{t("fishing.aim")}</span>}
        {(phase === "float" || phase === "bite" || phase === "fight") && <span className="chip" data-testid="fish-line">{t("fishing.line", { m: ui.lineM })}</span>}
        {camOk === false && <span className="chip warn">{t("fishing.noCamera")}</span>}
      </div>
      {/* Sensorstyrning (valfri): flötet ligger kvar på vattnet när man vrider telefonen. Frågar om sensorerna först när man slår på den. */}
      {sensor.available && !done && (
        <div className="fish-tools">
          <button className={`xbtn ${sensor.on ? "on" : ""}`} onClick={() => void sensor.toggle()} aria-pressed={sensor.on} aria-label={t("fishing.anchor")} data-testid="fish-anchor">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
          </button>
          {sensor.on && (phase === "float" || phase === "fight" || phase === "bite") && (
            <button className="xbtn" onClick={() => sensor.anchor()} aria-label={t("fishing.recentre")} data-testid="fish-recentre">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7 7 0 1 0 2-5" /><path d="M4 3v5h5" /></svg>
            </button>
          )}
        </div>
      )}
      {turn && (
        <div className={`cam-arrow cam-arrow-${turn}`} data-testid="fish-arrow" data-dir={turn}>
          <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 12 L44 32 L20 52" /></svg>
          <span className="sr-only" role="status">{t("fishing.turn")}</span>
        </div>
      )}
      <span className="sr-only" role="status">{phase === "bite" ? t("fishing.bite") : phase === "fight" && ui.zone === "red" ? t("fishing.tooTight") : ""}</span>

      {phase === "fight" && (
        <div className={`fish-tension ${ui.zone}`} role="meter" aria-label={t("fishing.tension")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={tensionPct} data-testid="fish-tension" data-zone={ui.zone}>
          <i className="limit" style={{ bottom: `${(1 / TENSION_MAX) * 100}%` }} />
          <i ref={tensionMark} className="mark" />
        </div>
      )}
      {ui.advice && <span className="chip fish-advice" data-testid="fish-advice" data-advice={ui.advice}>{t(ui.advice === "slow" ? "fishing.adviceSlow" : "fishing.adviceSlack")}</span>}
      {showReel && (
        <div ref={crankEl} className={`fish-reel ${phase === "fight" ? "" : "idle"}`} data-testid="fish-crank" aria-label={t("fishing.crank")} role="img"
          onPointerDown={crankDown} onPointerMove={crankMove} onPointerUp={crankUp} onPointerCancel={crankUp} onLostPointerCapture={crankUp}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={spool} className="reel-body" src="/fishing/reel.svg" alt="" draggable={false} />
          <div ref={crankLayer} className="reel-crank">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/fishing/crank.svg" alt="" draggable={false} />
            <span className="knob" data-testid="fish-knob" />
          </div>
          {/* Pilen visar åt vilket håll man vevar in linan (medurs). Ingen text, så att barnen också förstår. */}
          <svg className="fish-crank-arrow" viewBox="-100 -100 200 200" aria-hidden="true" data-testid="fish-crank-arrow">
            <path d="M -76 -38 A 85 85 0 0 1 38 -76" />
            <path className="head" d="M 30 -92 L 56 -70 L 26 -60 Z" />
            <path d="M 76 38 A 85 85 0 0 1 -38 76" />
            <path className="head" d="M -30 92 L -56 70 L -26 60 Z" />
          </svg>
        </div>
      )}

      {done && (
        <div className={`fish-result ${phase} ${phase === "landed" && caught && isSecret(caught.species) ? "diamond" : ""} ${phase === "landed" && caught?.result?.record?.kind === "record" ? "pb" : ""}`} role="status" data-testid="fish-result" data-result={phase}>
          {phase === "landed" && caught ? (() => {
            const img = props.fishImage(caught.species), noun = NOUNS[lang][caught.species], r = caught.result;
            return (
              <>
                {/* Den hemliga diamantfisken: diamantram och gnistor, som mammutens kort. */}
                {isSecret(caught.species) && <><i className="spark s1" aria-hidden="true" /><i className="spark s2" aria-hidden="true" /><i className="spark s3" aria-hidden="true" /><b className="fish-magic">{t("fishing.caught.secret")}</b></>}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img && <img className="fish-caught" src={img} alt="" />}
                <b data-testid="fish-species" data-species={caught.species}>{t(`species.${caught.species}`)}</b>
                <strong className="fish-weight" data-testid="fish-weight" data-weight={caught.weightG}>{formatWeight(caught.weightG, lang)}</strong>
                <PbLine r={r?.record} lang={lang} />
                {/* Första vägda fångsten av arten säger rekordraden redan ("Första fångsten av arten!"): då ingen andra rad om samma sak. */}
                <p data-testid="fish-discovery" data-discovery={r?.discovery ?? ""} hidden={r?.record?.kind === "first"}>
                  {r === undefined ? t("fishing.saving") : r?.discovery === "species" ? t("fishing.caught.first", { noun: noun.one }) : r ? t("fishing.caught.count", { n: r.speciesIndividuals, nouns: noun.many }) : t("fishing.result.landed")}
                </p>
                <p className="muted">{t("fishing.release")}</p>
              </>
            );
          })() : (
            <>
              {/* Orsaken som bild också (barnen läser inte): avklippt lina, tom krok eller lugnt vatten. */}
              <ResultIcon phase={phase} />
              <b>{t(`fishing.result.${phase as "landed"}`)}</b>
            </>
          )}
          <button className="btn primary" onClick={reset} data-testid="fish-again">{t(phase === "landed" ? "fishing.releaseBtn" : "fishing.again")}</button>
        </div>
      )}
      <div className="cam-bottom fish-bottom">
        <button className="xbtn" onClick={props.onClose} aria-label={t("fishing.close")} data-testid="fish-close">✕</button>
      </div>
    </div>
  );
}

type Advice = "slow" | "slack" | null;

/** Kort vibration (napp, linbrott, hög spänning) om telefonen kan, och först efter att man har rört skärmen (webbläsarens krav). */
function buzz(pattern: number | number[]): void {
  try {
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    navigator.vibrate?.(pattern);
  } catch { /* inget stöd */ }
}

/** Det gränssnittet visar av tillståndet: ändras sällan, så att React inte ritar om varje bildruta. */
function uiOf(s: FishState, advice: Advice) {
  return { phase: s.phase, lineM: Math.round(s.lineM), zone: (s.tension > 1 ? "red" : s.tension > 0.8 ? "yellow" : "green") as "red" | "yellow" | "green", advice: s.phase === "fight" ? advice : null };
}

/** Resultatets orsak som en enkel bild: linan av, kroken tom (fisken släppte) eller inget napp. */
function ResultIcon({ phase }: { phase: FishPhase }) {
  return (
    <svg className="fish-cause" viewBox="0 0 64 64" aria-hidden="true" data-cause={phase}>
      {phase === "snapped" && <><path d="M8 10 Q22 22 26 30" /><path d="M38 36 Q44 46 56 54" /><path className="zap" d="M28 26 l6 4 -4 2 6 4" /></>}
      {phase === "missed" && <><path d="M32 6 V34 a10 10 0 1 1 -10 -10" /><path className="ring" d="M12 54 q20 -8 40 0" /></>}
      {phase === "empty" && <><path className="ring" d="M8 40 q24 -10 48 0" /><path className="ring" d="M16 50 q16 -6 32 0" /></>}
    </svg>
  );
}

/** Fångstbilden: kamerans bild (eller en vattenyta utan kamera) med fisken i mitten, som JPEG. */
async function catchPhoto(v: HTMLVideoElement | null, fishSrc: string | undefined): Promise<{ blob: Blob; width: number; height: number } | null> {
  const live = v && v.videoWidth > 0 && v.style.display !== "none";
  const width = live ? v.videoWidth : 1080, height = live ? v.videoHeight : 1440;
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const g = c.getContext("2d");
  if (!g) return null;
  if (live) g.drawImage(v, 0, 0, width, height);
  else { const gr = g.createLinearGradient(0, 0, 0, height); gr.addColorStop(0, "#9fb7c4"); gr.addColorStop(0.4, "#3f5f6b"); gr.addColorStop(1, "#2c4a55"); g.fillStyle = gr; g.fillRect(0, 0, width, height); }
  if (fishSrc) {
    const im = new Image();
    im.src = fishSrc;
    try { await im.decode(); } catch { /* utan fisk i bilden */ }
    if (im.naturalWidth) {
      const w = width * 0.7, h = (w * im.naturalHeight) / im.naturalWidth;
      g.save(); g.translate(width / 2, height * 0.55); g.rotate(-0.12);
      g.shadowColor = "#0008"; g.shadowBlur = width * 0.02;
      g.drawImage(im, -w / 2, -h / 2, w, h);
      g.restore();
    }
  }
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  return blob ? { blob, width, height } : null;
}

/** Personbästat i fångstrutan: första av arten, nytt rekord (med tidigare rekord och förbättringen) eller artens rekord. */
function PbLine({ r, lang }: { r: CatchRecordOutcome | undefined; lang: "sv" | "en" }) {
  const t = useT();
  if (!r) return null;
  if (r.kind === "first") return <p className="fish-pb" data-testid="fish-pb" data-pb="first">{t("fishing.pb.first")}</p>;
  if (r.kind === "normal") return <p className="fish-pb" data-testid="fish-pb" data-pb="normal">{t("fishing.pb.normal", { w: formatWeight(r.bestG, lang) })}</p>;
  return (
    <div className="fish-pb record" data-testid="fish-pb" data-pb="record">
      <b>{t("fishing.pb.record")}</b>
      {r.previousG != null && <span>{t("fishing.pb.previous", { w: formatWeight(r.previousG, lang) })} · {t("fishing.pb.gain", { w: formatWeight(r.weightG - r.previousG, lang) })}</span>}
    </div>
  );
}
