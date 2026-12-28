"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { LEVELS, MAX_LEVEL, levelForArea, toNextLevelM2, type Level } from "@/engine/levels";
import { ALL_SPECIES, SECRET_SPECIES, SPECIES, type SpeciesId } from "@/engine/species";
import { DEFAULT_RESERVE_OPTIONS, type Reserve } from "@/geo/reserves/reserves";
import { PageHeader } from "../_client/Modal";
import { useLang, useT } from "../_client/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";
import { animalManifest, type AnimalManifest } from "../_client/animalImages";
import { LEVEL_COLOR } from "@/config/palette";
import { pointInPolygon } from "@/geo/geometry";
import { totalWalkedM } from "@/play/session";
import { Repo, type Observation } from "@/storage/repo";

const GameMap = dynamic(() => import("../_client/GameMap"), { ssr: false });
type StepLevel = Exclude<Level, 0>;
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

/** Hur stor del av vägen till nästa nivå som är gången (0–1); 1 på högsta nivån. */
const stepPart = (m2: number): number => (levelForArea(m2) >= MAX_LEVEL ? 1 : ladderPos(m2) - levelForArea(m2));

/** Mätaren till nästa nivå: från den nådda gränsen till nästa, med gränserna i hektar under. */
function NextMeter({ m2 }: { m2: number }) {
  const t = useT();
  const fmtHa = useFmtHa();
  const level = levelForArea(m2);
  const top = level >= MAX_LEVEL;
  return (
    <div className="nextmeter" data-testid="next-meter" role="img" aria-label={t("reserves.ladderAria", { level, max: MAX_LEVEL, ha: fmtHa(m2) })}>
      <div className="nextmeter-track"><i style={{ width: `${stepPart(m2) * 100}%`, background: LEVEL_COLOR[level] }} /></div>
      {!top && <div className="nextmeter-ends"><span>{level > 0 ? MINS[level - 1] / 10_000 : 0} ha</span><span>{MINS[level] / 10_000} ha</span></div>}
    </div>
  );
}

/**
 * Nivåstegen (Per 2026-12-27: tydligare vad som gäller och hur långt man har nått): en lodrät väg från 0 till 500 ha. Varje steg visar
 * gränsen, vad den ger, arterna som låses upp där (silhuett tills de är hittade) och om steget är nått eller hur mycket som saknas.
 * Linjen är fylld så långt reservatet räcker. Det hemliga djuret visas bara som ett frågetecken tills det är fotograferat.
 */
function LevelLadder({ m2, found, manifest }: { m2: number; found: SpeciesId[]; manifest: AnimalManifest | null }) {
  const t = useT();
  const fmtHa = useFmtHa();
  const level = levelForArea(m2);
  const rail = (n: number) => (n >= MAX_LEVEL ? null : (
    <span className="ladder-rail" aria-hidden="true">
      <i style={{ height: `${(n < level ? 1 : n === level ? stepPart(m2) : 0) * 100}%` }} />
      {n === level && m2 > 0 && <span className="ladder-me" data-testid="ladder-me" style={{ top: `${stepPart(m2) * 100}%` }} />}
    </span>
  ));
  const here = m2 > 0 && <span className="ladder-here">{t("reserves.here", { ha: fmtHa(m2) })}</span>;
  return (
    <section>
      <h3>{t("reserves.ladderTitle")}</h3>
      <ol className="ladder" data-testid="level-ladder">
        <li className={`on ${level === 0 ? "now" : ""}`} style={{ ["--c" as string]: LEVEL_COLOR[0] }} aria-current={level === 0 && m2 > 0 ? "step" : undefined}>
          {rail(0)}
          <b className="ladder-badge" aria-hidden="true" />
          <div className="ladder-body">
            <span className="ladder-head"><strong>{t("reserves.start", { ha: MINS[0] / 10_000 })}</strong></span>
            <span className="ladder-hint">{t("reserves.startHint")}</span>
            {level === 0 && here}
          </div>
        </li>
        {MINS.map((min, i) => {
          const n = (i + 1) as StepLevel, on = n <= level;
          const secretFound = n === MAX_LEVEL ? SECRET_SPECIES.filter((id) => found.includes(id)) : [];
          const unlocks: SpeciesId[] = [...ALL_SPECIES.filter((id) => SPECIES[id].needs?.minLevel === n), ...secretFound];
          return (
            <li key={n} className={`${on ? "on" : ""} ${n === level ? "now" : ""}`} style={{ ["--c" as string]: LEVEL_COLOR[n] }} aria-current={n === level ? "step" : undefined} data-testid={`ladder-step-${n}`}>
              {rail(n)}
              <b className="ladder-badge" aria-hidden="true">{n}</b>
              <div className="ladder-body">
                <span className="ladder-head">
                  <strong>{min / 10_000} ha</strong><span className="muted">{t("reserves.level", { level: n })}</span>
                  <span className="ladder-status">{on ? t("reserves.reached") : t("reserves.left", { ha: fmtHa(min - m2) })}</span>
                </span>
                <span className="ladder-hint">{t(`walk.levelHint.${n}`)}</span>
                {(unlocks.length > 0 || n === MAX_LEVEL) && (
                  <span className="ladder-animals">
                    {unlocks.map((id) => {
                      const src = manifest?.species[id]?.views.side.calm.src, has = found.includes(id);
                      // eslint-disable-next-line @next/next/no-img-element
                      return src && <img key={id} className={has ? "" : "missing"} src={src} alt={t(has ? "reserves.found" : "reserves.notFound", { species: t(`species.${id}`) })} />;
                    })}
                    {n === MAX_LEVEL && secretFound.length === 0 && <span className="ladder-secret" aria-hidden="true">?</span>}
                  </span>
                )}
                {n === level && here}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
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
      <h3>{t("reserves.sizesTitle")}</h3>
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
 * ytchip pekar ut med #r=<id>) med mätaren till nästa nivå och nivåstegen; sedan alla
 * reservat på en karta och i en lista, reglerna och storlekarna i skala.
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
  const residents = useMemo(() => {
    if (!cur) return [];
    return [...new Set([...obs].sort((a, b) => b.tMs - a.tMs).filter((o) => cur.rings[0] && pointInPolygon(o, cur.rings[0])).map((o) => o.species))];
  }, [obs, cur]);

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
              <p data-testid="reserves-level"><span className="reslevel" style={{ ["--c" as string]: LEVEL_COLOR[level] }}>{level > 0 ? t("reserves.level", { level }) : t("reserves.level0")}</span>{level > 0 && <span className="muted"> {t(`walk.levelHint.${level as StepLevel}`)}</span>}</p>
            </>
          ) : (
            <>
              <h2 className="reshead-none">{t("reserves.noneTitle")}</h2>
              <p data-testid="reserves-empty">{t("reserves.none")}</p>
            </>
          )}
          <NextMeter m2={m2} />
          <p data-testid="reserves-next">
            {left == null ? <b>{t("reserves.max")}</b> : <><b>{t("reserves.next", { ha: fmtHa(left), level: level + 1 })}</b><br /><span className="muted">{t("reserves.nextGives", { ha: MINS[level] / 10_000, hint: t(`walk.levelHint.${(level + 1) as StepLevel}`) })}</span></>}
          </p>
        </header>
        <LevelLadder m2={m2} found={v?.collection.species ?? []} manifest={manifest} />
        {residents.length > 0 && (
          <section>
            <h3>{t("reserves.animals")}</h3>
            <ul className="resanimals" data-testid="reserves-animals">
              {residents.map((sp) => {
                const img = manifest?.species[sp]?.views.side.calm.src;
                // eslint-disable-next-line @next/next/no-img-element
                return <li key={sp}>{img && <img src={img} alt="" />}{t(`species.${sp}`)}</li>;
              })}
            </ul>
          </section>
        )}
        {sorted.length > 0 && (
          <>
            <div className="fbmap" data-testid="reserves-map">
              <GameMap player={null} reserves={rings} reserveLevels={levels} fitTo={fitTo} zoom={14} scale />
            </div>
            <div className="fbreserves">
              {sorted.map((r, i) => {
                const l = levelForArea(r.areaM2), rest = toNextLevelM2(r.areaM2);
                return (
                  <button key={r.id} className={`fbreserve ${cur?.id === r.id ? "on" : ""}`} onClick={() => setSel(r.id)} data-testid="reserve-row" aria-pressed={cur?.id === r.id}>
                    <span className="resrow"><b>{t("reserves.reserveName", { n: i + 1 })}</b><span className="reslevel" style={{ ["--c" as string]: LEVEL_COLOR[l] }}>{l > 0 ? t("reserves.levelShort", { level: l }) : "–"}</span></span>
                    <span>{fmtHa(r.areaM2)} ha · {new Date(r.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : "sv-SE", { day: "numeric", month: "short", year: "numeric" })}</span>
                    <span className="meter" aria-hidden="true"><i style={{ width: `${stepPart(r.areaM2) * 100}%`, background: LEVEL_COLOR[l] }} /></span>
                    <span className="muted">{rest == null ? t("reserves.max") : t("reserves.next", { ha: fmtHa(rest), level: l + 1 })}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        <section data-testid="reserves-rules">
          <h3>{t("reserves.rulesTitle")}</h3>
          <ul className="resrules">
            <li>{t("reserves.rule.each")}</li>
            <li>{t("reserves.rule.zone", { m: LEVELS.zoneM })}</li>
            <li>{t("reserves.rule.grow")}</li>
            <li>{t("reserves.rule.cap", { ha: DEFAULT_RESERVE_OPTIONS.maxNewAreaPerWalkM2 / 10_000 })}</li>
          </ul>
        </section>
        <SizeSquares m2={m2} />
        <p className="muted" data-testid="reserves-walked">{t("reserves.walked", { km })}</p>
      </div>
    </main>
  );
}
