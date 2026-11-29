"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { levelForArea } from "@/engine/levels";
import type { Reserve } from "@/geo/reserves/reserves";
import { fieldBook, type SpeciesEntry } from "@/engine/progress";
import { SPECIES } from "@/engine/species";
import { Repo, type Observation } from "@/storage/repo";
import { animalManifest, type AnimalManifest } from "../_client/animalImages";
import { Modal, PageHeader } from "../_client/Modal";
import { useLang, useT } from "../_client/i18n";
import { plural } from "@/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { shareOrDownload } from "../_client/share";
import { asciiFileName } from "@/config/brand";

const GameMap = dynamic(() => import("../_client/GameMap"), { ssr: false });
const fmtHa = (m2: number) => (m2 / 10_000).toLocaleString("sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: m2 < 100_000 ? 1 : 0 });
/** Ett reservats utbredning [väst, syd, öst, nord] (yttre ringen). */
const bboxOf = (r: Reserve): [number, number, number, number] => {
  let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
  for (const [lon, lat] of r.rings[0] ?? []) { w = Math.min(w, lon); e = Math.max(e, lon); so = Math.min(so, lat); n = Math.max(n, lat); }
  return [w, so, e, n];
};

/**
 * Fältdagbokens reservatsdel (fälttest 2): alla profilens reservat på en karta som går att zooma och dra, och en lista. Kartan zoomar först
 * till det största reservatet; ett tryck i listan zoomar till det reservatet.
 */
function ReservesTab({ reserves, totalM2 }: { reserves: Reserve[]; totalM2: number }) {
  const t = useT();
  const sorted = useMemo(() => [...reserves].sort((a, b) => b.areaM2 - a.areaM2), [reserves]);
  const [sel, setSel] = useState<string | null>(null);
  const cur = sorted.find((r) => r.id === sel) ?? sorted[0] ?? null;
  const fitTo = useMemo(() => (cur ? { id: cur.id, bbox: bboxOf(cur) } : null), [cur]);
  const rings = useMemo(() => sorted.map((r) => r.rings), [sorted]);
  const levels = useMemo(() => sorted.map((r) => levelForArea(r.areaM2)), [sorted]);
  if (!sorted.length) return <p className="muted" data-testid="fb-reserves-empty">{t("fieldbook.noReserves")}</p>;
  return (
    <>
      <p className="muted">{t("fieldbook.reservesSummary", { n: sorted.length, ha: fmtHa(totalM2) })}</p>
      <div className="fbmap" data-testid="fb-reserves-map">
        <GameMap player={null} reserves={rings} reserveLevels={levels} fitTo={fitTo} zoom={14} scale />
      </div>
      <div className="fbreserves">
        {sorted.map((r, i) => (
          <button key={r.id} className={`fbreserve ${cur?.id === r.id ? "on" : ""}`} onClick={() => setSel(r.id)} data-testid="fb-reserve">
            <b>{t("fieldbook.reserveName", { n: i + 1 })}</b>
            <span>{fmtHa(r.areaM2)} ha · {t("fieldbook.reserveLevel", { level: levelForArea(r.areaM2) })}</span>
            <span className="muted">{new Date(r.createdAt).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" })}</span>
          </button>
        ))}
      </div>
    </>
  );
}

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
  const [tab, setTab] = useState<"animals" | "reserves">("animals");
  // Startsidans reservatskort länkar hit med #reserves.
  useEffect(() => { if (window.location.hash === "#reserves") setTab("reserves"); }, []);
  const [photo, setPhoto] = useState<string | null>(null);
  const big = usePhotoUrl(repo, photo);
  const profileId = v?.profile?.id;
  useEffect(() => { void animalManifest().then(setManifest); }, []);
  useEffect(() => { if (repo && profileId) void repo.observations(profileId).then(setObs); }, [repo, profileId, v?.collection.individuals]);
  const fb = useMemo(() => fieldBook(obs), [obs]);

  return (
    <main className="page">
      <PageHeader title={t("fieldbook.title")} />
      <div className="pagebody">
        <div className="card fbhead" data-testid="fieldbook-head" style={{ backgroundImage: "linear-gradient(rgba(20,24,18,.55), rgba(20,24,18,.85)), url(/backgrounds/lake.webp)" }}>
          <h3>{t("fieldbook.found", { found: fb.speciesFound, total: fb.total })}</h3>
          <span className="homecard-bar fbbar" aria-hidden="true"><i style={{ width: `${Math.round((fb.speciesFound / fb.total) * 100)}%` }} /></span>
          {fb.speciesFound >= fb.total ? <p className="muted">{t("fieldbook.allFound")}</p>
            : fb.speciesFound === fb.total - 1 && !fb.entries.find((e) => e.species === "reindeer")?.found ? <p className="muted">{t("fieldbook.bonusLeft")}</p> : null}
        </div>
        <div className="segmented" role="tablist" aria-label={t("fieldbook.title")}>
          <button role="tab" aria-selected={tab === "animals"} className={tab === "animals" ? "on" : ""} onClick={() => { setTab("animals"); if (window.location.hash) history.replaceState(null, "", window.location.pathname); }} data-testid="fb-tab-animals">{t("fieldbook.tabAnimals")}</button>
          <button role="tab" aria-selected={tab === "reserves"} className={tab === "reserves" ? "on" : ""} onClick={() => setTab("reserves")} data-testid="fb-tab-reserves">{t("fieldbook.tabReserves")}</button>
        </div>
        {tab === "reserves" && <ReservesTab reserves={v?.reserves ?? []} totalM2={v?.totalAreaM2 ?? 0} />}
        {tab === "animals" && fb.speciesFound === 0 && <p className="muted">{t("fieldbook.empty")}</p>}
        {tab === "animals" && <div className="fbgrid">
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
        </div>}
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
