"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ALL_SPECIES } from "@/engine/species";
import { TITLES, titleFor } from "@/engine/progress";
import { LEVELS } from "@/engine/levels";
import { RARITY_POINTS } from "@/engine/species";
import { audio } from "./audio";
import { mapCompass } from "./mapCompass";
import { useLang, useT } from "./i18n";
import { installPrompt, isIos, isStandalone } from "./install";
import { Modal } from "./Modal";
import { useSession, useWalkView } from "./SessionProvider";

/** Startsidans bakgrunder: bara ljusa, glada bilder (sol, grönska, gyllene ljus). En per dag, samma hela dagen. */
export const HOME_BACKGROUNDS = ["day-birch", "day", "dawn-lake", "dusk-boardwalk", "day-moss", "dawn"] as const;

/** Startsidans bakgrund för dagens datum. */
export function homeBackground(tMs: number): string {
  const day = Math.floor(tMs / 86_400_000);
  return `/backgrounds/${HOME_BACKGROUNDS[day % HOME_BACKGROUNDS.length]}.webp`;
}

/** En promenad som varit inaktiv längre än så här frågas om när appen öppnas (fortsätta eller avsluta), i stället för att öppnas direkt. */
export const STALE_WALK_MS = 3 * 3_600_000;
/** Bara första gången startsidan visas efter att appen öppnats: en pågående promenad öppnas då direkt (inte när man går hit från kartan). */
let launchHandled = false;

/** Startskärmen: namnet, Starta promenad, (senare) fältdagbok och inställningar, och uppmaningen att installera före första promenaden. */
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

  return (
    <main className="home">
      {/* Bakgrundsbilden täcker hela skärmen, även under statusfältet och hemindikatorn (eget fast lager). Ingen mörk toning upptill. */}
      <div className="homebg" aria-hidden="true" style={bg ? { backgroundImage: `linear-gradient(rgba(20,24,18,.55), rgba(20,24,18,0) calc(var(--safe-top) + 28px)), linear-gradient(rgba(31,35,28,0) 45%, rgba(31,35,28,.85) 75%, #1f231c 96%), url(${bg})` } : undefined} />
      <header className="homehead">
        <h1 className="title">{t("app.name")}</h1>
        <p className="sub">{t("app.subtitle")}</p>
        {/* Diskret länk i stället för en knapp till: startsidan ska ha få knappar. */}
        <button className="howlink" onClick={() => setHowto(true)} data-testid="howto"><span aria-hidden="true">?</span>{t("howto.link")}</button>
      </header>
      <nav className="homenav">
        {!standalone && (
          <div className="card install" data-testid="install">
            <h3>{t("install.title")}</h3>
            <p className="muted">{t("install.why")}</p>
            <p className="muted">{ios ? t("install.ios") : t("install.android")}</p>
            {canInstall && <button className="btn primary wide" onClick={() => void installPrompt.show()}>{t("install.button")}</button>}
          </div>
        )}
        {v?.profile && (
          <button className="profilechip" onClick={() => setPicker(true)} data-testid="profile-chip" aria-label={t("home.profile", { name: v.profile.name })}>
            <span className="avatar" aria-hidden="true">{v.profile.name.trim().charAt(0).toLocaleUpperCase("sv") || "?"}</span>
            <span className="who"><small>{t("home.playing")}</small><b>{v.profile.name}</b></span>
            <span className="swap" aria-hidden="true">{t("home.switch")}</span>
          </button>
        )}
        {v && v.storage === "ok" && (
          <div className="homestats" data-testid="stats">
            <div className="homestats-title">{t(`title.${titleFor(v.score.species.length)}`)}</div>
            <div className="homestats-row">
              <span><b>{v.score.total}</b>{t("home.statPoints")}</span>
              <span><b>{v.score.species.length}/{ALL_SPECIES.length}</b>{t("home.statSpecies")}</span>
              <span><b>{(v.totalAreaM2 / 10_000).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} ha</b>{t("home.statReserve")}</span>
            </div>
          </div>
        )}
        {going && v?.walk ? (
          <div className="card walkcard" data-testid="walk-active">
            <p>{t("home.walkActive", { km: (v.walk.distanceM / 1000).toLocaleString("sv-SE", { maximumFractionDigits: 1 }), min: Math.max(0, Math.round((Date.now() - v.walk.startedAt) / 60_000)) })}</p>
            <button className="btn primary wide" onClick={() => { audio.unlock(); router.push("/walk"); }} data-testid="home-start">{t("home.toWalk")}</button>
          </div>
        ) : (
          <button className="btn primary" onClick={start} disabled={!ctx} data-testid="home-start">{t("home.startWalk")}</button>
        )}
        <Link className="btn ghost" href="/fieldbook" data-testid="home-fieldbook">{t("home.fieldbook")}</Link>
        <Link className="btn ghost" href="/settings" data-testid="home-settings">{t("home.settings")}</Link>
      </nav>
      {stale && v?.walk && (
        <Modal title={t("home.staleTitle", { when: new Date(v.lastActiveAtMs ?? v.walk.startedAt).toLocaleString(v.profile?.lang === "en" ? "en-GB" : "sv-SE", { weekday: "short", hour: "2-digit", minute: "2-digit" }) })} actions={<>
          <button className="btn primary" onClick={() => { setStale(false); audio.unlock(); router.push("/walk"); }} data-testid="stale-continue">{t("home.staleContinue")}</button>
          <button className="btn" onClick={async () => { setStale(false); await ctx?.session.end(); }} data-testid="stale-end">{t("home.staleEnd")}</button>
        </>}><p>{t("home.staleBody")}</p></Modal>
      )}
      {howto && (
        <Modal title={t("howto.title")} onClose={() => setHowto(false)} actions={<button className="btn primary" onClick={() => setHowto(false)}>{t("howto.ok")}</button>}>
          <ol className="howto" data-testid="howto-steps">
            {(["walk", "tracks", "sneak", "photo", "reserve", "safety"] as const).map((k, i) => (
              <li key={k}><span className="num" aria-hidden="true">{k === "safety" ? "!" : i + 1}</span><div><b>{t(`howto.${k}.title`)}</b><p>{t(`howto.${k}.body`)}</p></div></li>
            ))}
          </ol>
          {/* Progressionen (fälttest 2): poäng per klass, titlar efter antal arter och reservatsnivåer. Talen kommer ur spelets konfiguration. */}
          <div className="progress-help" data-testid="howto-progress">
            <h3>{t("howto.progress.title")}</h3>
            <p>{t("howto.progress.points")}</p>
            <table><tbody>
              {(["common", "uncommon", "rare", "very_rare"] as const).map((r) => <tr key={r}><td><span className={`medal m-${r}`} aria-hidden="true" />{t(`fieldbook.class.${r}`)} · {t(`medal.${r}`)}</td><td>{t("howto.progress.pointsN", { n: RARITY_POINTS[r] })}</td></tr>)}
            </tbody></table>
            <p>{t("howto.progress.titles")}</p>
            <table><tbody>
              {TITLES.map((x) => <tr key={x.id}><td>{t(`title.${x.id}`)}</td><td>{x.species === 0 ? t("howto.progress.start") : t("howto.progress.species", { n: x.species })}</td></tr>)}
            </tbody></table>
            <p>{t("howto.progress.levels")}</p>
            <table><tbody>
              {([1, 2, 3] as const).map((l) => <tr key={l}><td>{t("howto.progress.level", { level: l, ha: LEVELS.minAreaM2[l - 1] / 10_000 })}</td><td>{t(`walk.levelHint.${l}`)}</td></tr>)}
            </tbody></table>
          </div>
        </Modal>
      )}
      {picker && v && (
        <Modal title={t("home.switchProfile")} onClose={() => setPicker(false)} actions={<Link className="btn" href="/settings">{t("home.settings")}</Link>}>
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
