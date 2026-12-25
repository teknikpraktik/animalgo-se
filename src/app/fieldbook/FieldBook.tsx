"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { fieldBook, type SpeciesEntry } from "@/engine/progress";
import { SPECIES } from "@/engine/species";
import { Repo, type Observation } from "@/storage/repo";
import { animalImages, animalManifest, type AnimalManifest } from "../_client/animalImages";
import { Modal, PageHeader } from "../_client/Modal";
import { useLang, useT } from "../_client/i18n";
import { plural } from "@/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { shareOrDownload } from "../_client/share";
import { asciiFileName } from "@/config/brand";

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

/** Fältdagboken (spec: Fältdagbok): arter grupperade, silhuett för saknade, individer, foton, varianter, foton i stort format, dela. */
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
  const router = useRouter();
  // Reservaten har en egen sida, Mina reservat (Per 2026-12-06). Gamla länkar med #reserves leder dit.
  useEffect(() => { if (window.location.hash === "#reserves") router.replace("/reserves"); }, [router]);
  const [photo, setPhoto] = useState<string | null>(null);
  const big = usePhotoUrl(repo, photo);
  const profileId = v?.profile?.id;
  useEffect(() => { void animalManifest().then(setManifest); }, []);
  useEffect(() => { if (repo && profileId) void repo.observations(profileId).then(setObs); }, [repo, profileId, v?.collection.individuals]);
  const fb = useMemo(() => fieldBook(obs), [obs]);
  const secretFound = fb.secrets.some((e) => e.found);

  return (
    <main className="page">
      <PageHeader title={t("fieldbook.title")} />
      <div className="pagebody">
        <div className="card fbhead" data-testid="fieldbook-head" style={{ backgroundImage: "linear-gradient(rgba(20,24,18,.55), rgba(20,24,18,.85)), url(/backgrounds/lake.webp)" }}>
          <h3>{t("fieldbook.found", { found: fb.speciesFound, total: fb.total })}{secretFound && <> <span className="plus-secret" data-testid="fb-plus" aria-label={t("fieldbook.secretPlus")}>+1</span></>}</h3>
          <span className="homecard-bar fbbar" aria-hidden="true"><i style={{ width: `${Math.round((fb.speciesFound / fb.total) * 100)}%` }} /></span>
          {fb.speciesFound >= fb.total ? <p className="muted">{t("fieldbook.allFound")}</p>
            : fb.speciesFound === fb.total - 1 && !fb.entries.find((e) => e.species === "reindeer")?.found ? <p className="muted">{t("fieldbook.bonusLeft")}</p> : null}
        </div>
        {fb.speciesFound === 0 && !secretFound && <p className="muted">{t("fieldbook.empty")}</p>}
        <div className="fbgrid">
          {fb.entries.map((e) => {
            const img = manifest?.species[e.species]?.views.side.calm.src;
            return (
              <button key={e.species} className={`fbcell ${e.found ? "found" : "missing"} r-${SPECIES[e.species].rarity}`} onClick={() => e.found && setOpen(e)} disabled={!e.found} data-testid={`fb-${e.species}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img && <img src={img} alt="" />}
                {e.found && <span className="fbname">{t(`species.${e.species}`)}</span>}
                <span className="fbcount" data-testid={`fb-count-${e.species}`}>{e.found ? t(`fieldbook.individuals.${plural(e.individuals)}`, { n: e.individuals }) : t("fieldbook.notFound")}</span>
              </button>
            );
          })}
          {/* Det hemliga djuret (2026-12-24): sist, en diamantruta med bara ett frågetecken tills det är fotograferat. Ingen bild, silhuett
              eller namn i förväg, inte heller i skärmläsartext eller data-attribut; bilden läses inte in förrän det är fotat. */}
          {fb.secrets.map((e, i) => e.found ? (
            <button key="secret" className="fbcell found r-legendary diamondcard" onClick={() => setOpen(e)} data-testid="fb-secret">
              <i className="spark s1" aria-hidden="true" /><i className="spark s2" aria-hidden="true" /><i className="spark s3" aria-hidden="true" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {manifest?.species[e.species] && <img src={manifest.species[e.species]!.views.side.calm.src} alt="" />}
              <span className="fbname">{t(`species.${e.species}`)}</span>
              <span className="fbcount">{t(`fieldbook.individuals.${plural(e.individuals)}`, { n: e.individuals })}</span>
            </button>
          ) : (
            <div key={`secret${i}`} className="fbcell missing secret r-legendary diamondcard" data-testid="fb-secret">
              <i className="spark s1" aria-hidden="true" /><i className="spark s2" aria-hidden="true" /><i className="spark s3" aria-hidden="true" />
              {/* En slipad diamant med frågetecknet i (dekor, inte en kontur av djuret). */}
              <span className="gem" aria-hidden="true"><span className="fbsecret-q">?</span></span>
              <span className="fbcount">{v?.secretHere ? t("fieldbook.secretHere") : t("fieldbook.secret")}</span>
            </div>
          ))}
        </div>
      </div>
      {open && !photo && (
        <Modal title={t(`species.${open.species}`)} onClose={() => setOpen(null)} actions={<button className="btn" onClick={() => setOpen(null)}>{t("common.close")}</button>}>
          {manifest?.species[open.species] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="fbdetail-img" src={manifest.species[open.species]!.views.side.calm.src} alt="" />
          )}
          <p className="muted"><span className={`medal m-${SPECIES[open.species].rarity}`} aria-hidden="true" />{t(`fieldbook.class.${SPECIES[open.species].rarity}`)}</p>
          <dl className="fbfacts" data-testid="fb-detail">
            <div><dt>{t("fieldbook.individualsLabel")}</dt><dd data-testid="fb-detail-individuals">{open.individuals}</dd></div>
            <div><dt>{t("fieldbook.photosLabel")}</dt><dd>{open.photos}</dd></div>
            {open.firstMs != null && <div><dt>{t("fieldbook.firstSighting")}</dt><dd>{fmtDate(open.firstMs)}</dd></div>}
            {/* Senaste fyndet visas bara när det är en annan dag än det första. */}
            {open.lastMs != null && open.firstMs != null && fmtDate(open.lastMs) !== fmtDate(open.firstMs) && <div><dt>{t("fieldbook.latestSighting")}</dt><dd>{fmtDate(open.lastMs)}</dd></div>}
          </dl>
          {/* Varianter man fotograferat visas med egna bilder när de finns (plan fas 3, 1D); utan bilder bara med namn, som förut. */}
          {(() => {
            const base = manifest?.species[open.species]?.views.side.calm.src;
            const imgs = open.variants.map((x) => ({ x, src: animalImages(manifest, open.species, x)?.side.calm.src })).filter((i) => i.src && i.src !== base);
            // eslint-disable-next-line @next/next/no-img-element
            return imgs.length > 0 && <div className="fbvariants">{imgs.map((i) => <img key={i.x} src={i.src} alt={t(`variant.${i.x}` as "variant.dark")} data-testid={`fb-variant-${i.x}`} />)}</div>;
          })()}
          {open.variants.length > 0 && <p className="rare-text">{t("fieldbook.variants", { list: open.variants.map((x) => t(`variant.${x}` as "variant.dark")).join(", ") })}</p>}
          {open.photoIds.length ? <div className="thumbs">{open.photoIds.map((id) => <Thumb key={id} repo={repo} id={id} onOpen={() => setPhoto(id)} />)}</div> : <p className="muted">{t("fieldbook.noPhotos")}</p>}
        </Modal>
      )}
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
