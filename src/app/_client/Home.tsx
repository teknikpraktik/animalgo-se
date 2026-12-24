"use client";

import { PHOTO } from "@/engine/config";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_LEVEL, levelForArea } from "@/engine/levels";
import { ladderPos } from "../reserves/Reserves";
import { useEffect, useState, useSyncExternalStore } from "react";
import { measureHomeFit, type HomeFit } from "./homeFit";
import { versionLabel } from "./build";
import { ALL_SPECIES, SPECIES } from "@/engine/species";
import { plural } from "@/i18n";
import { MEDAL } from "@/config/medals";
import { LEVELS } from "@/engine/levels";
import { audio } from "./audio";
import { mapCompass } from "./mapCompass";
import { useLang, useT } from "./i18n";
import { installPrompt, isIos, isStandalone } from "./install";
import { Modal } from "./Modal";
import { useSession, useWalkView } from "./SessionProvider";
import { totalWalkedM } from "@/play/session";

/** Startsidans bakgrund (Per, 2026-12-04: skogsstigen med djuren). Fler namn här ger en bild per dag. */
export const HOME_BACKGROUNDS = ["forest-path"] as const;

/** Startsidans bakgrund för dagens datum. */
export function homeBackground(tMs: number): string {
  const day = Math.floor(tMs / 86_400_000);
  return `/backgrounds/${HOME_BACKGROUNDS[day % HOME_BACKGROUNDS.length]}.webp`;
}

/** En promenad som varit inaktiv längre än så här frågas om när appen öppnas (fortsätta eller avsluta), i stället för att öppnas direkt. */
export const STALE_WALK_MS = 3 * 3_600_000;
/** Bara första gången startsidan visas efter att appen öppnats: en pågående promenad öppnas då direkt (inte när man går hit från kartan). */
let launchHandled = false;

/** Små ikoner för startsidan (streck i textens färg). */
const Icon = {
  help: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><circle cx="12" cy="16.9" r="1.1" fill="currentColor" /></svg>,
  // Exakt symmetriskt kring mitten (12, 12): åtta lika tänder och navet som egen cirkel (Per: det gamla kugghjulet var snett).
  gear: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M19.26 10.59 L21.53 10.83 L21.53 13.17 L19.26 13.41 L18.13 16.14 L19.56 17.91 L17.91 19.56 L16.14 18.13 L13.41 19.26 L13.17 21.53 L10.83 21.53 L10.59 19.26 L7.86 18.13 L6.09 19.56 L4.44 17.91 L5.87 16.14 L4.74 13.41 L2.47 13.17 L2.47 10.83 L4.74 10.59 L5.87 7.86 L4.44 6.09 L6.09 4.44 L7.86 5.87 L10.59 4.74 L10.83 2.47 L13.17 2.47 L13.41 4.74 L16.14 5.87 L17.91 4.44 L19.56 6.09 L18.13 7.86 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><circle cx="12" cy="12" r="3.3" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>,
  chevron: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  paw: <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><g fill="currentColor"><ellipse cx="12" cy="15.6" rx="4.6" ry="3.9" /><ellipse cx="6.4" cy="9.4" rx="1.9" ry="2.4" /><ellipse cx="10" cy="6.4" rx="1.9" ry="2.5" /><ellipse cx="14" cy="6.4" rx="1.9" ry="2.5" /><ellipse cx="17.6" cy="9.4" rx="1.9" ry="2.4" /></g></svg>,
  tree: <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3 6.5 10.5h3L5.5 16h5v4.5h3V16h5l-4-5.5h3Z" fill="currentColor" /></svg>,
  compass: <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1Z" fill="currentColor" /></svg>,
};

/**
 * Startskärmen (fälttest 2, ny startsida): toppfält med spelare, hjälp och inställningar; logotypen och "Hur vild är du?"; två kort för
 * artsamlingen och reservatsytan; Nu kör vi!; Mina djur. Inga poäng: upptäckten är belöningen.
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
  const [bg, setBg] = useState<string | null>(null);
  // Bakgrund efter solens läge (mitt i Sverige; platsen är okänd på startsidan). Sätts efter hydreringen så att serverns HTML är densamma.
  useEffect(() => { setBg(homeBackground(Date.now())); }, []);
  // Startsidans underkant i iOS-appen mäts på telefonen (homeFit.ts); måtten visas i "Så spelar du".
  const [fit, setFit] = useState<HomeFit | null>(null);
  useEffect(() => {
    const run = () => setFit(measureHomeFit());
    const t0 = setTimeout(run, 300);
    window.addEventListener("resize", run);
    return () => { clearTimeout(t0); window.removeEventListener("resize", run); };
  }, []);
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

  const found = v?.collection.species.length ?? 0;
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
      {/* Bakgrundsbilden täcker hela skärmen (eget fast lager). Överst och i mitten är skogen orörd; nedåt mörknar den för läsbarheten. */}
      <div className="homebg" aria-hidden="true" style={bg ? { backgroundImage: `linear-gradient(rgba(20,24,18,.5), rgba(20,24,18,0) calc(var(--safe-top) + 36px)), linear-gradient(rgba(31,35,28,0) 42%, rgba(31,35,28,.55) 60%, rgba(31,35,28,.9) 78%, #1f231c 94%), url(${bg})` } : undefined} />
      <div className="hometop">
        {v?.profile ? (
          <button className="homeprofile" onClick={() => setPicker(true)} data-testid="profile-chip" aria-label={t("home.profile", { name: v.profile.name })} aria-haspopup="dialog">
            <span className="avatar" aria-hidden="true">{v.profile.name.trim().charAt(0).toLocaleUpperCase("sv") || "?"}</span>
            <span className="name">{v.profile.name}</span>
            {Icon.chevron}
          </button>
        ) : <span />}
        <div className="hometop-icons">
          <button className="iconlink" onClick={() => setHowto(true)} data-testid="howto" aria-label={t("howto.link")}>{Icon.help}</button>
          <Link className="iconlink" href="/settings" data-testid="home-settings" aria-label={t("home.settings")}>{Icon.gear}</Link>
        </div>
      </div>
      <header className="homehead">
        <h1 className="title">{t("app.name")}</h1>
      </header>
      <section className="homebottom">
        {!standalone && (
          <div className="card install" data-testid="install">
            <h3>{t("install.title")}</h3>
            <p className="muted">{ios ? t("install.ios") : t("install.android")}</p>
            {canInstall && <button className="btn primary wide" onClick={() => void installPrompt.show()}>{t("install.button")}</button>}
          </div>
        )}
        {v && v.storage === "ok" && (
          <div className="homecards" data-testid="stats">
            <Link className="homecard" href="/fieldbook" data-testid="stat-species" aria-label={t("home.statSpeciesAria", { found, total, individuals: individualsText })}>
              <span className="homecard-icon" aria-hidden="true">{Icon.paw}</span>
              <b aria-hidden="true">{found}/{total}</b>
              <span className="homecard-label" aria-hidden="true">{t("home.statSpecies")}</span>
              <span className="homecard-sub" aria-hidden="true" data-testid="stat-individuals">{individualsText}</span>
              <span className="homecard-bar" aria-hidden="true"><i style={{ width: `${Math.round((found / total) * 100)}%` }} /></span>
            </Link>
            <Link className="homecard" href="/reserves" data-testid="stat-reserves" aria-label={t("home.statReserveAria", { ha, km, level: bigLevel })}>
              <span className="homecard-icon" aria-hidden="true">{Icon.tree}</span>
              <b aria-hidden="true">{ha} ha</b>
              <span className="homecard-label" aria-hidden="true">{t("home.statReserve")}</span>
              <span className="homecard-sub" aria-hidden="true" data-testid="stat-walked">{t("home.walked", { km })}</span>
              <span className="homecard-bar" aria-hidden="true"><i style={{ width: `${(ladderPos(bigM2) / MAX_LEVEL) * 100}%` }} /></span>
            </Link>
          </div>
        )}
        {going && v?.walk ? (
          <div className="card walkcard" data-testid="walk-active">
            <p>{t("home.walkActive", { km: (v.walk.distanceM / 1000).toLocaleString(v.profile?.lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: 1 }), min: Math.max(0, Math.round((Date.now() - v.walk.startedAt) / 60_000)) })}</p>
            <button className="btn primary wide homego" onClick={() => { audio.unlock(); void mapCompass.requestPermission(); router.push("/walk"); }} data-testid="home-start">{Icon.compass}{t("home.toWalk")}</button>
          </div>
        ) : (
          <button className="btn primary homego" onClick={start} disabled={!ctx} data-testid="home-start">{Icon.compass}{t("home.startWalk")}</button>
        )}
        <div className="homerow">
          <Link className="btn homebook" href="/fieldbook" data-testid="home-fieldbook">{Icon.paw}{t("home.fieldbook")}</Link>
          <Link className="btn homebook" href="/reserves" data-testid="home-reserves">{Icon.tree}{t("home.reserves")}</Link>
        </div>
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
                return <tr key={medal}><td><span className={`medal m-${r}`} aria-hidden="true" />{t(`medal.help.${medal}`)}</td><td>{t("howto.progress.speciesN", { n })}</td></tr>;
              })}
            </tbody></table>
            <p>{t("howto.progress.levels")}</p>
            <table><tbody>
              {([1, 2, 3, 4, 5] as const).map((l) => <tr key={l}><td>{t("howto.progress.level", { level: l, ha: LEVELS.minAreaM2[l - 1] / 10_000 })}</td><td>{t(`walk.levelHint.${l}`)}</td></tr>)}
            </tbody></table>
          </div>
          {/* Versionen (Per: på infosidan, så att man ser att appen är den senaste, utan att den syns på startsidan). */}
          <p className="howto-version muted" data-testid="app-version">{t("howto.version", { v: versionLabel() })}</p>
          {fit && <p className="howto-version muted" data-testid="home-fit">{`Skärm ${fit.screenH} · fönster ${fit.innerH} · sida ${fit.homeBottom} · knappar ${fit.rowBottom} · säker ${fit.safeBottom} · +${fit.short}`}</p>}
        </Modal>
      )}
      {picker && v && (
        <Modal title={t("home.switchProfile")} onClose={() => setPicker(false)} actions={<Link className="btn" href="/settings">{t("home.manageProfiles")}</Link>}>
          {v.profiles.map((x) => (
            <button key={x.id} className={`btn wide ${x.id === v.profile?.id ? "on" : ""}`} style={{ marginBottom: 8 }}
              onClick={async () => {
                // Under en promenad: den pausas och sparas (och fortsätter när man byter tillbaka).
                if (ctx && x.id !== v.profile?.id && (v.stage !== "walking" || confirm(t("settings.switchWhileWalking")))) { if (await ctx.session.switchProfile(x.id)) setLang(x.lang); }
                setPicker(false);
              }}>{x.name}</button>
          ))}
        </Modal>
      )}
      {warn && (
        <Modal title={t("install.browserTitle")} onClose={() => setWarn(false)} actions={<>
          <button className="btn" onClick={() => void go()} data-testid="play-anyway">{t("install.playAnyway")}</button>
          {canInstall ? <button className="btn primary" onClick={() => { setWarn(false); void installPrompt.show(); }}>{t("install.button")}</button>
            : <button className="btn primary" onClick={() => setWarn(false)}>{t("install.how")}</button>}
        </>}><p>{t("install.browserBody")}</p><p className="muted">{ios ? t("install.ios") : t("install.android")}</p></Modal>
      )}
    </main>
  );
}
