"use client";

import { useState } from "react";
import { PET_NAME_MAX } from "@/engine/world";
import type { ResidentView } from "@/play/session";
import { Modal } from "./Modal";
import { useLang, useT } from "./i18n";

/** Djurets bild, eller ett frågetecken som på kartan så länge arten inte är fotograferad. */
export function ResidentPic({ src }: { src?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="" /> : <span className="resunknown" aria-hidden="true"><span>?</span></span>;
}

/** Namnge ett inflyttat djur (Per 2026-12-30). Tomt fält tar bort namnet. */
export function NameDialog({ r, kind, img, onClose, onSave }: { r: Pick<ResidentView, "name" | "since">; kind: string; img?: string; onClose: () => void; onSave: (name: string) => void }) {
  const t = useT();
  const { lang } = useLang();
  const [name, setName] = useState(r.name ?? "");
  const same = name.trim() === (r.name ?? "");
  return (
    <Modal typing title={kind} onClose={onClose} actions={<>
      <button className="btn primary" type="submit" form="pet-name" disabled={same} data-testid="pet-save">{t("common.save")}</button>
      <button className="btn" type="button" onClick={onClose}>{t("common.cancel")}</button>
    </>}>
      <form id="pet-name" className="form petform" onSubmit={(e) => { e.preventDefault(); if (!same) onSave(name); }}>
        <div className="petpic">
          <ResidentPic src={img} />
          <p className="muted">{t("reserves.movedInDate", { date: new Date(r.since).toLocaleDateString(lang === "en" ? "en-GB" : "sv-SE", { day: "numeric", month: "long", year: "numeric" }) })}</p>
        </div>
        {/* Etiketten och fältet säger inte "namn" rakt av: då föreslår iPhone användarens egna kontaktuppgifter. */}
        <label className="field">{t("reserves.petName")}<input value={name} onChange={(e) => setName(e.target.value)} maxLength={PET_NAME_MAX} name="pet" autoComplete="off" autoCapitalize="words" enterKeyHint="done" autoFocus data-testid="pet-input" /></label>
      </form>
    </Modal>
  );
}
