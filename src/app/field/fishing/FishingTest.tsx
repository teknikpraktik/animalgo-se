"use client";
import { useEffect, useMemo, useState } from "react";
import { animalManifest, type AnimalManifest } from "../../_client/animalImages";
import { FishingView } from "../../_client/FishingView";
import { PageHeader } from "../../_client/Modal";
import { useT } from "../../_client/i18n";

/**
 * Testsida för fiskevyn (fiske steg 2): öppnar vyn utan promenad, med vattnet 25 m rakt fram och kast åt alla håll (ingen kompass).
 * `?r=0.1` ger en fast slump (e2e: napp efter ca 3 s, inga nafs, abborre). Fångsten sparas inte här.
 */
export function FishingTest() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [child, setChild] = useState(false);
  const [fixed, setFixed] = useState<number | null>(null);
  useEffect(() => { const r = Number(new URLSearchParams(location.search).get("r")); if (r > 0 && r < 1) setFixed(r); }, []);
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
      {open && <FishingView target={{ distM: 25, bearingDeg: 0, tier: 2, water: "lake" }} fishImage={(sp) => manifest?.species[sp]?.views.side.calm.src} child={child} textHelp={!child} getHeading={() => null} onClose={() => setOpen(false)} rand={rand} />}
    </main>
  );
}
