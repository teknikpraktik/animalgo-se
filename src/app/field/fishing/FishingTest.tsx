"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fishRecords, recordOutcome, type CatchRecordInput } from "@/engine/fishWeight";
import { FishingView } from "../../_client/FishingView";
import { ALL_SPECIES, FISH_SPECIES, SECRET_SPECIES, isFish, type SpeciesId } from "@/engine/species";
import { FISH_BITE } from "@/engine/fishing";
import { FISH_RULES } from "@/play/fishingGame";
import { isFishScenario, scenarioState, type FishScenario } from "@/play/fishingScenarios";
import { PageHeader } from "../../_client/Modal";
import { useT } from "../../_client/i18n";

/**
 * Testsida för fiskevyn (fiske steg 2): öppnar vyn utan promenad, med vattnet 25 m rakt fram och kast åt alla håll (ingen kompass).
 * `?r=0.1` ger en fast slump (e2e: napp efter ca 3 s, inga nafs, abborre). `?sp=<art>` väljer fisken (e2e: den hemliga fiskens
 * diamantruta). Fångsten sparas inte här.
 *
 * Testlägen (fiskeuppgraderingen 2026-12-27): `?scen=wait|nibble|bite|rush|slack|snap|lost|landed` öppnar vyn direkt i det läget
 * (`play/fishingScenarios.ts`), `?child=1` i barnläget. Inga riktiga sparningar berörs.
 *
 * Fiskvikten (2026-12-27): `?w=<gram>,<gram>,…` ger fiskarna fasta vikter i tur och ordning (den sista upprepas). Fångsterna räknas i minnet på sidan (inte i samlingen), så att
 * fångstrutans personbästa går att prova: första fångsten, vanlig fångst och nytt rekord.
 */
export function FishingTest() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [child, setChild] = useState(false);
  const [fixed, setFixed] = useState<number | null>(null);
  const [forced, setForced] = useState<SpeciesId | null>(null);
  const [scen, setScen] = useState<FishScenario | null>(null);
  const [fixedW, setFixedW] = useState<number[] | null>(null);
  const wNext = useRef(0);
  const catches = useRef<CatchRecordInput[]>([]);
  /** Sparade fångster och den senaste bilden (e2e: fångsten sparas exakt en gång, och bilden har skärmens komposition). */
  const [saved, setSaved] = useState<{ n: number; url: string | null; w: number; h: number }>({ n: 0, url: null, w: 0, h: 0 });
  useEffect(() => {
    const q = new URLSearchParams(location.search), r = Number(q.get("r")), sp = q.get("sp") as SpeciesId | null, sc = q.get("scen");
    if (r > 0 && r < 1) setFixed(r);
    if (sp && [...ALL_SPECIES, ...SECRET_SPECIES].includes(sp) && isFish(sp)) setForced(sp);
    if (q.get("child") === "1") setChild(true);
    if (isFishScenario(sc)) { setScen(sc); setOpen(true); }
    const ws = (q.get("w") ?? "").split(",").map(Number).filter((w) => Number.isInteger(w) && w > 0);
    if (ws.length) setFixedW(ws);
  }, []);
  const initial = useMemo(() => {
    if (!scen) return undefined;
    const b = FISH_BITE[forced ?? "perch"];
    return scenarioState(scen, child ? FISH_RULES.child : FISH_RULES.adult, { strength: b.strength, tempo: b.tempo, jumpy: b.jumpy });
  }, [scen, forced, child]);
  const rand = useMemo(() => (fixed === null ? undefined : () => fixed), [fixed]);
  return (
    <main className="page" data-testid="fish-test" data-saved={saved.n}>
      <PageHeader title={t("field.fishingTest")} href="/field" />
      <div className="card stats">
        <div className="segmented small" role="radiogroup">
          <button role="radio" aria-checked={!child} className={!child ? "on" : ""} onClick={() => setChild(false)}>{t("settings.kind.adult")}</button>
          <button role="radio" aria-checked={child} className={child ? "on" : ""} onClick={() => setChild(true)} data-testid="fish-child">{t("settings.kind.child")}</button>
        </div>
        {/* Alla åtta fiskarna går att prova (AR-fångsten 2026-12-27): "Slump" lottar som vid vattnet. */}
        <label className="field">
          <span>{t("field.fishSpecies")}</span>
          <select value={forced ?? ""} onChange={(e) => setForced((e.target.value || null) as SpeciesId | null)} data-testid="fish-species-pick">
            <option value="">{t("field.fishRandom")}</option>
            {FISH_SPECIES.map((sp) => <option key={sp} value={sp}>{t(`species.${sp}`)}</option>)}
          </select>
        </label>
        <button className="btn primary" onClick={() => setOpen(true)} data-testid="fish-open">{t("fishing.open")}</button>
      </div>
      {saved.url && (
        <div className="card stats">
          <p className="muted">{t("field.fishSaved", { n: saved.n })}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={saved.url} alt="" style={{ width: "100%", borderRadius: 8 }} data-testid="fish-last-photo" data-w={saved.w} data-h={saved.h} />
        </div>
      )}
      {open && <FishingView target={{ distM: 25, bearingDeg: 0, tier: 2, water: "lake" }} recordOf={(sp) => fishRecords(catches.current)[sp]} child={child} textHelp={!child} getHeading={() => null} onClose={() => { setOpen(false); setScen(null); }} rand={rand} pickSpecies={forced ? () => forced : scen ? () => "perch" : undefined} initial={initial} pickWeight={fixedW ? () => fixedW[Math.min(fixedW.length - 1, wNext.current++)] : undefined}
        onCatch={async (sp, shot, g) => {
          setSaved((s) => { if (s.url) URL.revokeObjectURL(s.url); return { n: s.n + 1, url: URL.createObjectURL(shot.blob), w: shot.width, h: shot.height }; });
          const record = recordOutcome(fishRecords(catches.current)[sp], g);
          catches.current.push({ species: sp, weightG: g, tMs: Date.now() });
          const n = catches.current.filter((c) => c.species === sp).length;
          return { discovery: n === 1 ? "species" : "individual", speciesIndividuals: n, record };
        }} />}
    </main>
  );
}
