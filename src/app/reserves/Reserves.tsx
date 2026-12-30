"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { LEVELS, MAX_LEVEL, levelForArea, toNextLevelM2 } from "@/engine/levels";
import type { Reserve } from "@/geo/reserves/reserves";
import { PET_NAME_MAX } from "@/engine/world";
import { Icon } from "../_client/icons";
import { Modal, PageHeader } from "../_client/Modal";
import { useLang, useT } from "../_client/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { animalImages, animalManifest, type AnimalManifest } from "../_client/animalImages";
import { LEVEL_COLOR } from "@/config/palette";
import { pointInPolygon } from "@/geo/geometry";
import { totalWalkedM, type ResidentView } from "@/play/session";
import { Repo, type Observation } from "@/storage/repo";

const GameMap = dynamic(() => import("../_client/GameMap"), { ssr: false });
const MINS = LEVELS.minAreaM2 as readonly number[];
/** En fotbollsplan, 105 × 68 m. */
const PITCH_M: [number, number] = [105, 68];

/** Ett reservats utbredning [väst, syd, öst, nord] (yttre ringen). */
const bboxOf = (r: Reserve): [number, number, number, number] => {
  let w = Infinity, so = Infinity, e = -Infinity, n = -Infinity;
  for (const [lon, lat] of r.rings[0] ?? []) { w = Math.min(w, lon); e = Math.max(e, lon); so = Math.min(so, lat); n = Math.max(n, lat); }
  return [w, so, e, n];
};

/** Var på stegen 0–7 en areal ligger: heltalsdelen är nivån, decimalerna hur långt det är kvar till nästa. */
export function ladderPos(m2: number): number {
  const l = levelForArea(m2);
  if (l >= MAX_LEVEL) return MAX_LEVEL;
  const lo = l === 0 ? 0 : MINS[l - 1], hi = MINS[l];
  return l + Math.max(0, Math.min(1, (m2 - lo) / (hi - lo)));
}

function useFmtHa() {
  const { lang } = useLang();
  return (m2: number) => (m2 / 10_000).toLocaleString(lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: m2 >= 1_000_000 ? 0 : 1, minimumFractionDigits: m2 < 100_000 ? 1 : 0 });
}

/** Nivåstegen (Per): nivå 1–7 som steg på en mätare, med reservatets läge och gränserna i hektar. */
function LevelLadder({ m2 }: { m2: number }) {
  const t = useT();
  const fmtHa = useFmtHa();
  const level = levelForArea(m2);
  const pos = ladderPos(m2);
  return (
    <div className="ladder" data-testid="level-ladder" role="img" aria-label={t("reserves.ladderAria", { level, ha: fmtHa(m2) })}>
      <div className="ladder-track" aria-hidden="true">
        <i style={{ width: `${(pos / MAX_LEVEL) * 100}%` }} />
        <span className="ladder-me" style={{ left: `${(pos / MAX_LEVEL) * 100}%` }} />
      </div>
      <ol className="ladder-steps" aria-hidden="true">
        {MINS.map((min, i) => {
          const n = i + 1;
          return (
            <li key={n} className={n <= level ? "on" : ""} style={{ ["--c" as string]: LEVEL_COLOR[n] }} data-testid={`ladder-step-${n}`}>
              <b>{n}</b>
              <span>{min / 10_000}<i> ha</i></span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Nivåernas storlek i skala (Per: en grafisk förklaring): en ruta per nivå, inkapslade i hörnet, med reservatet som en fylld ruta med
 * samma areal och en fotbollsplan som jämförelse.
 */
function SizeSquares({ m2 }: { m2: number }) {
  const t = useT();
  const maxM2 = Math.max(MINS[MINS.length - 1], m2);
  const side = (a: number) => 100 * Math.sqrt(a / maxM2);
  const u = 100 / Math.sqrt(maxM2); // enheter per meter
  const me = side(m2);
  return (
    <figure className="sizes" data-testid="size-squares">
      <svg viewBox="-1 -1 102 102" role="img" aria-label={t("reserves.squaresAria")}>
        {/* Från nedre vänstra hörnet: största först, så att de mindre hamnar ovanpå. */}
        {[...MINS].reverse().map((min, j) => {
          const n = MINS.length - j, s = side(min);
          return <rect key={n} x={0} y={100 - s} width={s} height={s} fill={LEVEL_COLOR[n]} fillOpacity={0.1} stroke={LEVEL_COLOR[n]} strokeWidth={0.8} />;
        })}
        {m2 > 0 && <rect x={0} y={100 - me} width={me} height={me} fill="var(--lilac)" fillOpacity={0.45} stroke="var(--lilac-deep)" strokeWidth={0.6} data-testid="size-me" />}
        {MINS.map((min, i) => {
          const n = i + 1, s = side(min);
          return <text key={n} x={s - 1.6} y={100 - s + 5.6} textAnchor="end" fill={LEVEL_COLOR[n]} stroke="var(--paper)" strokeWidth={0.9} paintOrder="stroke" fontSize={n === 1 ? 4.5 : 5.2} fontWeight={700}>{n}</text>;
        })}
        <g transform={`translate(${side(MINS[0]) + 2} ${100 - 1.6 - PITCH_M[1] * u})`}>
          <rect width={PITCH_M[0] * u} height={PITCH_M[1] * u} fill="#3f8f3a" stroke="#fff" strokeWidth={0.35} />
          <line x1={(PITCH_M[0] * u) / 2} x2={(PITCH_M[0] * u) / 2} y1={0} y2={PITCH_M[1] * u} stroke="#fff" strokeWidth={0.3} />
        </g>
      </svg>
      <figcaption>
        <span><i className="sw me" />{t("reserves.legendMe")}</span>
        <span><i className="sw pitch" />{t("reserves.legendPitch")}</span>
      </figcaption>
    </figure>
  );
}

/**
 * Mina reservat (Per 2026-12-06): en egen sida bredvid kartan och Mina djur. Varje reservat räknas för sig: dess egen areal avgör nivån och
 * vilka djur som kan flytta in, inte den sammanlagda arealen. Överst det valda reservatet (först det största, eller det som kartans
 * ytchip pekar ut med #r=<id>) med nivåstegen och storlekarna i skala; sedan alla reservat på en karta och i en lista.
 */
export function ReservesPage() {
  const t = useT();
  const fmtHa = useFmtHa();
  const { lang } = useLang();
  const v = useWalkView();
  const reserves = v?.reserves;
  const sorted = useMemo(() => [...(reserves ?? [])].sort((a, b) => b.areaM2 - a.areaM2), [reserves]);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { const m = /^#r=(.+)$/.exec(window.location.hash); if (m) setSel(decodeURIComponent(m[1])); }, []);
  const cur = sorted.find((r) => r.id === sel) ?? sorted[0] ?? null;
  const curIdx = cur ? sorted.indexOf(cur) : -1;
  const fitTo = useMemo(() => (cur ? { id: cur.id, bbox: bboxOf(cur) } : null), [cur]);
  const rings = useMemo(() => sorted.map((r) => r.rings), [sorted]);
  const levels = useMemo(() => sorted.map((r) => levelForArea(r.areaM2)), [sorted]);
  const m2 = cur?.areaM2 ?? 0;
  const level = levelForArea(m2);
  const left = toNextLevelM2(m2);

  const km = (totalWalkedM(v ?? { walkedM: 0, walk: null }) / 1000).toLocaleString(lang === "en" ? "en-GB" : "sv-SE", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  // Arterna spelaren har fotograferat inne i det valda reservatet, det senaste först (visning; påverkar inga regler).
  const ctx = useSession();
  const profileId = v?.profile?.id;
  const [obs, setObs] = useState<Observation[]>([]);
  const [manifest, setManifest] = useState<AnimalManifest | null>(null);
  useEffect(() => { void animalManifest().then(setManifest); }, []);
  useEffect(() => { if (ctx?.db && profileId) void new Repo(ctx.db).observations(profileId).then(setObs); }, [ctx?.db, profileId]);
  const met = useMemo(() => {
    if (!cur) return [];
    return [...new Set([...obs].sort((a, b) => b.tMs - a.tMs).filter((o) => cur.rings[0] && pointInPolygon(o, cur.rings[0])).map((o) => o.species))];
  }, [obs, cur]);
  // Djuren som bor i det valda reservatet: hemmet ligger i ytan (reservat som växt ihop har bytt id), annars efter reservatets id.
  const living = useMemo(() => (v?.residents ?? []).filter((r) => cur && ((cur.rings[0] && pointInPolygon(r.home, cur.rings[0])) || r.reserveId === cur.id)), [v?.residents, cur]);
  const [naming, setNaming] = useState<ResidentView | null>(null);
  const kindOf = (r: ResidentView) => (r.species ? t(`species.${r.species}`) : t(`animal.unknownSize.${r.size}`));
  const imgOf = (r: ResidentView) => (r.species ? animalImages(manifest, r.species, r.variant)?.side.calm.src : undefined);

  return (
    <main className="page">
      <PageHeader title={t("reserves.title")} />
      <div className="pagebody">
        {/* Fjällen ur startsidans illustration: reservatet är en plats i samma värld. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="reshero" aria-hidden="true"><img className="reshero-art" src="/brand/fjall-1.webp" alt="" /></div>
        <header className="reshead" data-testid="reserves-head">
          {cur ? (
            <>
              <p>{t("reserves.reserveName", { n: curIdx + 1 })}{sorted.length > 1 && curIdx === 0 ? ` · ${t("reserves.largest")}` : ""}</p>
              <h2 data-testid="reserves-size">{fmtHa(m2)} ha</h2>
              <p data-testid="reserves-level"><span className="reslevel" style={{ ["--c" as string]: LEVEL_COLOR[level] }}>{level > 0 ? t("reserves.level", { level }) : t("reserves.level0")}</span>{level > 0 && <span className="muted"> {t(`walk.levelHint.${level as 1 | 2 | 3 | 4 | 5}`)}</span>}</p>
            </>
          ) : (
            <>
              <h2 className="reshead-none">{t("reserves.noneTitle")}</h2>
              <p data-testid="reserves-empty">{t("reserves.none")}</p>
            </>
          )}
          <LevelLadder m2={m2} />
          <p className="muted" data-testid="reserves-next">
            {left == null ? t("reserves.max") : t("reserves.next", { ha: fmtHa(left), level: level + 1, hint: t(`walk.levelHint.${(level + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7}`) })}
          </p>
        </header>
        {living.length > 0 && (
          <section>
            <h3>{t("reserves.living")}</h3>
            <ul className="resanimals reshome" data-testid="reserves-living">
              {living.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setNaming(r)} aria-label={r.name ? t("reserves.renameAria", { name: r.name, species: kindOf(r) }) : t("reserves.nameAria", { species: kindOf(r) })} data-testid="resident">
                    <ResidentPic src={imgOf(r)} />
                    <b>{r.name ?? kindOf(r)}</b>
                    {r.name ? <span>{kindOf(r)}</span> : <span className="resname-add"><Icon name="pen" />{t("reserves.giveName")}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {met.length > 0 && (
          <section>
            <h3>{t("reserves.animals")}</h3>
            <ul className="resanimals" data-testid="reserves-animals">
              {met.map((sp) => {
                const img = manifest?.species[sp]?.views.side.calm.src;
                // eslint-disable-next-line @next/next/no-img-element
                return <li key={sp}>{img && <img src={img} alt="" />}{t(`species.${sp}`)}</li>;
              })}
            </ul>
          </section>
        )}
        <SizeSquares m2={m2} />
        <p className="muted">{t("reserves.explain")}</p>
        <p className="muted" data-testid="reserves-walked">{t("reserves.walked", { km })}</p>
        {sorted.length > 0 && (
          <>
            <div className="fbmap" data-testid="reserves-map">
              <GameMap player={null} reserves={rings} reserveLevels={levels} fitTo={fitTo} zoom={14} scale />
            </div>
            <div className="fbreserves">
              {sorted.map((r, i) => {
                const l = levelForArea(r.areaM2);
                return (
                  <button key={r.id} className={`fbreserve ${cur?.id === r.id ? "on" : ""}`} onClick={() => setSel(r.id)} data-testid="reserve-row" aria-pressed={cur?.id === r.id}>
                    <span className="resrow"><b>{t("reserves.reserveName", { n: i + 1 })}</b><span className="reslevel" style={{ ["--c" as string]: LEVEL_COLOR[l] }}>{l > 0 ? t("reserves.levelShort", { level: l }) : "–"}</span></span>
                    <span>{fmtHa(r.areaM2)} ha · {new Date(r.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : "sv-SE", { day: "numeric", month: "short", year: "numeric" })}</span>
                    <span className="meter" aria-hidden="true"><i style={{ width: `${(ladderPos(r.areaM2) / MAX_LEVEL) * 100}%`, background: LEVEL_COLOR[l] }} /></span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
      {naming && <NameDialog r={naming} kind={kindOf(naming)} img={imgOf(naming)} onClose={() => setNaming(null)} onSave={(n) => { void ctx?.session.nameResident(naming.id, n); setNaming(null); }} />}
    </main>
  );
}

/** Djurets bild, eller ett frågetecken som på kartan så länge arten inte är fotograferad. */
function ResidentPic({ src }: { src?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" /> : <span className="resunknown" aria-hidden="true"><span>?</span></span>;
}

/** Namnge ett inflyttat djur (Per 2026-12-30). Tomt fält tar bort namnet. */
function NameDialog({ r, kind, img, onClose, onSave }: { r: ResidentView; kind: string; img?: string; onClose: () => void; onSave: (name: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const [name, setName] = useState(r.name ?? "");
  const same = name.trim() === (r.name ?? "");
  return (
    <Modal title={kind} onClose={onClose} actions={<>
      <button className="btn primary" type="submit" form="pet-name" disabled={same} data-testid="pet-save">{t("common.save")}</button>
      <button className="btn" type="button" onClick={onClose}>{t("common.cancel")}</button>
    </>}>
      <form id="pet-name" className="form petform" onSubmit={(e) => { e.preventDefault(); if (!same) onSave(name); }}>
        <ResidentPic src={img} />
        <p className="muted">{t("reserves.movedInDate", { date: new Date(r.since).toLocaleDateString(lang === "en" ? "en-GB" : "sv-SE", { day: "numeric", month: "long", year: "numeric" }) })}</p>
        <label className="field">{t("reserves.petName")}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={PET_NAME_MAX} autoComplete="off" autoCapitalize="words" enterKeyHint="done" autoFocus data-testid="pet-input" /></label>
      </form>
    </Modal>
  );
}
