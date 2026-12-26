"use client";

import { useEffect, useRef, useState } from "react";
import { CrankMeter, FISH_RULES, fishDone, fishInput, fishStep, initialFish, type FishPhase, type FishRules, type FishState } from "@/play/fishingGame";
import { wrap180 } from "@/sensors/heading";
import { audio } from "./audio";
import { cameraErrorKind, openRearCamera, stopStream } from "./camera";
import { useT } from "./i18n";
import { reducedMotion } from "./motion";

/** Fiskeplatsen vyn öppnas för: avståndet till vattnet, bäringen dit och nivån (engine/fishing.ts). */
export interface FishingTarget { distM: number; bearingDeg: number; tier: 1 | 2 | 3 }

/** Kastet tillåts bara åt vattnet: telefonen får peka högst så här mycket vid sidan av (med kompass). */
const AIM_TOLERANCE_DEG = 60;

/**
 * Fiskevyn (fiske steg 2) som ett överlägg, som kameran: kamerabilden i bakgrunden (eller vatten om kameran saknas), tryck på vattnet för
 * att kasta, tryck när flötet dras ner, veva in med veven och håll spänningen under gränsen. Fångst och släpp: fisken sparas inte än
 * (steg 3 lägger till arterna och samlingen).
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
}) {
  const t = useT();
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
    if (s.phase === "landed") { audio.play({ kind: "splash", pan: 0, gain: 0.8 }); audio.play({ kind: "chime", pan: 0, gain: 0.6 }); }
    logRef.current?.(`fishing_${s.phase}`, { castM: Math.round(s.castM), lineM: Math.round(s.lineM) });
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
      setS(fishInput(cur, { kind: "cast", x, y, waterDistM: props.target.distM, tier: props.target.tier }, rules, rand));
    } else if (cur.phase === "bite" || cur.phase === "float") {
      setS(fishInput(cur, { kind: "hook" }, rules, rand));
    }
  };

  // Veven: vinkeln runt vevens mitt. Pekaren fångas, så att veven följer fingret även utanför cirkeln.
  const crankMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    const el = crankEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    crank.current.move(dx, dy, performance.now());
    setCrankAngle((Math.atan2(dy, dx) * 180) / Math.PI + 90);
  };

  const reset = () => { crank.current.release(); setS(fishInput(sRef.current, { kind: "reset" }, rules, rand)); };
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
          <span className="arm" style={{ transform: `rotate(${crankAngle}deg)` }}><span className="knob" /></span>
        </div>
      )}

      {done && (
        <div className={`fish-result ${s.phase}`} role="status" data-testid="fish-result" data-result={s.phase}>
          <b>{t(`fishing.result.${s.phase as "landed"}`)}</b>
          {s.phase === "landed" && <p>{t("fishing.release")}</p>}
          <button className="btn primary" onClick={reset} data-testid="fish-again">{t(s.phase === "landed" ? "fishing.releaseBtn" : "fishing.again")}</button>
        </div>
      )}
      <div className="cam-bottom fish-bottom">
        <button className="xbtn" onClick={props.onClose} aria-label={t("fishing.close")} data-testid="fish-close">✕</button>
      </div>
    </div>
  );
}
