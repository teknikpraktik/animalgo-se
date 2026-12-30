"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { levelForArea } from "@/engine/levels";
import { cameraCloseReason, shutterState } from "@/play/cameraRules";
import { photoRange, isSecret, sizeOf, type SizeClass, SPECIES, type SpeciesId } from "@/engine/species";
import type { PhotoPreview, PhotoResult, ResidentView, WalkSummary } from "@/play/session";
import { trackOf, trackScale } from "@/config/tracks";
import { useRouter } from "next/navigation";
import { CameraView, prepareCameraView, type CameraTarget, type ShotResult } from "../_client/CameraView";
import { FishingView, type FishingTarget } from "../_client/FishingView";
import { animalImages, animalManifest, type AnimalManifest } from "../_client/animalImages";
import { Modal } from "../_client/Modal";
import { NameDialog } from "../_client/NameDialog";
import { Icon } from "../_client/icons";
import { useLang, useT } from "../_client/i18n";
import type { OrientationStatus } from "../_client/orientationSource";
import { mapCompass } from "../_client/mapCompass";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { shareOrDownload } from "../_client/share";
import { audio } from "../_client/audio";
import { NOUNS } from "@/i18n/nouns";
import { cameraPose, displayHeading } from "@/camera/pose";
import { PHOTO_MOMENT, momentEndsMs, photoMoment, type MomentPlan } from "@/play/photoMoment";
import { modeOf } from "@/config/modes";
import { reducedMotion } from "../_client/motion";
import { useVoiceGuide } from "../_client/useVoiceGuide";
import type { HelpSituation } from "@/audio/voice";
import type { MessageKey } from "@/i18n";


const GameMap = dynamic(() => import("../_client/GameMap"), { ssr: false });


/** Artnamn mitt i en mening ("Reservatet räcker nu för lodjur"): gemen begynnelsebokstav. Först i meningen: versal. */
const sentenceName = (name: string, first: boolean) => (first ? name : name.charAt(0).toLocaleLowerCase("sv") + name.slice(1));

const fmtHa = (m2: number) => (m2 / 10_000).toLocaleString("sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: m2 < 100_000 ? 1 : 0 });

/** Djurets spår på kartan. */
const mapTrack = (sp: SpeciesId) => ({ group: trackOf(sp), scale: trackScale(sp) });
/** Vad djuret gör, för kortet. */
const stateOf = (a: { state: string }): "calm" | "alert" | "flee" | "leave" => (a.state === "flee" ? "flee" : a.state === "alert" ? "alert" : a.state === "leave" ? "leave" : "calm");


/** Promenaden: kartan är spelet, allt annat ett tryck bort (spec: UX). */
export function Walk() {
  const t = useT();
  const ctx = useSession();
  const v = useWalkView();
  const [follow, setFollow] = useState(true);
  // Kompass upp är standard (kartan vrider sig när man vänder sig); utan kompass används färdriktningen från GPS.
  const [trackUp, setTrackUp] = useState(true);
  const gpsHeading = useRef<number | null>(null);
  gpsHeading.current = v?.headingDeg ?? null;
  const getHeading = useCallback(() => mapCompass.heading() ?? gpsHeading.current, []);
  useEffect(() => { mapCompass.start(); }, []);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [menu, setMenu] = useState(false);
  const [summary, setSummary] = useState<WalkSummary | null>(null);
  const router = useRouter();
  const { lang } = useLang();
  // En promenad är igång eller avslutad: en sparad (t.ex. efter omstart eller profilbyte) fortsätter direkt när kartan visas.
  const resumed = useRef(false);
  useEffect(() => {
    if (ctx && v?.stage === "paused" && !resumed.current) { resumed.current = true; void ctx.session.start(); }
    if (v?.stage === "walking") resumed.current = false;
  }, [ctx, v?.stage]);
  const needle = useRef<HTMLSpanElement>(null);
  const [camera, setCamera] = useState<{ id: string; orientation: OrientationStatus } | null>(null);
  /** Röstguidningens situationshjälp (sätts nedan; en ref så att tidigare effekter kan anropa den). */
  const helpRef = useRef<(s: HelpSituation) => void>(() => undefined);
  const [target, setTarget] = useState<CameraTarget | null>(null);
  const [result, setResult] = useState<{ r: PhotoResult | null; url: string; blob: Blob; missed: boolean } | null>(null);
  /** Fotoögonblicket mellan avtryckaren och resultatrutan; `r` är odefinierad medan fotot sparas. */
  const [moment, setMoment] = useState<{ url: string; r: PhotoPreview | undefined; named: boolean } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const lastClosure = useRef<number | null>(null);
  const [manifest, setManifest] = useState<AnimalManifest | null>(null);
  const soundOn = useSyncExternalStore(audio.subscribe, () => audio.enabled, () => true);
  useEffect(() => { void animalManifest().then(setManifest); }, []);

  // Ny yta: kort meddelande med hektartal.
  useEffect(() => {
    const c = v?.lastClosure;
    if (!c || c.id === lastClosure.current) return;
    const first = lastClosure.current === null && Date.now() - c.atMs > 5000;
    lastClosure.current = c.id;
    if (first) return;
    setToast(t(c.kind === "grew" ? "walk.reserveGrew" : "walk.reserveNew", { ha: c.ha.toLocaleString("sv-SE", { maximumFractionDigits: 1 }) }));
    const h = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(h);
  }, [v?.lastClosure, t]);

  // Kamerans mål följer djuret. Kameran stängs om djuret kommer utom räckhåll, flyr eller går iväg (Per), och om spelaren springer
  // (spec: Säkerhet för barn).
  /** När djuret kom i kamerans bild (null = inte i bild). Styr lätet i kameran. */
  const inFrameSince = useRef<number | null>(null);
  useEffect(() => { inFrameSince.current = null; if (camera && ctx) ctx.session.cameraOpened(); }, [camera, ctx]);
  /** Djuret har inte synts i kameran på en stund: situationshjälp (röstguidningen). */
  const outOfFrame = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchFrame = useCallback((inFrame: boolean) => {
    if (outOfFrame.current) clearTimeout(outOfFrame.current);
    outOfFrame.current = inFrame ? null : setTimeout(() => helpRef.current("out_of_frame"), 3000);
  }, []);
  useEffect(() => { if (!camera) return; watchFrame(false); return () => { if (outOfFrame.current) clearTimeout(outOfFrame.current); }; }, [camera, watchFrame]);
  useEffect(() => {
    if (!camera || !ctx) return;
    const upd = () => {
      const c = ctx.session.cameraTarget(camera.id);
      // Den öppna kameran är förlåtande: den stängs först efter stängningsavståndet, eller om djuret flyr eller går iväg (cameraRules).
      const why = cameraCloseReason(c, undefined, c ? photoRange(c.species).closeM : undefined);
      if (why || !c) {
        ctx.session.logEvent("camera_lost", { id: camera.id, state: c?.state ?? "missing", distM: c ? Math.round(c.distM) : null });
        setCamera(null);
        helpRef.current("camera_lost");
        // Förklaringen som text bara i vuxenläget (barnen hör rösten), och bara när djuret kom för långt bort: flykten syns på kartan.
        if (textHelpRef.current && why === "far") { setToast(t("camera.lost")); setTimeout(() => setToast(null), 4000); }
        return;
      }
      const sp = SPECIES[c.species];
      const images = animalImages(manifest, c.species, c.variant); // en variant ritas med egna bilder (fas 3, 1D)
      if (!images) return;
      // Bilden följer djurets tillstånd; ett vaksamt djur vänder sig mot spelaren (plan fas 3, 1C, bara visuellt).
      setTarget({ bearingDeg: c.bearingDeg, distM: c.distM, headingDeg: displayHeading(c.state, c.headingDeg, c.bearingDeg), heightM: sp.heightM, photoDistM: photoRange(c.species).blurRefM, ...(isSecret(c.species) ? { partialFrame: true } : {}), pose: cameraPose(c.state), images });
      if (inFrameSince.current != null) ctx.session.cameraCall(camera.id, Date.now() - inFrameSince.current, audio.speaking);
    };
    upd();
    const h = setInterval(upd, 250);
    return () => clearInterval(h);
  }, [camera, ctx, manifest, t]);
  // Fiskeknappen (fiske, Per 2026-12-26): syns vid en fiskeplats (`engine/fishing.ts`). Kameraknappen går före när ett djur är inom
  // fotoavstånd. Vyn behåller platsen den öppnades för, så att GPS-brus inte stänger den.
  const [fishing, setFishing] = useState<FishingTarget | null>(null);
  const spot = v?.fishing?.kind === "spot" ? v.fishing : null;
  // Springer spelaren stängs kameran som förut (cameraRules), och fiskevyn likaså.
  useEffect(() => { if (camera && cameraCloseReason({ state: "calm", distM: 0 }, v?.tempo) === "run") setCamera(null); }, [camera, v?.tempo]);
  useEffect(() => { if (fishing && cameraCloseReason({ state: "calm", distM: 0 }, v?.tempo) === "run") setFishing(null); }, [fishing, v?.tempo]);
  // Avtryckaren i den öppna kameran: låst bara av för svag GPS, inte av att ett annat djur är närmare (2026-12-24).
  const shutter = shutterState(v?.quality ?? "unavailable");

  // Arter man redan fotograferat visas med namn; andra är "okänt djur" (upptäckten är en del av spelet).
  // Arten är alltid en hemlighet på kartan (Per, 2026-12-05): ett frågetecken, aldrig artnamnet, också för arter man fotograferat förut.
  // Den syns först i kameran. Undantaget är en individ man redan fotograferat (grön ring med bilden).
  const animals = useMemo(() => (v?.animals ?? []).map((a) => ({ id: a.id, lat: a.lat, lon: a.lon, state: a.state, rarity: SPECIES[a.species].rarity, escape: SPECIES[a.species].escape, headingDeg: a.headingDeg, known: false, track: mapTrack(a.species), ...(a.resident ? { resident: true } : {}), ...(a.name ? { name: a.name } : {}), ...(a.caught ? { caught: true, img: animalImages(manifest, a.species, a.variant)?.side.calm.src } : {}), label: (a.caught ? t("animal.caughtNear", { species: `${a.name ? `${a.name}, ` : ""}${t(`species.${a.species}`)}`, m: Math.round(a.distM) }) : t("walk.animalNear", { species: `${a.name ? `${a.name}, ` : ""}${isSecret(a.species) ? t("animal.unknownSize.giant") : t("animal.unknown")}`, m: Math.round(a.distM) })) + (a.resident ? `, ${t("animal.lives")}` : "") })), [v?.animals, t, manifest]);
  // Tryck på ett djur: ett kort med vad det är, hur långt bort och vad det gör. Stängs efter 6 s, vid tryck eller när djuret är borta.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedAnimal = picked ? v?.animals.find((a) => a.id === picked && a.state !== "gone") ?? null : null;
  /** Arten, eller storleken så länge individen inte är fotograferad. */
  // En art som redan är fotograferad har sitt namn i Mina reservat, så den har det på kortet också när just den här individen inte är fotad.
  const pickedResident = pickedAnimal?.resident ? v?.residents.find((r) => r.id === pickedAnimal.id) ?? null : null;
  const pickedKind = pickedAnimal ? (pickedAnimal.caught || pickedResident?.species ? t(`species.${pickedAnimal.species}`) : t(`animal.unknownSize.${sizeOf(pickedAnimal.species)}`)) : null;
  /** Namnrutan för ett djur som bor i reservatet. */
  const [naming, setNaming] = useState<{ r: ResidentView; kind: string; img?: string } | null>(null);
  useEffect(() => { if (!picked) return; const h = setTimeout(() => setPicked(null), 10_000); return () => clearTimeout(h); }, [picked]);
  // Tips första gången spår och djur syns (en gång per telefon).
  const [hint, setHint] = useState<string | null>(null);
  /** Förklaringen som visas som text (vuxenläget, en gång per telefon); rösten och övriga tips finns bara för skärmläsare. */
  const [shownHint, setShownHint] = useState<string | null>(null);
  const textHelp = modeOf(v?.profile).textHelp;
  const textHelpRef = useRef(textHelp);
  textHelpRef.current = textHelp;
  const hasTrail = (v?.trails.length ?? 0) > 0, hasAnimal = (v?.animals.length ?? 0) > 0;
  // Röstguidningen (plan fas 3, 1F): bara när språket har röst. Det som sägs visas i tipsrutan.
  const voice = useVoiceGuide({ profile: v?.profile ?? null, lang, walkId: v?.walk?.id ?? null, caption: setHint, text: (id) => t(id as MessageKey) });
  const help = voice.help;
  helpRef.current = help;
  useEffect(() => { if (hasTrail) help("trail"); }, [hasTrail, help]);
  useEffect(() => { if (hasAnimal) help("animal"); }, [hasAnimal, help]);
  const ready = !!v?.photoTarget?.ready;
  useEffect(() => { if (ready) help("camera_ready"); }, [ready, help]);
  // Ett djur blir vaksamt eller flyr.
  const states = useRef(new Map<string, string>());
  useEffect(() => {
    const prev = states.current, next = new Map<string, string>();
    for (const a of v?.animals ?? []) {
      next.set(a.id, a.state);
      const was = prev.get(a.id);
      if (was && was !== a.state && (a.state === "alert" || a.state === "flee")) help(a.state);
    }
    states.current = next;
  }, [v?.animals, help]);
  useEffect(() => {
    const key = hasAnimal ? "animal" : hasTrail ? "trail" : null;
    // Med röstguidning (barnläget) sköter rösten tipsen om spår och djur.
    if (!key || hint || shownHint || voice.guiding) return;
    try { if (localStorage.getItem(`animal-go.hint.${key}`)) return; localStorage.setItem(`animal-go.hint.${key}`, "1"); } catch { return; }
    setHint(t(`hint.${key}`));
    if (textHelp) setShownHint(t(`hint.${key}`));
  }, [hasTrail, hasAnimal, hint, shownHint, t, voice.guiding, textHelp]);
  useEffect(() => { if (!shownHint) return; const h = setTimeout(() => setShownHint(null), 8000); return () => clearTimeout(h); }, [shownHint]);
  useEffect(() => { if (!hint) return; const h = setTimeout(() => setHint(null), 7000); return () => clearTimeout(h); }, [hint]);
  const reserves = useMemo(() => (v?.reserves ?? []).map((r) => r.rings), [v?.reserves]);
  const reserveLevels = useMemo(() => (v?.reserves ?? []).map((r) => levelForArea(r.areaM2)), [v?.reserves]);
  const areaRes = useMemo(() => {
    const rs = v?.reserves ?? [];
    return rs.find((r) => r.id === v?.levelInfo?.id) ?? rs.reduce<(typeof rs)[number] | null>((a, r) => (!a || r.areaM2 > a.areaM2 ? r : a), null);
  }, [v?.reserves, v?.levelInfo?.id]);
  const trails = useMemo(() => (v?.trails ?? []).map((x) => ({ id: x.id, rarity: SPECIES[x.species].rarity, track: mapTrack(x.species), points: x.points })), [v?.trails]);
  const sightings = useMemo(() => (v?.sightings ?? []).map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, label: t(`species.${x.species}`) })), [v?.sightings, t]);
  // Meddelanden från sessionen (inflyttning, ny nivå, observation).
  const lastNotice = useRef<number | null>(null);
  useEffect(() => {
    const n = v?.notice;
    if (!n || n.id === lastNotice.current) return;
    lastNotice.current = n.id;
    const vars: Record<string, string | number> = { ...n.vars };
    if (typeof vars.species === "string") vars.species = sentenceName(t(`species.${vars.species as SpeciesId}`), t(n.key).startsWith("{species}"));
    if (typeof vars.size === "string") vars.animal = t(`animal.unknownSize.${vars.size as SizeClass}`).toLowerCase();
    if (typeof vars.dir === "string") vars.dir = t(`dir.${vars.dir as "N"}`);
    setToast(t(n.key, vars));
    // Marken skakar: vibration där telefonen stöder det (inte iOS Safari).
    if (n.key === "walk.secretMovedIn") try { navigator.vibrate?.([300, 120, 300, 120, 600]); } catch { /* inget stöd */ }
    const h = setTimeout(() => setToast(null), n.key === "walk.secretMovedIn" ? 8000 : 5000);
    return () => clearTimeout(h);
  }, [v?.notice, t]);
  const closure = useMemo(() => (v?.lastClosure ? { id: v.lastClosure.id, pieces: v.lastClosure.pieces } : null), [v?.lastClosure]);

  // Kameraknappen (Per, 2026-12-04): syns när man är inom fotoavståndet och öppnar kameran direkt, utan att man behöver stå still.
  // Sensorbehörigheten (iOS) begärs i själva trycket, eftersom den kräver en gest.
  const [opening, setOpening] = useState(false);
  const openCamera = () => {
    if (!v?.photoTarget?.ready || opening) return;
    const id = v.photoTarget.id;
    setOpening(true);
    void prepareCameraView().then((orientation) => { setOpening(false); setCamera({ id, orientation }); });
  };
  // Kartan vrids efter telefonens kompass (Per). iOS kräver en gest för behörigheten: den frågas när promenaden startas, och dessutom vid
  // första tryck på kartsidan om kompassen inte ger någon kurs (t.ex. när appen öppnats igen och promenaden fortsatt utan tryck).
  useEffect(() => {
    const onTap = () => { if (mapCompass.heading() == null && mapCompass.status() !== "denied") void mapCompass.requestPermission(); };
    document.addEventListener("touchend", onTap, true);
    document.addEventListener("click", onTap, true);
    return () => { document.removeEventListener("touchend", onTap, true); document.removeEventListener("click", onTap, true); };
  }, []);
  // Saknas kompassen efter 3 s (behörigheten inte given eller nekad) visas en knapp; kartan vrids under tiden efter gångriktningen.
  const [compassOff, setCompassOff] = useState<null | "ask" | "denied">(null);
  const walking = v?.stage === "walking";
  useEffect(() => {
    if (!trackUp || !walking || !ctx) { setCompassOff(null); return; }
    const since = Date.now();
    let logged = false;
    const iv = setInterval(() => {
      const ok = mapCompass.heading() != null, st = mapCompass.status();
      if (!logged && (ok || Date.now() - since > 3000)) { logged = true; ctx.session.logEvent("map_compass", { ok, status: st, ms: Date.now() - since }); }
      setCompassOff(ok || Date.now() - since < 3000 ? null : st === "denied" ? "denied" : st === "unknown" ? "ask" : null);
    }, 1000);
    return () => clearInterval(iv);
  }, [trackUp, walking, ctx]);

  if (!ctx || !v || v.stage === "loading") return (
    // eslint-disable-next-line @next/next/no-img-element
    <main className="loading" role="status"><img className="logo" src="/brand/logotyp-1.webp" width={144} height={144} alt="" />{t("walk.loading")}</main>
  );
  const s = ctx.session;

  // Fotoögonblicket (plan fas 3, 1E): fotot fryses med en kort blixt, frågetecknet tonas över i artens namn, sedan resultatrutan.
  // Högst ett ljud efter avtryckaren, när namnet visas (aldrig samtidigt med avtryckaren).
  const onShot = async (shot: ShotResult) => {
    audio.play({ kind: "shutter", pan: 0, gain: 0.7 });
    const id = camera?.id;
    setCamera(null);
    if (!id) return;
    const t0 = performance.now(), url = URL.createObjectURL(shot.blob);
    voice.busy.current = true;
    setMoment({ url, r: undefined, named: false });
    // Namnet visas så fort fotot är bedömt (före sparandet) och står kvar minst minNameMs, hur länge sparandet än tar.
    let plan: MomentPlan | null = null;
    const rated = (pre: PhotoPreview) => {
      plan = photoMoment(pre, modeOf(v.profile), voice.active);
      const p = plan;
      setMoment((m) => m && { ...m, r: pre });
      setTimeout(() => {
        setMoment((m) => m && { ...m, named: p.reveal });
        if (p.sound === "signature") audio.play({ kind: "chime", pan: 0, gain: 0.7 });
        if (p.sound === "name") voice.speakName(pre.species);
        if (p.vibrate) navigator.vibrate?.(PHOTO_MOMENT.vibrateMs);
      }, Math.max(0, PHOTO_MOMENT.nameAtMs - (performance.now() - t0)));
    };
    const r = await s.photo(id, shot, rated);
    const reveal = (plan as MomentPlan | null)?.reveal ?? false;
    setTimeout(() => {
      voice.busy.current = false;
      setMoment(null);
      setResult({ r, url, blob: shot.blob, missed: !r || !r.inFrame });
      if (!r || !r.inFrame) help("missed");
    }, Math.max(0, momentEndsMs(reveal) - (performance.now() - t0)));
  };

  return (
    <main className="mapshell" onPointerDown={(e) => {
      audio.unlock(); void s.enableMotion();
      // Ett tryck utanför djurkortet eller tipset stänger det (Per). Ett tryck på ett djur öppnar i stället dess kort.
      const el = e.target as Element;
      if (!el.closest?.('.animalcard, [data-testid="animal"]')) setPicked(null);
      if (!el.closest?.(".toast.hint")) { setHint(null); setShownHint(null); }
    }}>
      <GameMap player={v.pos} accuracyM={v.accuracyM} heading={v.headingDeg} getHeading={getHeading} trackUp={trackUp} follow={follow} onUserMove={() => setFollow(false)} scale track={v.trackMap} reserves={reserves} reserveLevels={reserveLevels} closure={closure} animals={animals} sightings={sightings} trails={trails} onAnimalTap={setPicked} needle={needle} />
      <div className="statusbar" data-testid="status">
        {/* GPS-status visas bara när den är för dålig för att spela. */}
        {v.stage === "walking" && (v.quality === "poor" || v.quality === "unavailable") && <span className={`gps q-${v.quality}`} data-testid="gps-warn">{t(`gps.quality.${v.quality}`)}</span>}
        <span className="spacer" />
        {areaRes && (
          // Reservatet man står i, annars det största (Per 2026-12-06: varje reservat räknas för sig). Ett tryck öppnar Mina reservat.
          <Link className="chip chiplink" href={`/reserves#r=${encodeURIComponent(areaRes.id)}`} data-testid="area" aria-label={t("walk.areaAria", { ha: fmtHa(areaRes.areaM2), level: levelForArea(areaRes.areaM2) })}>
            {levelForArea(areaRes.areaM2) > 0 ? t("walk.areaLevel", { ha: fmtHa(areaRes.areaM2), level: levelForArea(areaRes.areaM2) }) : t("walk.area", { ha: fmtHa(areaRes.areaM2) })}
          </Link>
        )}
        <button className={`iconbtn ${menu ? "open" : ""}`} onClick={() => setMenu((x) => !x)} aria-label={t("walk.menu")} aria-expanded={menu} aria-haspopup="menu" data-testid="menu"><Icon name={menu ? "close" : "menu"} /></button>
      </div>
      {v.gpsError && <div className="toast" role="alert">{t(`gps.error.${v.gpsError}`)}</div>}
      {!v.gpsError && v.stage === "walking" && !v.pos && <div className="toast">{t("map.locating")}</div>}
      {v.stage === "walking" && v.env === "loading" && v.pos && <div className="toast subtle">{t("walk.envLoading")}</div>}
      {v.stage === "walking" && v.env === "missing" && <div className="toast" role="alert">{t("walk.envMissing")}</div>}
      {v.storage === "none" && <div className="toast" role="alert">{t("walk.noStorage")}</div>}
      {toast && <div className="toast good" role="status" data-testid="reserve-toast">{toast}</div>}
      {shownHint && !toast && !pickedAnimal && <button className="toast hint" onClick={() => setShownHint(null)} data-testid="hint">{shownHint}</button>}
      {/* Inga uppmaningar på skärmen (Per 2026-12-25: barnen kan oftast inte läsa; rösten och bilderna räcker). I vuxenläget visas bara
          förklaringarna ovan, där spelet annars är svårt att förstå. Tipset och rösten finns för skärmläsare, som en dold levande region. */}
      <div className="sr-only" aria-live="polite">{hint && !toast && !pickedAnimal ? hint : ""}</div>
      {pickedAnimal && pickedKind && (
        <div className={`animalcard ${isSecret(pickedAnimal.species) ? "diamond" : ""}`} data-testid="animal-card">
          <button className="cardmain" onClick={() => setPicked(null)}>
            <b className="cardname">{pickedAnimal.name ?? pickedKind}{pickedAnimal.caught && <span className="chip good"> {t("animal.caught")}</span>}</b>
            <span>{pickedAnimal.name ? `${pickedKind} · ` : ""}{t("animal.distance", { m: Math.round(pickedAnimal.distM) })} · {t(`animal.state.${stateOf(pickedAnimal)}`)}</span>
            {pickedAnimal.resident && <span className="cardhome">{t(pickedResident?.species || pickedAnimal.name ? "animal.livesHere" : "animal.livesUnknown")}</span>}
          </button>
          {/* Bara djur som bor i reservatet kan få namn, inte de som kommer och går, och först när arten är fotograferad (Per 2026-12-30). */}
          {pickedResident?.species && <button className="btn small" onClick={() => { setNaming({ r: pickedResident, kind: pickedKind, img: animalImages(manifest, pickedAnimal.species, pickedAnimal.variant)?.side.calm.src }); setPicked(null); }} data-testid="card-name"><Icon name="pen" />{t(pickedAnimal.name ? "reserves.rename" : "reserves.giveName")}</button>}
        </div>
      )}
      {naming && <NameDialog r={naming.r} kind={naming.kind} img={naming.img} onClose={() => setNaming(null)} onSave={(n) => { void ctx?.session.nameResident(naming.r.id, n); setNaming(null); }} />}

      {v.stage === "walking" && compassOff && (
        <button className="compasshint" onClick={() => { void mapCompass.requestPermission(); }} data-testid="compass-hint">{t(compassOff === "denied" ? "map.compassDenied" : "map.compassAsk")}</button>
      )}
      {v.stage === "walking" && (
        <button className={`compassbtn ${follow ? "on" : ""}`} onClick={() => { if (trackUp) void mapCompass.requestPermission(); setFollow(true); }} aria-pressed={follow} aria-label={t("map.follow")} data-testid="follow">
          <span ref={needle} className="needle"><span className="n" /><span className="s" /></span>
        </button>
      )}
      {/* Introduktionen med röst erbjuds en gång per profil (plan fas 3, 1F), bara när språket har röst. */}
      {v.stage === "idle" && voice.introOffer && (
        <div className="toast hint intro-offer" data-testid="intro-offer">
          <span>{t("voice.introOffer")}</span>
          <span className="intro-actions">
            <button className="btn small" onClick={() => { audio.unlock(); void voice.playIntro(); }} data-testid="intro-listen">{t("voice.introListen")}</button>
            <button className="btn small" onClick={voice.skipIntro} data-testid="intro-skip">{t("voice.introSkip")}</button>
          </span>
        </div>
      )}
      <div className="controls">
        {v.stage === "idle" && <button className="btn primary" onClick={() => { audio.unlock(); void mapCompass.requestPermission(); void s.start(); }} data-testid="start">{t("walk.start")}</button>}
        {v.stage === "walking" && (
          <>
            {spot && !camera && !fishing && !v.photoTarget && (
              <button className="btn camera ready fishbtn" onClick={() => { audio.unlock(); setFishing({ distM: spot.distM, bearingDeg: spot.bearingDeg, tier: spot.tier, water: spot.water }); }} data-testid="fish-btn" aria-label={t("fishing.open")}>
                <Icon name="fish" />
              </button>
            )}
            {v.photoTarget && !camera && (
              <button className={`btn camera ${v.photoTarget.ready ? "ready" : ""}`} onClick={openCamera} disabled={!v.photoTarget.ready} data-testid="camera-btn" data-why={v.photoTarget.why ?? "ready"} aria-label={v.photoTarget.ready ? t("walk.camera") : t("walk.gpsTooWeak")}>
                <Icon name="camera" />
                {!v.photoTarget.ready && <span className="camlabel">{t("walk.gpsTooWeak")}</span>}
              </button>
            )}
          </>
        )}
      </div>

      {menu && (
        <>
          {/* Rullgardinsmeny under menyknappen; ett tryck utanför stänger den. */}
          <div className="dropdown-scrim" onClick={() => setMenu(false)} />
          <div className="dropdown" role="menu" aria-label={t("walk.menu")} data-testid="menu-panel">
            <div className="dd-section">
              <div className="dd-label">{t("menu.mapDirection")}</div>
              <div className="segmented small" role="radiogroup" aria-label={t("menu.mapDirection")}>
                <button role="radio" aria-checked={trackUp} className={trackUp ? "on" : ""} onClick={() => { void mapCompass.requestPermission(); setTrackUp(true); }} data-testid="orient-compass">{t("menu.compassUp")}</button>
                <button role="radio" aria-checked={!trackUp} className={!trackUp ? "on" : ""} onClick={() => setTrackUp(false)} data-testid="orient-north">{t("menu.northUp")}</button>
              </div>
            </div>
            <button className="dd-row" role="switch" aria-checked={soundOn} onClick={() => audio.setEnabled(!soundOn)} data-testid="sound">
              <span>{t("menu.sound")}</span><span className={`switch ${soundOn ? "on" : ""}`} aria-hidden="true"><span /></span>
            </button>
            <div className="dd-sep" />
            <Link className="dd-row" role="menuitem" href="/fieldbook">{t("home.fieldbook")}<Icon name="next" /></Link>
            <Link className="dd-row" role="menuitem" href="/reserves" data-testid="menu-reserves">{t("home.reserves")}<Icon name="next" /></Link>
            <Link className="dd-row" role="menuitem" href="/settings">{t("home.settings")}<Icon name="next" /></Link>
            <Link className="dd-row" role="menuitem" href="/" data-testid="menu-home"><span>{t("menu.home")}<small>{t("menu.homeHint")}</small></span><Icon name="next" /></Link>
            {v.stage === "walking" && (
              <>
                <div className="dd-sep" />
                <button className="dd-row danger" role="menuitem" onClick={() => { setMenu(false); setConfirmEnd(true); }} data-testid="end">{t("menu.endWalk")}</button>
              </>
            )}
          </div>
        </>
      )}
      {summary && (
        <Modal title={t("summary.title")} actions={<button className="btn primary" onClick={() => { setSummary(null); router.push("/"); }} data-testid="summary-ok">{t("summary.ok")}</button>}>
          <div className="summary" data-testid="summary">
            <div><b>{(summary.distanceM / 1000).toLocaleString(lang === "sv" ? "sv-SE" : "en-GB", { maximumFractionDigits: 1 })} km</b><span>{t("summary.distance")}</span></div>
            <div><b>{Math.round(summary.durationS / 60)} min</b><span>{t("summary.time")}</span></div>
            <div><b>{summary.photos}</b><span>{t("summary.photos")}</span></div>
            <div><b>{summary.newSpecies}</b><span>{t("summary.newSpecies")}</span></div>
            <div><b>{fmtHa(summary.addedM2)} ha</b><span>{t("summary.area")}</span></div>
            <div data-testid="summary-total"><b>{(summary.totalWalkedM / 1000).toLocaleString(lang === "sv" ? "sv-SE" : "en-GB", { maximumFractionDigits: 1 })} km</b><span>{t("summary.totalWalked")}</span></div>
          </div>
          {summary.addedM2 <= 0 && summary.distanceM >= 200 && <p data-testid="summary-no-reserve">{t("summary.noReserve")}</p>}
        </Modal>
      )}
      {confirmEnd && (
        <Modal title={t("walk.endConfirm")} onClose={() => setConfirmEnd(false)} actions={<>
          <button className="btn primary" onClick={async () => { setConfirmEnd(false); setSummary(await s.end()); }} data-testid="end-confirm">{t("walk.end")}</button>
          <button className="btn" onClick={() => setConfirmEnd(false)}>{t("common.cancel")}</button>
        </>}><p>{t("walk.endBody")}</p></Modal>
      )}
      {camera && target && (
        <CameraView target={target} orientation={camera.orientation} canShoot={shutter.canShoot}
          blockedReason={shutter.blocked === "gps" ? t("walk.gpsTooWeak") : null}
          onClose={() => setCamera(null)} onShot={onShot} onLog={(e, d) => s.logEvent(e, d)}
          onFrame={(inFrame) => { inFrameSince.current = inFrame ? Date.now() : null; watchFrame(inFrame); }} />
      )}
      {fishing && (
        <FishingView target={fishing} child={modeOf(v.profile).forgivingFishing} textHelp={textHelp} getHeading={getHeading}
          onClose={() => setFishing(null)} onLog={(e, d) => s.logEvent(e, d)}
          pickSpecies={() => s.pickFish(fishing)} recordOf={(sp) => s.fishRecord(sp)}
          onCatch={(sp, shot, g) => s.recordCatch(sp, shot, fishing.distM, g)}
          onLanded={(sp) => { if (modeOf(v.profile).speakSpeciesName) voice.speakName(sp); }} />
      )}
      {moment && (() => {
        const ring = !!moment.r && (moment.r.newSpecies || !!moment.r.newVariant);
        return (
          <div className={`pmoment ${reducedMotion() ? "still" : ""}`} data-testid="photo-moment" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={moment.url} alt="" />
            <div className="pm-flash" />
            <div className={`pm-label ${moment.named ? "named" : ""} ${moment.named && ring ? "ring" : ""} ${moment.named && moment.r && isSecret(moment.r.species) ? "diamond" : ""}`}>
              <span className="pm-q">?</span>
              {moment.r && <span className="pm-name">{t(`species.${moment.r.species}`)}</span>}
            </div>
          </div>
        );
      })()}
      {result && (
        <Modal title={result.r && !result.missed && result.r.discovery ? (result.r.discovery === "known" ? t(NOUNS[lang][result.r.species].neuter ? "result.discovery.knownNeuter" : "result.discovery.known", { species: t(`species.${result.r.species}`) }) : t(`result.discovery.${result.r.discovery}`)) : t("result.title")} onClose={() => { URL.revokeObjectURL(result.url); setResult(null); }} actions={<>
          <button className="btn primary" onClick={() => { URL.revokeObjectURL(result.url); setResult(null); }} data-testid="result-ok">{t("result.continue")}</button>
          <button className="btn" onClick={() => void shareOrDownload(result.blob, `djurfoto-${Date.now()}.jpg`, t("camera.photoTitle"))}>{t("camera.share")}</button>
        </>}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result.url} alt="" className="photo" />
          {result.missed || !result.r ? <p>{t("result.missed")}</p> : (
            <div className="result-discovery" data-testid="result" data-discovery={result.r.discovery ?? ""}>
              {/* Ny art och ny individ: artens namn och en mening om samlingen. Tidigare fotograferad individ: bara meningen. */}
              {result.r.discovery !== "known" ? <b className="result-species">{result.r.name ? `${result.r.name} · ` : ""}{t(`species.${result.r.species}`)}</b> : result.r.name && <b className="result-species">{result.r.name}</b>}
              <p>{(() => {
                const noun = NOUNS[lang][result.r.species];
                if (result.r.discovery === "species") return t(noun.neuter ? "result.firstNeuter" : "result.first", { noun: noun.one });
                if (result.r.discovery === "individual") return t("result.count", { n: result.r.speciesIndividuals, nouns: noun.many });
                return t("result.again");
              })()}</p>
              {result.r.variant && <span className="chip rare">{t("result.variant", { variant: t(`variant.${result.r.variant}` as "variant.dark") })}</span>}
            </div>
          )}
        </Modal>
      )}
    </main>
  );
}
