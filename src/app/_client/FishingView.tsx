"use client";

import { useEffect, useRef, useState } from "react";
import { CrankMeter, FISH_RULES, fishDone, fishInput, fishStep, initialFish, type FishPhase, type FishRules, type FishState } from "@/play/fishingGame";
import { wrap180 } from "@/sensors/heading";
import { FISH_BITE, pickFish } from "@/engine/fishing";
import { isSecret, type SpeciesId } from "@/engine/species";
import type { Discovery } from "@/engine/collection";
import { NOUNS } from "@/i18n/nouns";
import { audio } from "./audio";
import { cameraErrorKind, openRearCamera, stopStream } from "./camera";
import { useLang, useT } from "./i18n";
import { reducedMotion } from "./motion";

/** Fiskeplatsen vyn öppnas för: avståndet till vattnet, bäringen dit och nivån (engine/fishing.ts). */
export interface FishingTarget { distM: number; bearingDeg: number; tier: 1 | 2 | 3; water: "lake" | "river" | "sea" }

/** Vad fångsten betydde för samlingen (sessionen sparar den). */
export interface CatchResult { discovery: Discovery; speciesIndividuals: number }

/** Kastet tillåts bara åt vattnet: telefonen får peka högst så här mycket vid sidan av (med kompass). */
const AIM_TOLERANCE_DEG = 60;

/**
 * Fiskevyn (fiske steg 2) som ett överlägg, som kameran: kamerabilden i bakgrunden (eller vatten om kameran saknas), tryck på vattnet för
 * att kasta, tryck när flötet dras ner, veva in med veven och håll spänningen under gränsen. Fångst och släpp: fångstbilden (kamerabilden
 * med fisken) sparas och fisken räknas i samlingen (steg 3), sedan släpps den tillbaka.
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
  onCatch?: (sp: SpeciesId, shot: { blob: Blob; width: number; height: number }) => Promise<CatchResult | null>;
  /** Fisken är i land (barnläget: artnamnet läses upp). */
  onLanded?: (sp: SpeciesId) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const rules: FishRules = props.child ? FISH_RULES.child : FISH_RULES.adult;
  const rand = props.rand ?? Math.random;
  const [s, setS] = useState<FishState>(initialFish);
  const sRef = useRef(s);
  sRef.current = s;
  const video = useRef<HTMLVideoElement>(null);
  const [camOk, setCamOk] = useState<boolean | null>(null);
  const crank = useRef(new CrankMeter());
  const crankEl = useRef<HTMLDivElement>(null);
  const [crankAngle, setCrankAngle] = useState(0);
  const [turn, setTurn] = useState<"left" | "right" | null>(null);
  const logRef = useRef(props.onLog);
  logRef.current = props.onLog;
  const propsRef = useRef(props);
  propsRef.current = props;
  /** Fisken på kroken (lottas vid kastet, visas först när den är i land). */
  const species = useRef<SpeciesId | null>(null);
  const [caught, setCaught] = useState<{ species: SpeciesId; result: CatchResult | null | undefined } | null>(null);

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

  // Spelets klocka.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      const prev = sRef.current;
      const next = fishStep(prev, dt, crank.current.turnsPerS(now), rules, rand);
      if (next !== prev && (next.phase !== prev.phase || next.phase === "fight" || next.phase === "float" || next.phase === "flight" || next.phase === "bite")) setS(next);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [rules, rand]);

  // Ljud, vibration och logg vid fasbyten.
  const lastPhase = useRef<FishPhase>("aim");
  useEffect(() => {
    if (s.phase === lastPhase.current) return;
    const from = lastPhase.current;
    lastPhase.current = s.phase;
    if (s.phase === "float" && from === "flight") audio.play({ kind: "splash", pan: 0, gain: 0.35 });
    if (s.phase === "bite") { audio.play({ kind: "splash", pan: 0, gain: 0.55 }); try { navigator.vibrate?.([60, 40, 120]); } catch { /* inget stöd */ } }
    if (s.phase === "snapped") { audio.play({ kind: "twig", pan: 0, gain: 0.9 }); try { navigator.vibrate?.(250); } catch { /* inget stöd */ } }
    if (s.phase === "landed" && species.current) {
      const sp = species.current;
      audio.play({ kind: "splash", pan: 0, gain: 0.8 });
      audio.play({ kind: "chime", pan: 0, gain: 0.6 });
      propsRef.current.onLanded?.(sp);
      setCaught({ species: sp, result: undefined });
      // Fångstbilden: kamerabilden (eller vattnet) med fisken, och den sparas i samlingen.
      void catchPhoto(video.current, propsRef.current.fishImage(sp)).then(async (shot) => {
        const r = propsRef.current.onCatch && shot ? await propsRef.current.onCatch(sp, shot) : null;
        setCaught((c) => (c && c.species === sp ? { ...c, result: r } : c));
      });
    }
    logRef.current?.(`fishing_${s.phase}`, { castM: Math.round(s.castM), lineM: Math.round(s.lineM), ...(s.phase === "landed" && species.current ? { species: species.current } : {}) });
  }, [s.phase, s.castM, s.lineM]);
  // Hög spänning: korta vibrationer, så att man känner den utan att titta på mätaren.
  const straining = s.phase === "fight" && s.tension > 1;
  useEffect(() => {
    if (!straining) return;
    const h = setInterval(() => { try { navigator.vibrate?.(40); } catch { /* inget stöd */ } }, 220);
    return () => clearInterval(h);
  }, [straining]);

  // Siktet: pekar telefonen bort från vattnet visas en pil, och kastet väntar.
  useEffect(() => {
    if (s.phase !== "aim") { setTurn(null); return; }
    const upd = () => {
      const h = props.getHeading();
      const off = h == null ? 0 : wrap180(props.target.bearingDeg - h);
      setTurn(Math.abs(off) <= AIM_TOLERANCE_DEG ? null : off < 0 ? "left" : "right");
    };
    upd();
    const iv = setInterval(upd, 250);
    return () => clearInterval(iv);
  }, [s.phase, props]);

  const onStage = (e: React.PointerEvent<HTMLDivElement>) => {
    audio.unlock();
    if ((e.target as Element).closest?.(".fish-crank, .fish-bottom, .fish-result")) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const cur = sRef.current;
    if (cur.phase === "aim") {
      if (turn || y < 0.12 || y > 0.8) return; // inte på knapparna, och inte rakt ner vid fötterna
      const sp = props.pickSpecies?.() ?? pickFish(props.target, 0, rand);
      species.current = sp;
      setS(fishInput(cur, { kind: "cast", x, y, waterDistM: props.target.distM, tier: props.target.tier, strength: FISH_BITE[sp].strength }, rules, rand));
    } else if (cur.phase === "bite" || cur.phase === "float") {
      setS(fishInput(cur, { kind: "hook" }, rules, rand));
    }
  };

  // Veven: vinkeln runt vevens mitt. Pekaren fångas, så att veven följer fingret även utanför cirkeln. Handtaget ritas under fingret
  // (fälttestet 2026-12-26: förut hamnade det mitt emot, så man fick ta på andra sidan veven). Armen pekar nedåt utan vridning.
  const crankMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    const el = crankEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    crank.current.move(dx, dy, performance.now());
    setCrankAngle((Math.atan2(dy, dx) * 180) / Math.PI - 90);
  };

  const reset = () => { crank.current.release(); species.current = null; setCaught(null); setS(fishInput(sRef.current, { kind: "reset" }, rules, rand)); };
  const still = reducedMotion();
  // Flötet närmar sig stranden (skärmens nederkant) när linan vevas in.
  const lineFrac = s.castM > 0 ? Math.max(0, Math.min(1, s.lineM / s.castM)) : 1;
  const floatY = 0.92 + (s.at.y - 0.92) * lineFrac;
  // Långt bort (högt upp i bilden) är flötet litet; det växer när det vevas in.
  const far = 0.75 + 0.5 * s.at.y;
  const floatScale = far + (1.3 - far) * (1 - lineFrac);
  const showFloat = s.phase === "float" || s.phase === "bite" || s.phase === "fight";
  const showCrank = s.phase === "float" || s.phase === "fight";
  const tensionPct = Math.round(Math.min(1.2, s.tension) / 1.2 * 100);
  const tensionZone = s.tension > 1 ? "red" : s.tension > 0.8 ? "yellow" : "green";
  const done = fishDone(s.phase);

  return (
    <div className="camview fishview" role="dialog" aria-modal="true" aria-label={t("fishing.title")} data-testid="fishing" data-phase={s.phase}>
      <div className={`cam-stage ${camOk === false ? "fish-water" : ""}`} onPointerDown={onStage} data-testid="fish-stage">
        <video ref={video} className="cam-video" playsInline muted autoPlay style={{ display: camOk ? undefined : "none" }} />
        {s.phase === "flight" && (
          <div className={`fish-lure ${still ? "still" : ""}`} style={{ "--tx": `${s.at.x * 100}%`, "--ty": `${s.at.y * 100}%` } as React.CSSProperties} aria-hidden="true" />
        )}
        {showFloat && (
          <div className={`fish-float ${s.twitch ? "twitch" : ""} ${s.phase === "bite" ? "bite" : ""} ${s.phase === "fight" ? "fight" : ""} ${still ? "still" : ""}`}
            style={{ left: `${s.at.x * 100}%`, top: `${floatY * 100}%`, transform: `translate(-50%, -100%) scale(${floatScale})` }} data-testid="fish-float" aria-hidden="true">
            <span className="fish-ring" />
            <span className="fish-bob" />
          </div>
        )}
        {showFloat && <svg className="fish-line" aria-hidden="true"><line x1="50%" y1="100%" x2={`${s.at.x * 100}%`} y2={`${floatY * 100}%`} /></svg>}
      </div>

      <div className="cam-top">
        {s.phase === "aim" && props.textHelp && <span className="chip" data-testid="fish-aim">{t("fishing.aim")}</span>}
        {(s.phase === "float" || s.phase === "fight") && <span className="chip" data-testid="fish-line">{t("fishing.line", { m: Math.round(s.lineM) })}</span>}
        {camOk === false && <span className="chip warn">{t("fishing.noCamera")}</span>}
      </div>
      {turn && (
        <div className={`cam-arrow cam-arrow-${turn}`} data-testid="fish-arrow" data-dir={turn}>
          <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 12 L44 32 L20 52" /></svg>
          <span className="sr-only" role="status">{t("fishing.turn")}</span>
        </div>
      )}
      <span className="sr-only" role="status">{s.phase === "bite" ? t("fishing.bite") : s.phase === "fight" && s.tension > 1 ? t("fishing.tooTight") : ""}</span>

      {s.phase === "fight" && (
        <div className={`fish-tension ${tensionZone}`} role="meter" aria-label={t("fishing.tension")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={tensionPct} data-testid="fish-tension" data-zone={tensionZone}>
          <span style={{ height: `${tensionPct}%` }} />
          <i className="limit" style={{ bottom: `${(1 / 1.2) * 100}%` }} />
        </div>
      )}
      {showCrank && (
        <div ref={crankEl} className="fish-crank" data-testid="fish-crank" aria-label={t("fishing.crank")} role="img"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); crank.current.release(); crankMove(e); }}
          onPointerMove={crankMove} onPointerUp={() => crank.current.release()} onPointerCancel={() => crank.current.release()}>
          {/* Pilen visar åt vilket håll man vevar in linan (medurs). Ingen text, så att barnen också förstår. */}
          <svg className="fish-crank-arrow" viewBox="-100 -100 200 200" aria-hidden="true" data-testid="fish-crank-arrow">
            <path d="M -76 -38 A 85 85 0 0 1 38 -76" />
            <path className="head" d="M 30 -92 L 56 -70 L 26 -60 Z" />
            <path d="M 76 38 A 85 85 0 0 1 -38 76" />
            <path className="head" d="M -30 92 L -56 70 L -26 60 Z" />
          </svg>
          <span className="arm" style={{ transform: `rotate(${crankAngle}deg)` }}><span className="knob" data-testid="fish-knob" /></span>
        </div>
      )}

      {done && (
        <div className={`fish-result ${s.phase} ${s.phase === "landed" && caught && isSecret(caught.species) ? "diamond" : ""}`} role="status" data-testid="fish-result" data-result={s.phase}>
          {s.phase === "landed" && caught ? (() => {
            const img = props.fishImage(caught.species), noun = NOUNS[lang][caught.species], r = caught.result;
            return (
              <>
                {/* Den hemliga diamantfisken: diamantram och gnistor, som mammutens kort. */}
                {isSecret(caught.species) && <><i className="spark s1" aria-hidden="true" /><i className="spark s2" aria-hidden="true" /><i className="spark s3" aria-hidden="true" /><b className="fish-magic">{t("fishing.caught.secret")}</b></>}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img && <img className="fish-caught" src={img} alt="" />}
                <b data-testid="fish-species" data-species={caught.species}>{t(`species.${caught.species}`)}</b>
                <p data-testid="fish-discovery" data-discovery={r?.discovery ?? ""}>
                  {r === undefined ? t("fishing.saving") : r?.discovery === "species" ? t("fishing.caught.first", { noun: noun.one }) : r ? t("fishing.caught.count", { n: r.speciesIndividuals, nouns: noun.many }) : t("fishing.result.landed")}
                </p>
                <p className="muted">{t("fishing.release")}</p>
              </>
            );
          })() : <b>{t(`fishing.result.${s.phase as "landed"}`)}</b>}
          <button className="btn primary" onClick={reset} data-testid="fish-again">{t(s.phase === "landed" ? "fishing.releaseBtn" : "fishing.again")}</button>
        </div>
      )}
      <div className="cam-bottom fish-bottom">
        <button className="xbtn" onClick={props.onClose} aria-label={t("fishing.close")} data-testid="fish-close">✕</button>
      </div>
    </div>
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
