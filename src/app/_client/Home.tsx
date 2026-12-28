"use client";

import { PHOTO } from "@/engine/config";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_LEVEL, levelForArea } from "@/engine/levels";
import { ladderPos } from "../reserves/Reserves";
import { useEffect, useState, useSyncExternalStore } from "react";
import { versionLabel } from "./build";
import { ALL_SPECIES, SPECIES, isSecret } from "@/engine/species";
import { plural } from "@/i18n";
import { MEDAL } from "@/config/medals";
import { BookDrawing, Icon, IslandDrawing, Medal } from "./icons";
import { LEVELS } from "@/engine/levels";
import { audio } from "./audio";
import { mapCompass } from "./mapCompass";
import { useLang, useT } from "./i18n";
import { installPrompt, isIos, isStandalone } from "./install";
import { Modal } from "./Modal";
import { useSession, useWalkView } from "./SessionProvider";
import { totalWalkedM } from "@/play/session";

/**
 * Startsidans illustration (docs/DESIGN.md). Ett eget namn per version, så att en uppdaterad app alltid hämtar den nya bilden. Breda
 * skärmar använder samma stående bild som vänstersida i ett uppslag; en egen liggande illustration läggs till som en `source` med `media`.
 */
export const HOME_ART = { avif: "/brand/hem-1.avif", webp: "/brand/hem-1.webp", width: 862, height: 1824 } as const;

/** Titelns bokstäver sitter lite ojämnt, som handsatta: lutning i grader och förskjutning i em. */
const TITLE: { ch: string; rot: number; dy: number }[][] = [
  [["A", -3, 0], ["n", 2, .015], ["i", -2, -.01], ["m", 1.5, .015], ["a", -2, 0], ["l", 3, -.015]],
  [["G", -4, 0], ["o", 4, .02]],
].map((line) => line.map(([ch, rot, dy]) => ({ ch: ch as string, rot: rot as number, dy: dy as number })));

/** En promenad som varit inaktiv längre än så här frågas om när appen öppnas (fortsätta eller avsluta), i stället för att öppnas direkt. */
export const STALE_WALK_MS = 3 * 3_600_000;
/** Bara första gången startsidan visas efter att appen öppnats: en pågående promenad öppnas då direkt (inte när man går hit från kartan). */
let launchHandled = false;

/**
 * Startsidan: illustrationen bär sidan. Överst vem som spelar, hjälp och inställningar; titeln på himlen; Utforska och de två platserna
 * Mina djur och Mina reservat i vattnet. Siffrorna finns under spelarens namn och på sina egna sidor. Inga poäng: upptäckten är belöningen.
 */
export function Home() {
  const t = useT();
  const router = useRouter();
  const ctx = useSession();
  const v = useWalkView();
  const [standalone, setStandalone] = useState(true);
  const [ios, setIos] = useState(false);
  const [warn, setWarn] = useState(false);
  const [picker, setPicker] = useState(false);
  const [howto, setHowto] = useState(false);
  const { setLang } = useLang();
  const [install, setInstall] = useState(false);
  const canInstall = useSyncExternalStore(installPrompt.subscribe, installPrompt.available, () => false);
  useEffect(() => { setStandalone(isStandalone()); setIos(isIos()); }, []);

  const go = async () => {
    setWarn(false);
    audio.unlock();
    // Kompassen (kartans rotation) och rörelsesensorn kräver en användargest på iOS: båda frågas här i klicket.
    void mapCompass.requestPermission();
    // Promenaden startas i klicket, sedan kartan.
    if (ctx && v?.stage === "idle") await ctx.session.start();
    router.push("/walk");
  };
  const going = v?.stage === "walking" || v?.stage === "paused";
  // Öppnas appen med en promenad igång kommer man direkt till kartan; efter ett långt uppehåll frågas först.
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!v || v.stage === "loading" || launchHandled) return;
    launchHandled = true;
    if (!going) return;
    if (v.lastActiveAtMs != null && Date.now() - v.lastActiveAtMs > STALE_WALK_MS) setStale(true);
    else router.replace("/walk");
  }, [v, going, router]);
  // I webbläsarläge varnas en gång per sidvisning innan en ny promenad (spec: varnar i Safari-läge).
  const start = () => (!standalone && !going ? setWarn(true) : void go());

  // Räknaren är av de vanliga arterna (ALL_SPECIES: djuren på land och fiskarna); det hemliga djuret (den ullhåriga noshörningen)
  // visas som "+1" i diamant, aldrig som ett tal över totalen.
  const found = (v?.collection.species ?? []).filter((id) => !isSecret(id)).length;
  const secretsFound = (v?.collection.species ?? []).filter(isSecret).length, secretFound = secretsFound > 0;
  const individuals = v?.collection.individuals ?? 0;
  const individualsText = t(`home.individuals.${plural(individuals)}`, { n: individuals });
  const total = ALL_SPECIES.length;
  // Varje reservat räknas för sig (Per 2026-12-06): kortet visar det största reservatet, inte summan.
  const bigM2 = Math.max(0, ...(v?.reserves ?? []).map((r) => r.areaM2));
  const bigLevel = levelForArea(bigM2);
  const haNum = bigM2 / 10_000;
  // Stora reservat i hela hektar, så att värdet ryms på en rad i kortet.
  const ha = haNum.toLocaleString(v?.profile?.lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: haNum >= 100 ? 0 : 1 });
  const km = (totalWalkedM(v ?? { walkedM: 0, walk: null }) / 1000).toLocaleString(v?.profile?.lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  return (
    <main className="home">
      <picture className="home-art">
        <source srcSet={HOME_ART.avif} type="image/avif" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={HOME_ART.webp} width={HOME_ART.width} height={HOME_ART.height} alt="" fetchPriority="high" />
      </picture>
      <div className="hometop">
        {v?.profile && (
          <button className="homeprofile" onClick={() => setPicker(true)} data-testid="profile-chip" aria-label={t("home.profile", { name: v.profile.name })} aria-haspopup="dialog">
            <span className="avatar" aria-hidden="true">{v.profile.name.trim().charAt(0).toLocaleUpperCase("sv") || "?"}</span>
            <span className="name">{v.profile.name}</span>
          </button>
        )}
        <span className="spacer" />
        {!standalone && <button className="homeinstall" onClick={() => setInstall(true)} data-testid="install" aria-haspopup="dialog"><Icon name="install" />{t("install.button")}</button>}
        <button className="iconlink" onClick={() => setHowto(true)} data-testid="howto" aria-label={t("howto.link")}><Icon name="help" /></button>
        <Link className="iconlink" href="/settings" data-testid="home-settings" aria-label={t("home.settings")}><Icon name="gear" /></Link>
      </div>
      <h1 className="title" aria-label={t("app.name")}>
        {TITLE.map((line, i) => (
          <span key={i} className="title-line" aria-hidden="true">
            {line.map((l, j) => <span key={j} style={{ transform: `translateY(${l.dy}em) rotate(${l.rot}deg)` }}>{l.ch}</span>)}
          </span>
        ))}
      </h1>
      <section className="homebottom">
        {going && v?.walk ? (
          <button className="btn primary homego" onClick={() => { audio.unlock(); void mapCompass.requestPermission(); router.push("/walk"); }} data-testid="home-start">
            {t("home.toWalk")}
            <small data-testid="walk-active">{t("home.walkActive", { km: (v.walk.distanceM / 1000).toLocaleString(v.profile?.lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: 1 }), min: Math.max(0, Math.round((Date.now() - v.walk.startedAt) / 60_000)) })}</small>
          </button>
        ) : (
          <button className="btn primary homego" onClick={start} disabled={!ctx} data-testid="home-start">{t("home.startWalk")}</button>
        )}
        <nav className="homenav">
          <Link href="/fieldbook" data-testid="home-fieldbook"><BookDrawing />{t("home.fieldbook")}</Link>
          <Link href="/reserves" data-testid="home-reserves"><IslandDrawing />{t("home.reserves")}</Link>
        </nav>
      </section>
      {stale && v?.walk && (
        <Modal title={t("home.staleTitle", { when: new Date(v.lastActiveAtMs ?? v.walk.startedAt).toLocaleString(v.profile?.lang === "en" ? "en-GB" : "sv-SE", { weekday: "short", hour: "2-digit", minute: "2-digit" }) })} actions={<>
          <button className="btn primary" onClick={() => { setStale(false); audio.unlock(); router.push("/walk"); }} data-testid="stale-continue">{t("home.staleContinue")}</button>
          <button className="btn" onClick={async () => { setStale(false); await ctx?.session.end(); }} data-testid="stale-end">{t("home.staleEnd")}</button>
        </>}><p>{t("home.staleBody")}</p></Modal>
      )}
      {howto && (
        <Modal title={t("howto.title")} onClose={() => setHowto(false)} actions={<button className="btn primary" onClick={() => setHowto(false)}>{t("howto.ok")}</button>}>
          <ol className="howto" data-testid="howto-steps">
            {(["walk", "tracks", "approach", "photo", "reserve", "safety"] as const).map((k, i) => (
              <li key={k}><span className="num" aria-hidden="true">{k === "safety" ? "!" : i + 1}</span><div><b>{t(`howto.${k}.title`)}</b><p>{t(`howto.${k}.body`, { m: PHOTO.rangeM })}</p></div></li>
            ))}
          </ol>
          {/* Samlingen och reservaten (inga poäng eller titlar). Talen kommer ur spelets konfiguration. */}
          <div className="progress-help" data-testid="howto-progress">
            <h3>{t("howto.progress.title")}</h3>
            <p>{t("howto.progress.collection", { total: ALL_SPECIES.length })}</p>
            <table><tbody>
              {/* En rad per metall, med antalet arter (två klasser delar silver). */}
              {(["common", "uncommon", "very_rare"] as const).map((r) => {
                const medal = MEDAL[r], n = ALL_SPECIES.filter((id) => MEDAL[SPECIES[id].rarity] === medal).length;
                return <tr key={medal}><td><Medal rarity={r} />{t(`medal.help.${medal as "bronze" | "silver" | "gold"}`)}</td><td>{t("howto.progress.speciesN", { n })}</td></tr>;
              })}
            </tbody></table>
            <p>{t("howto.progress.levels")}</p>
            <table><tbody>
              {([1, 2, 3, 4, 5, 6, 7] as const).map((l) => <tr key={l}><td>{t("howto.progress.level", { level: l, ha: LEVELS.minAreaM2[l - 1] / 10_000 })}</td><td>{t(`walk.levelHint.${l}`)}</td></tr>)}
            </tbody></table>
          </div>
          {/* Versionen (Per: på infosidan, så att man ser att appen är den senaste, utan att den syns på startsidan). */}
          <p className="howto-version muted" data-testid="app-version">{t("howto.version", { v: versionLabel() })}</p>
        </Modal>
      )}
      {picker && v && (
        <Modal title={t("home.switchProfile")} onClose={() => setPicker(false)} actions={<Link className="btn" href="/settings">{t("home.manageProfiles")}</Link>}>
          {v.storage === "ok" && (
            <div className="homecards" data-testid="stats">
              <Link className="homecard" href="/fieldbook" data-testid="stat-species" aria-label={t("home.statSpeciesAria", { found, total, individuals: individualsText }) + (secretFound ? ` ${secretsFound > 1 ? t("fieldbook.secretPlusN", { n: secretsFound }) : t("fieldbook.secretPlus")}` : "")}>
                <b aria-hidden="true">{found}/{total}{secretFound && <> <span className="plus-secret" data-testid="stat-plus">+{secretsFound}</span></>}</b>
                <span className="homecard-label" aria-hidden="true">{t("home.statSpecies")}</span>
                <span className="homecard-sub" aria-hidden="true" data-testid="stat-individuals">{individualsText}</span>
                <span className="meter" aria-hidden="true"><i style={{ width: `${Math.round((found / total) * 100)}%` }} /></span>
              </Link>
              <Link className="homecard" href="/reserves" data-testid="stat-reserves" aria-label={t("home.statReserveAria", { ha, km, level: bigLevel })}>
                <b aria-hidden="true">{ha} ha</b>
                <span className="homecard-label" aria-hidden="true">{t("home.statReserve")}</span>
                <span className="homecard-sub" aria-hidden="true" data-testid="stat-walked">{t("home.walked", { km })}</span>
                <span className="meter" aria-hidden="true"><i style={{ width: `${(ladderPos(bigM2) / MAX_LEVEL) * 100}%` }} /></span>
              </Link>
            </div>
          )}
          <ul className="playerlist">
            {v.profiles.map((x) => (
              <li key={x.id}><button className={`playerrow ${x.id === v.profile?.id ? "on" : ""}`} aria-pressed={x.id === v.profile?.id}
                onClick={async () => {
                  // Under en promenad: den pausas och sparas (och fortsätter när man byter tillbaka).
                  if (ctx && x.id !== v.profile?.id && (v.stage !== "walking" || confirm(t("settings.switchWhileWalking")))) { if (await ctx.session.switchProfile(x.id)) setLang(x.lang); }
                  setPicker(false);
                }}><span className="avatar" aria-hidden="true">{x.name.trim().charAt(0).toLocaleUpperCase("sv") || "?"}</span><span className="pname">{x.name}</span>{x.id === v.profile?.id && <Icon name="check" />}</button></li>
            ))}
          </ul>
        </Modal>
      )}
      {install && (
        <Modal title={t("install.title")} onClose={() => setInstall(false)} actions={canInstall
          ? <button className="btn primary" onClick={() => { setInstall(false); void installPrompt.show(); }}>{t("install.button")}</button>
          : <button className="btn primary" onClick={() => setInstall(false)}>{t("common.ok")}</button>}>
          <div className="installbody">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/utter-1-180.png" width={88} height={88} alt="" />
            <p>{ios ? t("install.ios") : t("install.android")}</p>
          </div>
        </Modal>
      )}
      {warn && (
        <Modal title={t("install.browserTitle")} onClose={() => setWarn(false)} actions={<>
          <button className="btn" onClick={() => void go()} data-testid="play-anyway">{t("install.playAnyway")}</button>
          {canInstall ? <button className="btn primary" onClick={() => { setWarn(false); void installPrompt.show(); }}>{t("install.button")}</button>
            : <button className="btn primary" onClick={() => { setWarn(false); setInstall(true); }}>{t("install.how")}</button>}
        </>}><p>{t("install.browserBody")}</p><p className="muted">{ios ? t("install.ios") : t("install.android")}</p></Modal>
      )}
    </main>
  );
}
