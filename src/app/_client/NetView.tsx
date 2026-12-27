"use client";
import { useEffect, useRef, useState } from "react";
import { NetScene, drawCover, fishSwimSrc } from "./netScene";
import { audio } from "./audio";
import { reducedMotion } from "./motion";
import { useLang, useT } from "./i18n";
import { formatWeight, type CatchRecordOutcome } from "@/engine/fishWeight";
import type { SpeciesId } from "@/engine/species";

export type NetShot = { blob: Blob; width: number; height: number };

const netImage = (() => { let im: HTMLImageElement | null = null; return () => { if (!im) { im = new Image(); im.src = "/fishing/net.webp"; } return im; }; })();

/**
 * Fångsten i håven över kamerabilden (AR-fångsten 2026-12-27). Fotoknappen tar en bild med samma komposition som skärmen; "Släpp
 * tillbaka" sänker håven och fisken simmar iväg. Fångsten sparas exakt en gång: vid fotot eller, utan foto, vid släppet (med en bild
 * tagen automatiskt just då). `onDone` anropas när fisken simmat iväg.
 */
export function NetView(props: {
  species: SpeciesId;
  weightG: number;
  sizeK: number;
  outcome: CatchRecordOutcome | undefined;
  video: HTMLVideoElement | null;
  /** Sparar fångsten med bilden. Anropas högst en gång (vyn håller reda på det). */
  register: (shot: NetShot | null) => void;
  registered: boolean;
  onDone: () => void;
  /** Vyn stängs med fisken i håven: den släpps automatiskt (och sparas). Vyn ger `releaseNow` till föräldern. */
  bindRelease?: (fn: () => void) => void;
}) {
  const t = useT();
  const { lang } = useLang();
  const cv = useRef<HTMLCanvasElement>(null);
  const scene = useRef<NetScene | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [flash, setFlash] = useState(false);
  const [photoTaken, setPhotoTaken] = useState(false);
  const pr = useRef(props);
  pr.current = props;

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const fish = new Image();
    fish.src = fishSwimSrc(props.species);
    const still = reducedMotion();
    const sc = new NetScene(netImage(), fish, props.sizeK, still, performance.now(), () => { if (!audio.fishSfx("net", 0.8)) audio.play({ kind: "splash", pan: 0, gain: 0.7 }); });
    scene.current = sc;
    let raf = 0, nextWater = performance.now() + 1400, done = false;
    const loop = (now: number) => {
      const r = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(1, r.width), H = Math.max(1, r.height);
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const g = c.getContext("2d");
      if (g) { g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); sc.draw(g, W, H, now); }
      // Vattnet rör sig i håven: ett lugnt skvalp då och då.
      if (now > nextWater && !sc.released(now)) { nextWater = now + 2600 + Math.random() * 1500; audio.fishSfx("water", 0.3); }
      if (sc.released(now) && !done) { done = true; pr.current.onDone(); return; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Bilden: kamerabilden som på skärmen och håven med fisken och vattnet, i skärmens format. */
  const compose = (): Promise<NetShot | null> => {
    const c = cv.current, sc = scene.current;
    if (!c || !sc) return Promise.resolve(null);
    const r = c.getBoundingClientRect(), k = Math.min(2.5, 1440 / Math.max(r.width, r.height));
    const W = Math.round(r.width * k), H = Math.round(r.height * k);
    const pc = document.createElement("canvas");
    pc.width = W; pc.height = H;
    const g = pc.getContext("2d");
    if (!g) return Promise.resolve(null);
    drawCover(g, pr.current.video, W, H);
    g.scale(k, k);
    sc.draw(g, r.width, r.height, performance.now());
    return new Promise((ok) => pc.toBlob((b) => ok(b ? { blob: b, width: W, height: H } : null), "image/jpeg", 0.88));
  };

  const photo = () => {
    if (photoTaken || releasing) return;
    audio.unlock();
    setPhotoTaken(true); setFlash(true); setTimeout(() => setFlash(false), 260);
    audio.play({ kind: "shutter", pan: 0, gain: 0.7 });
    void compose().then((shot) => { if (!pr.current.registered) pr.current.register(shot); audio.play({ kind: "chime", pan: 0, gain: 0.45 }); });
  };
  const release = () => {
    if (releasing) return;
    audio.unlock();
    setReleasing(true);
    // Utan foto: en bild tas automatiskt nu, innan håven sänks (fångsten sparas en gång).
    if (!pr.current.registered) void compose().then((shot) => pr.current.register(shot));
    scene.current?.release(performance.now());
    if (!audio.fishSfx("release", 0.8)) audio.play({ kind: "splash", pan: 0, gain: 0.5 });
    setTimeout(() => audio.play({ kind: "chime", pan: 0, gain: 0.35 }), 500);
  };
  useEffect(() => { props.bindRelease?.(release); });

  const o = props.outcome;
  return (
    <div className={`fish-net ${o?.kind === "record" ? "pb" : ""}`} data-testid="fish-net" data-registered={props.registered ? "1" : "0"} data-releasing={releasing ? "1" : "0"}>
      <canvas ref={cv} className="fish-net-canvas" aria-hidden="true" />
      {flash && <div className="fish-net-flash" aria-hidden="true" />}
      {/* Art, vikt och personbästa: diskret överst. */}
      <div className="fish-net-caption" role="status">
        <span className="name" data-testid="fish-species" data-species={props.species}>{t(`species.${props.species}`)}</span>
        <strong className="fish-weight" data-testid="fish-weight" data-weight={props.weightG}>{formatWeight(props.weightG, lang)}</strong>
        {o && <span className={`fish-pb ${o.kind}`} data-testid="fish-pb" data-pb={o.kind}>
          {o.kind === "first" ? t("fishing.pb.first") : o.kind === "normal" ? t("fishing.pb.normal", { w: formatWeight(o.bestG, lang) }) : <>
            <b>{t("fishing.pb.record")}</b>
            {o.previousG != null && <span className="pb-prev">{t("fishing.pb.previous", { w: formatWeight(o.previousG, lang) })} · {t("fishing.pb.gain", { w: formatWeight(o.weightG - o.previousG, lang) })}</span>}
          </>}
        </span>}
      </div>
      {!releasing && (
        <div className="fish-net-actions">
          <button className="iconbtn fish-net-photo" onClick={photo} disabled={photoTaken} aria-label={t("fishing.photo")} data-testid="fish-photo">
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><circle cx="12" cy="13.2" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          </button>
          <button className="btn fish-release" onClick={release} data-testid="fish-release" aria-label={t("fishing.releaseBtn")}>
            {/* Fisken som simmar ut ur håven: symbolen räcker för barnen. */}
            <svg viewBox="0 0 32 24" width="30" height="22" aria-hidden="true"><path d="M3 12c4-5 10-6 15-3l6-4v14l-6-4c-5 3-11 2-15-3z" fill="currentColor" /><circle cx="8" cy="11" r="1.3" fill="#1f5d2b" /><path d="M2 21c3-2 6-2 9 0s6 2 9 0 6-2 9 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            <span>{t("fishing.releaseBtn")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
