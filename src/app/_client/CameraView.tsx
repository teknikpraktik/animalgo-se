"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { drawComposite, lookFor, outputSize, visibleCrop } from "@/camera/composite";
import { distanceQuality, mirrored, placeAnimal, teleZoom, turnDirection, USER_MAX_ZOOM, viewFor, type Placement, type TurnDirection, type View } from "@/camera/projection";
import { AnchoredYaw, PitchFilter } from "@/sensors/orientation";
import { PoseHold, type Shown } from "@/camera/pose";
import { reducedMotion } from "./motion";
import { cameraErrorKind, openRearCamera, stopStream, streamLooksDead, type CameraErrorKind } from "./camera";
import { useT } from "./i18n";
import { createOrientationSource, type OrientationSample, type OrientationStatus } from "./orientationSource";

/** calm = står/betar, alert = vaksam, rest = vilar (liggande bild om den finns, annars calm). */
export type Pose = "calm" | "alert" | "rest";
export type PoseImages = { calm: AnimalImage; alert: AnimalImage; rest?: AnimalImage };
/** En bild: sökväg och bredd/höjd (bilden är beskuren tätt: höjden = djurets höjd). */
export interface AnimalImage { src: string; aspect: number }
/** Utklipp per vinkel och pose (sidan = vänster sida; höger speglas). Laddas ur public/animals/manifest.json. */
export interface AnimalImages {
  side: PoseImages;
  front: PoseImages;
  back: PoseImages;
  /** Trekvart framifrån (valfri; saknas används sidan eller framifrån). */
  quarter?: PoseImages;
}

export interface CameraTarget {
  bearingDeg: number;
  distM: number;
  /** Djurets egen kurs (för vilken vinkel som visas). */
  headingDeg: number;
  heightM: number;
  photoDistM: number;
  /** Det räcker att mitten och halva djuret är i bild (mammuten). */
  partialFrame?: boolean;
  pose: Pose;
  images: AnimalImages;
}

export interface ShotResult {
  blob: Blob;
  width: number;
  height: number;
  placement: Placement;
  zoom: number;
  quality: number;
}

export interface CameraMetrics {
  firstFrameMs: number | null;
  fps: number | null;
  heapMB: number | null;
  restarts: number;
  orientation: OrientationStatus | "pending";
  compass: boolean;
  video: string;
}

/**
 * Kameravyn som ett överlägg på samma route (spec: aldrig via navigering; iOS återkallar kameran vid routebyte i fristående PWA).
 * Behörigheten för rörelsesensorerna måste begäras i en användargest innan vyn monteras: se `prepareCameraView`.
 */
export function CameraView(props: {
  target: CameraTarget;
  canShoot: boolean;
  blockedReason?: string | null;
  orientation: OrientationStatus;
  onClose: () => void;
  onShot: (r: ShotResult) => void;
  onLog?: (event: string, data?: Record<string, unknown>) => void;
  onMetrics?: (m: CameraMetrics) => void;
  /** Ett kort meddelande från spelet (röstens textning, tips, ny yta) som annars skulle döljas bakom kameran: visas i kamerans textrad. */
  message?: string | null;
  /** Djuret kom i bild (true) eller lämnade bilden (false). */
  onFrame?: (inFrame: boolean) => void;
}) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const img = useRef<HTMLImageElement>(null);
  /** Den förra bilden medan ett posebyte tonas över (plan fas 3, 1C). */
  const prevImg = useRef<HTMLImageElement>(null);
  const hold = useRef(new PoseHold());
  /** Bilden som visas just nu: fotot tas med samma bild. */
  const shown = useRef<Shown | null>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const sample = useRef<OrientationSample | null>(null);
  const anchor = useRef(new AnchoredYaw());
  const pitchFilter = useRef(new PitchFilter());
  const view = useRef<{ yaw: number | null; pitch: number; placement: Placement | null }>({ yaw: null, pitch: 0, placement: null });
  const propsRef = useRef(props);
  propsRef.current = props;
  const [error, setError] = useState<CameraErrorKind | null>(null);
  const [hint, setHint] = useState<"searching" | "out" | null>("searching");
  // Pil vid bildkanten åt det håll djuret finns när det är utanför bild (ersätter texten "utanför bild").
  const [turn, setTurn] = useState<TurnDirection | null>(null);
  const [hasCompass, setHasCompass] = useState(false);
  const [busy, setBusy] = useState(false);
  // Fråga om kameran igen (Per): tryck på felrutan. Måste ske i trycket, annars visar iOS ingen fråga.
  const retry = useRef<(() => void) | null>(null);
  const [retries, setRetries] = useState(0);
  const metrics = useRef<CameraMetrics>({ firstFrameMs: null, fps: null, heapMB: null, restarts: 0, orientation: props.orientation, compass: false, video: "" });
  // Zoom: teleobjektivet väljer en zoom ur avståndet; spelaren kan ändra den med reglaget till höger (Per). null = automatisk.
  const [userZoom, setUserZoom] = useState<number | null>(null);
  const zoom = userZoom ?? teleZoom(props.target.distM, props.target.heightM);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // --- Kamerans ström: startas när vyn monteras och när sidan blir synlig igen; stoppas när den döljs eller stängs. ---
  useEffect(() => {
    let cancelled = false;
    const t0 = performance.now();
    const start = async (why: string) => {
      stopStream(stream.current);
      stream.current = null;
      try {
        const s = await openRearCamera();
        if (cancelled) { stopStream(s); return; }
        stream.current = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play().catch(() => undefined);
        const settings = s.getVideoTracks()[0]?.getSettings?.();
        metrics.current.video = settings ? `${settings.width}×${settings.height}` : "";
        if (metrics.current.firstFrameMs == null) metrics.current.firstFrameMs = Math.round(performance.now() - t0);
        else metrics.current.restarts++;
        propsRef.current.onLog?.("camera_start", { why, video: metrics.current.video });
        setError(null);
      } catch (e) {
        const kind = cameraErrorKind(e);
        propsRef.current.onLog?.("camera_error", { kind, name: (e as { name?: string })?.name, message: String((e as Error)?.message ?? e) });
        if (!cancelled) setError(kind);
      }
    };
    void start("open");
    retry.current = () => void start("retry");
    const vis = () => {
      if (document.hidden) { stopStream(stream.current); stream.current = null; propsRef.current.onLog?.("camera_hidden"); }
      else void start("visible");
    };
    // Svart ström efter bakgrund (iOS): begär om, högst var tredje sekund.
    const watchdog = setInterval(() => {
      if (!document.hidden && stream.current && streamLooksDead(stream.current, video.current)) void start("dead_stream");
    }, 3000);
    document.addEventListener("visibilitychange", vis);
    return () => { cancelled = true; clearInterval(watchdog); document.removeEventListener("visibilitychange", vis); stopStream(stream.current); stream.current = null; if (video.current) video.current.srcObject = null; };
  }, []);

  // --- Orientering ---
  useEffect(() => {
    if (props.orientation !== "granted") return;
    const src = createOrientationSource();
    const vis = () => { if (document.hidden) src.stop(); else src.start((s) => { sample.current = s; }); };
    src.start((s) => { sample.current = s; });
    document.addEventListener("visibilitychange", vis);
    return () => { src.stop(); document.removeEventListener("visibilitychange", vis); };
  }, [props.orientation]);

  // --- En bildrutesloop: kurs → placering → utklipp. Vilar när sidan är dold. ---
  useEffect(() => {
    let raf = 0;
    const mountedAt = performance.now();
    let frames = 0, since = mountedAt;
    let lockLogged = false;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      frames++;
      if (now - since >= 1000) {
        metrics.current.fps = Math.round((frames * 1000) / (now - since));
        const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        metrics.current.heapMB = mem ? Math.round(mem.usedJSHeapSize / 1e6) : null;
        frames = 0; since = now;
        propsRef.current.onMetrics?.({ ...metrics.current });
      }
      const P = propsRef.current;
      const tg = P.target;
      const s = sample.current;
      const a = anchor.current;
      let yaw: number | null = null, pitch = 0;
      if (s && s.gyroYawDeg != null) {
        if (s.compassDeg != null && !metrics.current.compass) { metrics.current.compass = true; setHasCompass(true); }
        // Ingen kompass 1,5 s efter öppning: förankra så att djuret står rakt fram där kameran pekar.
        if (!a.anchored && s.compassDeg == null && now - mountedAt > 1500) a.anchor(s.gyroYawDeg, tg.bearingDeg);
        yaw = a.push(s.gyroYawDeg, s.compassDeg, s.tMs);
        if (a.isLocked && !lockLogged) { lockLogged = true; P.onLog?.("camera_anchor", { compass: s.compassDeg != null, yaw: yaw == null ? null : Math.round(yaw), bearing: Math.round(tg.bearingDeg), ms: Math.round(now - mountedAt) }); }
        pitch = pitchFilter.current.push(s.pitchDeg, s.tMs);
      } else if (P.orientation !== "granted") {
        // Inga sensorer: djuret står still rakt fram (ingen gyroförankring).
        yaw = tg.bearingDeg; pitch = 0;
      }
      const box = video.current?.parentElement;
      if (yaw == null || !box) { view.current = { yaw: null, pitch, placement: null }; setHintOnce("searching"); setTurnOnce(null); hide(); return; }
      const z = zoomRef.current;
      const pl = placeAnimal({ bearingDeg: tg.bearingDeg, distM: tg.distM, cameraYawDeg: yaw, cameraPitchDeg: pitch, animalHeightM: tg.heightM, zoom: z, partialOk: tg.partialFrame });
      view.current = { yaw, pitch, placement: pl };
      setHintOnce(pl.inFrame ? null : "out");
      setTurnOnce(turnDirection(pl));
      const W = box.clientWidth, H = box.clientHeight;
      const el = img.current, sh = shadow.current, pe = prevImg.current;
      if (!el || !sh || !pe) return;
      const vw = viewFor(tg.headingDeg, tg.bearingDeg);
      const want = imageFor(tg.images, vw, tg.pose);
      // Posebyten tonas över och sker högst en gång per 1,5 s, så att djuret inte flimrar mellan tillstånd och vinklar.
      const { cur, prev, k } = hold.current.update({ src: want.src, aspect: want.aspect, mirror: mirrored(vw) }, now, reducedMotion());
      shown.current = cur;
      const blur = lookFor(distanceQuality(tg.distM, tg.photoDistM)).blurPx;
      const place = (e: HTMLImageElement, im: Shown, opacity: number) => {
        if (e.getAttribute("src") !== im.src) e.setAttribute("src", im.src);
        const h = pl.heightFrac * H, w = h * im.aspect;
        const x = pl.x * W - w / 2, y = pl.y * H - h;
        e.style.display = "block";
        e.style.width = `${w}px`; e.style.height = `${h}px`;
        e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${im.mirror ? " scaleX(-1)" : ""}`;
        e.style.filter = blur > 0.3 ? `blur(${(blur * 0.6).toFixed(2)}px)` : "";
        e.style.opacity = opacity >= 1 ? "" : opacity.toFixed(3);
      };
      place(el, cur, k);
      if (prev) place(pe, prev, 1 - k); else pe.style.display = "none";
      const h = pl.heightFrac * H, w = h * cur.aspect;
      sh.style.display = "block";
      sh.style.width = `${w * 0.84}px`; sh.style.height = `${Math.max(4, h * 0.12)}px`;
      sh.style.transform = `translate(${(pl.x * W - w * 0.42).toFixed(1)}px, ${(pl.y * H - Math.max(2, h * 0.06)).toFixed(1)}px)`;
    };
    let lastIn = false;
    let lastHint: string | null = "searching";
    const setHintOnce = (h: "searching" | "out" | null) => {
      if (h !== lastHint) { lastHint = h; setHint(h); }
      const inFrame = h === null;
      if (inFrame !== lastIn) { lastIn = inFrame; propsRef.current.onFrame?.(inFrame); }
    };
    let lastTurn: TurnDirection | null = null;
    const setTurnOnce = (d: TurnDirection | null) => { if (d !== lastTurn) { lastTurn = d; setTurn(d); } };
    const hide = () => { for (const e of [img.current, prevImg.current, shadow.current]) if (e) e.style.display = "none"; };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const shoot = async () => {
    const v = video.current, box = v?.parentElement;
    const pl = view.current.placement;
    if (!v || !box || !v.videoWidth || busy) return;
    setBusy(true);
    try {
      const tg = props.target;
      const z = zoomRef.current;
      const aspect = box.clientWidth / box.clientHeight;
      const size = outputSize(visibleCrop(v.videoWidth, v.videoHeight, aspect, z));
      const canvas = document.createElement("canvas");
      canvas.width = size.w; canvas.height = size.h;
      const ctx = canvas.getContext("2d")!;
      const q = distanceQuality(tg.distM, tg.photoDistM);
      const look = lookFor(q);
      // Fotot tas med bilden som visas (inte en pose som ännu inte har hunnit tonas in).
      const vw = viewFor(tg.headingDeg, tg.bearingDeg);
      const im = shown.current ?? { ...imageFor(tg.images, vw, tg.pose), mirror: mirrored(vw) };
      let animal: Parameters<typeof drawComposite>[3]["animal"] = null;
      if (pl) animal = { img: await loadImage(im.src), imgAspect: im.aspect, x: pl.x, y: pl.y, heightFrac: pl.heightFrac, mirror: im.mirror, blurPx: look.blurPx * (size.h / box.clientHeight) * 0.6, shadow: true };
      drawComposite(ctx, size.w, size.h, { video: v, videoW: v.videoWidth, videoH: v.videoHeight, viewAspect: aspect, zoom: z, animal, grain: look.grain, makeCanvas: (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; } });
      const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
      if (!blob) throw new Error("toBlob failed");
      props.onLog?.("photo", { bytes: blob.size, w: size.w, h: size.h, zoom: z, inFrame: pl?.inFrame ?? false });
      props.onShot({ blob, width: size.w, height: size.h, placement: pl ?? { x: 0.5, y: 0.5, heightFrac: 0, offAxisDeg: 180, inFrame: false }, zoom: z, quality: q });
    } catch (e) {
      props.onLog?.("photo_error", { message: String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="camview" role="dialog" aria-modal="true" aria-label={t("camera.shutter")} data-testid="camera">
      <div className="cam-stage">
        <video ref={video} className="cam-video" playsInline muted autoPlay style={{ transform: `scale(${zoom})` }} />
        <div ref={shadow} className="cam-shadow" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={prevImg} className="cam-animal" alt="" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={img} className="cam-animal" alt="" data-testid="cam-animal" />
        <div className="cam-look" aria-hidden="true" />
      </div>
      <div className="cam-top">
        <span className="chip">{t("camera.zoom", { z: zoom.toFixed(1) })}</span>
        {!error && !hasCompass && props.orientation === "granted" && <span className="chip warn">{t("camera.noCompass")}</span>}
        {!error && props.orientation === "denied" && <span className="chip warn">{t("camera.orientationDenied")}</span>}
      </div>
      <div className="cam-zoom">
        <span aria-hidden="true">+</span>
        <input type="range" min={1} max={USER_MAX_ZOOM} step={0.1} value={zoom} onChange={(e) => setUserZoom(Number(e.target.value))} aria-label={t("camera.zoomLabel")} aria-valuetext={t("camera.zoom", { z: zoom.toFixed(1) })} data-testid="cam-zoom" />
        <span aria-hidden="true">−</span>
      </div>
      {error && (error === "denied" || error === "other"
        ? <button className="toast cam-retry" role="alert" data-testid="cam-retry" onClick={() => { setRetries((n) => n + 1); props.onLog?.("camera_retry", { kind: error }); retry.current?.(); }}>
            {t(`camera.error.${error}`)}<br /><strong>{t("camera.retry")}</strong>{retries > 0 && <><br /><span className="muted">{t("camera.retryHelp")}</span></>}
          </button>
        : <div className="toast" role="alert">{t(`camera.error.${error}`)}</div>)}
      {/* Djuret utanför bild: en pil vid bildkanten visar åt vilket håll telefonen ska vridas (texten finns kvar för skärmläsare). */}
      {!error && hint === "out" && turn && (
        <div className={`cam-arrow cam-arrow-${turn}`} data-testid="cam-arrow" data-dir={turn}>
          <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M17 8 L33 24 L17 40" /></svg>
          <span className="sr-only" role="status">{t(`camera.turn.${turn}`)}</span>
        </div>
      )}
      {/* Bara status (för svag GPS), inga instruktioner (Per 2026-12-25); pilarna visar vart man ska vända telefonen. */}
      {!error && props.blockedReason && <div className="cam-hint" role="status" data-testid="cam-hint">{props.blockedReason}</div>}
      <span className="sr-only" role="status">{!error && hint === "out" && !turn ? t("camera.outOfFrame") : !error && hint === "searching" ? t("camera.searching") : ""}</span>
      <div className="cam-bottom">
        <button className="xbtn" onClick={props.onClose} aria-label={t("camera.close")}><Icon name="close" /></button>
        <button className="shutter" onClick={shoot} disabled={!props.canShoot || !!error || busy} aria-label={t("camera.shutter")} data-testid="shutter" />
        <span style={{ width: 40 }} />
      </div>
    </div>
  );
}

function imageFor(images: AnimalImages, v: View, pose: Pose): AnimalImage {
  const set = v === "front" ? images.front : v === "back" ? images.back : v === "quarter_left" || v === "quarter_right" ? images.quarter ?? images.side : images.side;
  return set[pose] ?? set.calm;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
}

/** Anropas i klickhanteraren som öppnar kameran (iOS kräver en användargest för rörelsesensorerna). */
export async function prepareCameraView(): Promise<OrientationStatus> {
  return createOrientationSource().requestPermission();
}
