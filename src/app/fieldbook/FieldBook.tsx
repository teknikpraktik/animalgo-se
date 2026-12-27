"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { fieldBook, type SpeciesEntry } from "@/engine/progress";
import { SPECIES, isFish, isSecret } from "@/engine/species";
import { Repo, type Observation } from "@/storage/repo";
import { animalImages, animalManifest, type AnimalManifest } from "../_client/animalImages";
import { Modal, PageHeader } from "../_client/Modal";
import { useLang, useT } from "../_client/i18n";
import { plural } from "@/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { shareOrDownload } from "../_client/share";
import { asciiFileName } from "@/config/brand";
import { aboutOf, joinList } from "@/config/about";
import { SECRET_RESERVE_M2 } from "@/engine/levels";
import type { SpeciesId } from "@/engine/species";
import { hasVoice, voiceUrl, factLine } from "@/audio/voice";
import { sampleUrl } from "@/audio/samples";
import { fishRecords, formatWeight } from "@/engine/fishWeight";
import { audio } from "../_client/audio";
import { Icon, Medal } from "../_client/icons";

/** Ett foto ur IndexedDB som objekt-URL (släpps när komponenten försvinner). */
function usePhotoUrl(repo: Repo | null, id: string | null): { url: string; blob: Blob } | null {
  const [v, setV] = useState<{ url: string; blob: Blob } | null>(null);
  useEffect(() => {
    if (!repo || !id) return;
    let url: string | null = null, cancelled = false;
    void repo.photo(id).then((p) => { if (p && !cancelled) { url = URL.createObjectURL(p.blob); setV({ url, blob: p.blob }); } });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [repo, id]);
  return v;
}

function Thumb({ repo, id, onOpen }: { repo: Repo | null; id: string; onOpen: () => void }) {
  const p = usePhotoUrl(repo, id);
  // eslint-disable-next-line @next/next/no-img-element
  return <button className="thumb" onClick={onOpen}>{p && <img src={p.url} alt="" />}</button>;
}

/** Mina djur, upptäckaralbumet (spec: Fältdagbok): arterna, silhuett för saknade, individer, foton, varianter, foton i stort format, dela. */
export function FieldBookPage() {
  const t = useT();
  const { lang } = useLang();
  const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(lang === "sv" ? "sv-SE" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const ctx = useSession();
  const v = useWalkView();
  const repo = useMemo(() => (ctx?.db ? new Repo(ctx.db) : null), [ctx?.db]);
  const [obs, setObs] = useState<Observation[]>([]);
  const [manifest, setManifest] = useState<AnimalManifest | null>(null);
  const [open, setOpen] = useState<SpeciesEntry | null>(null);
  /** Ledtråden för en art man inte har hittat (ingen bild eller namn, bara silhuetten). */
  const [clue, setClue] = useState<SpeciesId | null>(null);
  /** Livsmiljö, aktiv tid och krav som text, ur artdatan. */
  const aboutText = (sp: SpeciesId) => {
    const a = aboutOf(sp), and = t("about.and");
    // Fisk: vattnen den nappar i (fiske steg 3).
    const habitat = a.fishWater ? t(`about.fishWater.${a.fishWater}`) : joinList(a.habitats.map((h) => t(`about.hab.${h}`)), and);
    const active = a.active.length === 4 ? t("about.allDay") : joinList(a.active.map((p) => t(`about.phase.${p}`)), and);
    const needs = a.needs.map((n) => (n.kind === "level" ? t("about.needs.level", { ha: n.ha }) : t(`about.needs.${n.kind}`)));
    return { habitat, active, needs };
  };
  // Lätet och uppläsningen spelas med samma ljudspelare som under promenaden (följer ljudinställningen).
  const play = (url: string) => { audio.unlock(); void audio.voice(url); };
  const router = useRouter();
  // Reservaten har en egen sida, Mina reservat (Per 2026-12-06). Gamla länkar med #reserves leder dit.
  useEffect(() => { if (window.location.hash === "#reserves") router.replace("/reserves"); }, [router]);
  const [photo, setPhoto] = useState<string | null>(null);
  const big = usePhotoUrl(repo, photo);
  const profileId = v?.profile?.id;
  useEffect(() => { void animalManifest().then(setManifest); }, []);
  useEffect(() => { if (repo && profileId) void repo.observations(profileId).then(setObs); }, [repo, profileId, v?.collection.individuals]);
  const fb = useMemo(() => fieldBook(obs), [obs]);
  const individuals = v?.collection.individuals ?? 0;
  const secretsFound = fb.secrets.filter((e) => e.found).length, secretFound = secretsFound > 0;

  return (
    <main className="page">
      <PageHeader title={t("fieldbook.title")} />
      <div className="pagebody wide">
        <header className="fbhead" data-testid="fieldbook-head">
          <h2>{t("fieldbook.found", { found: fb.speciesFound, total: fb.total })}{secretFound && <> <span className="plus-secret" data-testid="fb-plus" aria-label={secretsFound > 1 ? t("fieldbook.secretPlusN", { n: secretsFound }) : t("fieldbook.secretPlus")}>+{secretsFound}</span></>}</h2>
          <span className="meter" aria-hidden="true"><i style={{ width: `${Math.round((fb.speciesFound / fb.total) * 100)}%` }} /></span>
          {individuals > 0 && <p className="muted">{t(`fieldbook.individuals.${plural(individuals)}`, { n: individuals })}</p>}
          {fb.speciesFound >= fb.total ? <p>{t("fieldbook.allFound")}</p>
            : fb.speciesFound === fb.total - 1 && !fb.entries.find((e) => e.species === "reindeer")?.found ? <p>{t("fieldbook.bonusLeft")}</p> : null}
        </header>
        {fb.speciesFound === 0 && !secretFound && <p className="muted">{t("fieldbook.empty")}</p>}
        <div className="fbgrid">
          {fb.entries.map((e) => {
            const img = manifest?.species[e.species]?.views.side.calm.src;
            return (
              <button key={e.species} className={`fbcell ${e.found ? "found" : "missing"} r-${SPECIES[e.species].rarity}`} onClick={() => (e.found ? setOpen(e) : setClue(e.species))} data-testid={`fb-${e.species}`}>
                <Medal rarity={SPECIES[e.species].rarity} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img && <img src={img} alt="" />}
                {e.found && <span className="fbname">{t(`species.${e.species}`)}</span>}
                <span className="fbcount" data-testid={`fb-count-${e.species}`}>{e.found ? t(`fieldbook.individuals.${plural(e.individuals)}`, { n: e.individuals }) : t("fieldbook.notFound")}</span>
              </button>
            );
          })}
          {/* De hemliga arterna (2026-12-24, regnbågsöringen 2026-12-26): sist, diamantrutor med bara ett frågetecken tills arten är
              fotograferad eller fångad. Ingen bild, silhuett eller namn i förväg, inte heller i skärmläsartext eller data-attribut; bilden
              läses inte in förrän då. Testid efter plats, inte art. Den andra rutan heter "Hemlig fångst": den fångas med fiske. */}
          {fb.secrets.map((e, i) => e.found ? (
            <button key={`secret${i}`} className="fbcell found r-legendary diamondcard" onClick={() => setOpen(e)} data-testid={i === 0 ? "fb-secret" : `fb-secret-${i + 1}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {manifest?.species[e.species] && <img src={manifest.species[e.species]!.views.side.calm.src} alt="" />}
              <span className="fbname">{t(`species.${e.species}`)}</span>
              <span className="fbcount">{t(`fieldbook.individuals.${plural(e.individuals)}`, { n: e.individuals })}</span>
            </button>
          ) : (
            <div key={`secret${i}`} className="fbcell missing secret r-legendary diamondcard" data-testid={i === 0 ? "fb-secret" : `fb-secret-${i + 1}`}>
              {/* En slipad diamant med frågetecknet i (dekor, inte en kontur av djuret). */}
              <span className="gem" aria-hidden="true"><span className="fbsecret-q">?</span></span>
              <span className="fbcount">{isFish(e.species) ? t("fieldbook.secretCatch") : v?.secretHere ? t("fieldbook.secretHere") : t("fieldbook.secret")}</span>
            </div>
          ))}
        </div>
      </div>
      {open && !photo && (
        <Modal title={t(`species.${open.species}`)} onClose={() => setOpen(null)} actions={<button className="btn" onClick={() => setOpen(null)}>{t("common.close")}</button>}>
          {manifest?.species[open.species] && (
            <div className="fbdetail-pic">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="fbdetail-img" src={manifest.species[open.species]!.views.side.calm.src} alt="" />
              {/* Lätet (Per 2026-12-27: "spela upp ljud kan vara en liten högtalarsymbol"): en knapp på bilden. Fiskarna har inget läte. */}
              {!isFish(open.species) && <button className="iconbtn fbpic-sound" onClick={() => play(sampleUrl(open.species))} aria-label={t("about.listen")} title={t("about.listen")} data-testid="fb-listen"><Icon name="sound" /></button>}
            </div>
          )}
          <p className="muted"><Medal rarity={SPECIES[open.species].rarity} />{t(`fieldbook.class.${SPECIES[open.species].rarity}`)}</p>
          <dl className="fbfacts" data-testid="fb-detail">
            <div><dt>{t(isFish(open.species) ? "fieldbook.caughtLabel" : "fieldbook.individualsLabel")}</dt><dd data-testid="fb-detail-individuals">{open.individuals}</dd></div>
            <div><dt>{t("fieldbook.photosLabel")}</dt><dd>{open.photos}</dd></div>
            {open.firstMs != null && <div><dt>{t("fieldbook.firstSighting")}</dt><dd>{fmtDate(open.firstMs)}</dd></div>}
            {/* Senaste fyndet visas bara när det är en annan dag än det första. */}
            {open.lastMs != null && open.firstMs != null && fmtDate(open.lastMs) !== fmtDate(open.firstMs) && <div><dt>{t("fieldbook.latestSighting")}</dt><dd>{fmtDate(open.lastMs)}</dd></div>}
            {/* Fiskarnas personbästa (fiskvikten 2026-12-27): ur fångsterna med vikt; äldre fångster utan vikt räknas bara i antalet (Fångade,
                första raden: varje fångst är en egen individ). "–" där uppgiften saknas. */}
            {isFish(open.species) && (() => {
              const rec = fishRecords(obs)[open.species];
              return <>
                <div><dt>{t("fieldbook.pb")}</dt><dd data-testid="fb-pb">{rec?.bestG != null ? formatWeight(rec.bestG, lang) : "–"}</dd></div>
                <div><dt>{t("fieldbook.pbDate")}</dt><dd data-testid="fb-pb-date">{rec?.bestMs != null ? fmtDate(rec.bestMs) : "–"}</dd></div>
                <div><dt>{t("fieldbook.pbPlace")}</dt><dd data-testid="fb-pb-place">{rec?.bestAt ? fmtPlace(rec.bestAt, lang) : "–"}</dd></div>
              </>;
            })()}
          </dl>
          {/* Varianter man fotograferat visas med egna bilder när de finns (plan fas 3, 1D); utan bilder bara med namn, som förut. */}
          {(() => {
            const base = manifest?.species[open.species]?.views.side.calm.src;
            const imgs = open.variants.map((x) => ({ x, src: animalImages(manifest, open.species, x)?.side.calm.src })).filter((i) => i.src && i.src !== base);
            // eslint-disable-next-line @next/next/no-img-element
            return imgs.length > 0 && <div className="fbvariants">{imgs.map((i) => <img key={i.x} src={i.src} alt={t(`variant.${i.x}` as "variant.dark")} data-testid={`fb-variant-${i.x}`} />)}</div>;
          })()}
          {open.variants.length > 0 && <p className="rare-text">{t("fieldbook.variants", { list: open.variants.map((x) => t(`variant.${x}` as "variant.dark")).join(", ") })}</p>}
          {/* Om arten (2026-12-25): hopfälld, så att fotona syns först. Fakta, livsmiljö och aktiv tid; lyssna på lätet och läs upp. */}
          {(() => {
            const sp = open.species, a = aboutText(sp), secret = isSecret(sp);
            return (
              <details className="fbabout" data-testid="fb-about">
                {/* Pilen visar att rutan går att fälla ut (Per 2026-12-27: "kanske med en nedfällningspil"). */}
                <summary><span>{t("about.title")}</span><span className="fbabout-chev"><Icon name="down" /></span></summary>
                <div className="fbabout-body">
                  <div className="fbabout-facts">
                    <p>{t(`about.${sp}.1` as "about.moose.1")}</p>
                    <p>{t(`about.${sp}.2` as "about.moose.1")}</p>
                  </div>
                  {hasVoice(lang) && <button className="iconbtn fbabout-read" onClick={() => play(voiceUrl(lang, factLine(sp)))} aria-label={t("about.readAloud")} title={t("about.readAloud")} data-testid="fb-read"><Icon name="read" /></button>}
                </div>
                {!secret && <dl className="fbfacts">
                  <div><dt>{t("about.habitat")}</dt><dd>{a.habitat}{a.needs.length > 0 && `, ${a.needs.join(", ")}`}</dd></div>
                  {!isFish(sp) && <div><dt>{t("about.active")}</dt><dd>{a.active}</dd></div>}
                </dl>}
                {secret && <p className="muted">{isFish(sp) ? t("about.needs.secretFish") : t("about.needs.secret", { ha: SECRET_RESERVE_M2 / 10_000 })}</p>}
              </details>
            );
          })()}
          {open.photoIds.length ? <div className="thumbs">{open.photoIds.map((id) => <Thumb key={id} repo={repo} id={id} onOpen={() => setPhoto(id)} />)}</div> : <p className="muted">{t("fieldbook.noPhotos")}</p>}
        </Modal>
      )}
      {clue && (() => {
        const a = aboutText(clue), img = manifest?.species[clue]?.views.side.calm.src;
        return (
          <Modal title={t("fieldbook.notFound")} onClose={() => setClue(null)} actions={<button className="btn" onClick={() => setClue(null)}>{t("common.close")}</button>}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {img && <img className="fbdetail-img fbclue-img" src={img} alt="" />}
            <p className="muted"><Medal rarity={SPECIES[clue].rarity} />{t(`fieldbook.class.${SPECIES[clue].rarity}`)}</p>
            <p data-testid="fb-clue"><b>{t("about.clue")}:</b> {isFish(clue) ? t("about.clueFish", { habitat: a.habitat }) : t("about.clueText", { habitat: a.habitat.charAt(0).toUpperCase() + a.habitat.slice(1), active: a.active })}{a.needs.length > 0 && ` ${a.needs.map((n) => n.charAt(0).toUpperCase() + n.slice(1) + ".").join(" ")}`}</p>
          </Modal>
        );
      })()}
      {photo && (
        <Modal title={open ? t(`species.${open.species}`) : ""} onClose={() => setPhoto(null)} actions={<>
          <button className="btn primary" onClick={() => setPhoto(null)}>{t("common.back")}</button>
          <button className="btn" disabled={!big} onClick={() => big && void shareOrDownload(big.blob, asciiFileName(`djurfoto-${photo}.jpg`), t("camera.photoTitle"))}>{t("camera.share")}</button>
        </>}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {big && <img src={big.url} alt="" className="photo" />}
        </Modal>
      )}
    </main>
  );
}

/** Platsen för ett rekord som koordinater (appen har inga ortnamn): "59,3293° N, 18,0686° Ö". */
function fmtPlace(p: { lat: number; lon: number }, lang: "sv" | "en"): string {
  const loc = lang === "sv" ? "sv-SE" : "en-GB", f = (x: number) => Math.abs(x).toLocaleString(loc, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const ns = p.lat >= 0 ? "N" : lang === "sv" ? "S" : "S", ew = p.lon >= 0 ? (lang === "sv" ? "Ö" : "E") : (lang === "sv" ? "V" : "W");
  return `${f(p.lat)}° ${ns}, ${f(p.lon)}° ${ew}`;
}
