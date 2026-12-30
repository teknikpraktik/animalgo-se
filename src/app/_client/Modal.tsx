// Origin: teknikpraktik/solosurvival@033a121 src/app/_client/Modal.tsx
"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { useWalkView } from "./SessionProvider";

/**
 * Gemensam dialog. Täcker hela skärmen (backdrop), respekterar safe areas och scrollar innehållet inuti dialogen, så
 * dialogens egna knappar (`actions`) alltid ligger synliga i botten. Ett X uppe till höger visas bara när dialogen får stängas;
 * obligatoriska beslut saknar X och måste besvaras med någon av knapparna.
 */
export function Modal({ title, onClose, children, actions, tone, typing }: { title: string; onClose?: () => void; children?: ReactNode; actions: ReactNode; tone?: "bad"; typing?: boolean }) {
  useEffect(() => {
    if (!onClose) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  // Rutor man skriver i (`typing`) ligger överst på skärmen. På iPhone lägger sig tangentbordet ovanpå sidan utan att sidan krymper, så höjden
  // som syns läses av och rutan hålls inom den.
  const [seen, setSeen] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const vv = typing ? window.visualViewport : null;
    if (!vv) return;
    const read = () => setSeen({ h: Math.round(vv.height), top: Math.round(vv.offsetTop) });
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => { vv.removeEventListener("resize", read); vv.removeEventListener("scroll", read); };
  }, [typing]);
  return (
    // Ett tryck utanför rutan stänger den, om den får stängas (Per). Obligatoriska beslut (utan onClose) stängs bara med knapparna.
    <div className={`modal-backdrop${typing ? " typing" : ""}`} style={seen ? ({ "--seen-h": `${seen.h}px`, "--seen-top": `${seen.top}px` } as CSSProperties) : undefined} role="dialog" aria-modal="true" aria-label={title} onClick={onClose ? (e) => { if (e.target === e.currentTarget) onClose(); } : undefined} data-testid="modal-backdrop">
      <div className={`modal${tone ? ` ${tone}` : ""}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && <CloseButton onClick={onClose} />}
        </div>
        {children && <div className="modal-body">{children}</div>}
        <div className="modal-actions">{actions}</div>
      </div>
    </div>
  );
}

/** Appens enda stängknapp. Blir en länk när `href` anges. */
export function CloseButton({ onClick, href, disabled, label }: { onClick?: () => void; href?: string; disabled?: boolean; label?: string }) {
  const t = useT();
  label ??= t("common.close");
  if (href) return <a className="xbtn" href={href} aria-label={label}><Icon name="close" /></a>;
  return <button className="xbtn" onClick={onClick} disabled={disabled} aria-label={label}><Icon name="close" /></button>;
}

/**
 * Sidhuvud: tillbaka och rubriken. Utan `href` leder tillbaka till kartan när en promenad pågår och annars till startsidan (Per: karta och
 * fältdagbok är de två huvudlägena under en promenad; förut kom man till startsidan från fältdagboken).
 */
export function PageHeader({ title, href }: { title: string; href?: string }) {
  const t = useT();
  const v = useWalkView();
  const toMap = href === undefined && v?.stage === "walking";
  const to = href ?? (toMap ? "/walk" : "/");
  return (
    <div className="topbar">
      {/* In-app navigation (not a page load), so the session survives. */}
      <Link className="pageback" href={to} aria-label={toMap ? t("common.backToMap") : t("common.back")} data-testid="page-back"><Icon name="back" /></Link>
      <h1>{title}</h1>
    </div>
  );
}
