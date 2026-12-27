"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fishRecords, recordOutcome, type CatchRecordInput } from "@/engine/fishWeight";
import { animalManifest, type AnimalManifest } from "../../_client/animalImages";
import { FishingView } from "../../_client/FishingView";
import { ALL_SPECIES, SECRET_SPECIES, isFish, type SpeciesId } from "@/engine/species";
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
  const [manifest, setManifest] = useState<AnimalManifest | null>(null);
  useEffect(() => { void animalManifest().then(setManifest); }, []);
  const rand = useMemo(() => (fixed === null ? undefined : () => fixed), [fixed]);
  return (
    <main className="page">
      <PageHeader title={t("field.fishingTest")} href="/field" />
      <div className="card stats">
        <div className="segmented small" role="radiogroup">
          <button role="radio" aria-checked={!child} className={!child ? "on" : ""} onClick={() => setChild(false)}>{t("settings.kind.adult")}</button>
          <button role="radio" aria-checked={child} className={child ? "on" : ""} onClick={() => setChild(true)} data-testid="fish-child">{t("settings.kind.child")}</button>
        </div>
        <button className="btn primary" onClick={() => setOpen(true)} data-testid="fish-open">{t("fishing.open")}</button>
      </div>
      {open && <FishingView target={{ distM: 25, bearingDeg: 0, tier: 2, water: "lake" }} fishImage={(sp) => manifest?.species[sp]?.views.side.calm.src} child={child} textHelp={!child} getHeading={() => null} onClose={() => { setOpen(false); setScen(null); }} rand={rand} pickSpecies={forced ? () => forced : scen ? () => "perch" : undefined} initial={initial} pickWeight={fixedW ? () => fixedW[Math.min(fixedW.length - 1, wNext.current++)] : undefined}
        onCatch={async (sp, _shot, g) => {
          const record = recordOutcome(fishRecords(catches.current)[sp], g);
          catches.current.push({ species: sp, weightG: g, tMs: Date.now() });
          const n = catches.current.filter((c) => c.species === sp).length;
          return { discovery: n === 1 ? "species" : "individual", speciesIndividuals: n, record };
        }} />}
    </main>
  );
}
