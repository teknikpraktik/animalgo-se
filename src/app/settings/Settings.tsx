"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { LANGS, type Lang } from "@/i18n";
import { hasVoice } from "@/audio/voice";
import { audio } from "../_client/audio";
import { Backup } from "./Backup";
import { PageHeader } from "../_client/Modal";
import { Icon } from "../_client/icons";
import { useLang, useT } from "../_client/i18n";
import { useSession, useWalkView } from "../_client/SessionProvider";

/** Inställningar: hantera spelare (skapa, ändra, radera), ljud, säkerhetskopia. Vem som spelar väljs på startsidan. */
export function Settings() {
  const t = useT();
  const { setLang } = useLang();
  const ctx = useSession();
  const v = useWalkView();
  const soundOn = useSyncExternalStore(audio.subscribe, () => audio.enabled, () => true);
  const [newName, setNewName] = useState("");
  // Barn eller vuxen väljs aktivt (plan fas 3, 1A): inget är förvalt.
  const [newKind, setNewKind] = useState<"child" | "adult" | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  if (!ctx || !v?.profile) return <main className="page"><PageHeader title={t("settings.title")} /></main>;
  const s = ctx.session, p = v.profile;
  // Spelarna hanteras här (skapa, ändra, radera); vem som spelar väljs på startsidan (Per: två fristående funktioner).
  const create = async () => {
    if (!newKind) return;
    const np = await s.createProfile(newName.trim(), newKind, p.lang);
    if (np) { setCreated(np.name); setNewName(""); setNewKind(null); setAdding(false); }
  };
  return (
    <main className="page">
      <PageHeader title={t("settings.title")} />
      <div className="pagebody">
        {/* 1. Spelare: alla spelare, var och en går att ändra; nya skapas här men blir inte aktiva. */}
        <section className="form section" data-testid="settings-profiles">
          <h3>{t("settings.players")}</h3>
          <p className="muted">{t("settings.playersHint")}</p>
          <ul className="playerlist">
            {v.profiles.map((x) => {
              const open = editing === x.id, active = x.id === p.id;
              return (
                <li key={x.id} className={open ? "open" : ""}>
                  <button className="playerrow" aria-expanded={open} onClick={() => { setEditing(open ? null : x.id); setAdding(false); setCreated(null); }} data-testid={`player-${x.name}`}>
                    <span className="avatar" aria-hidden="true">{x.name.trim().charAt(0).toLocaleUpperCase("sv") || "?"}</span>
                    <span className="pname">{x.name}<small>{t(`settings.kind.${x.kind}`)} · {t(`lang.${x.lang}`)}</small></span>
                    {active && <span className="chip good">{t("settings.playingNow")}</span>}
                    <Icon name={open ? "up" : "down"} />
                  </button>
                  {open && (
                    <div className="subcard form" data-testid="player-editor">
                      <label className="field">{t("settings.name")}<input defaultValue={x.name} key={x.id} maxLength={30} onBlur={(e) => e.target.value.trim() && void s.updateProfile({ name: e.target.value.trim() }, x.id)} data-testid="profile-name" /></label>
                      <div className="field">{t("settings.kind")}
                        <div className="seg">{(["child", "adult"] as const).map((k) => <button key={k} className={`btn small ${x.kind === k ? "on" : ""}`} onClick={() => void s.updateProfile({ kind: k }, x.id)}>{t(`settings.kind.${k}`)}</button>)}</div>
                      </div>
                      <div className="field">{t("settings.language")}
                        <div className="seg">{LANGS.map((l: Lang) => <button key={l} className={`btn small ${x.lang === l ? "on" : ""}`} onClick={() => { if (active) setLang(l); void s.updateProfile({ lang: l }, x.id); }} data-testid={`lang-${l}`}>{t(`lang.${l}`)}</button>)}</div>
                      </div>
                      <div className="seg">
                        <button className="btn small" onClick={() => setEditing(null)} data-testid="player-done">{t("settings.done")}</button>
                        {v.profiles.length > 1 && (
                          <button className="btn small ghost danger" onClick={() => { if (confirm(t("settings.deleteConfirm", { name: x.name }))) { setEditing(null); void s.deleteProfile(x.id); } }} data-testid="delete-profile">{t("settings.deleteThis", { name: x.name })}</button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {created && <p className="good small" role="status" data-testid="player-created">{t("settings.created", { name: created })}</p>}
          {!adding ? (
            <button className="btn small" onClick={() => { setAdding(true); setEditing(null); setCreated(null); }} data-testid="add-profile">{t("settings.newProfile")}</button>
          ) : (
            <div className="subcard form" data-testid="new-player">
              <h4>{t("settings.newProfile")}</h4>
              <input placeholder={t("settings.newName")} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={30} data-testid="new-name" autoFocus />
              <div className="segmented" role="radiogroup" aria-label={t("settings.kind")}>{(["child", "adult"] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={newKind === k} className={newKind === k ? "on" : ""} onClick={() => setNewKind(k)} data-testid={`new-kind-${k}`}>{t(`settings.kind.${k}`)}</button>)}</div>
              {hasVoice(p.lang) && <p className="muted">{t("settings.kindHint")}</p>}
              {/* Skapa är den enda primära knappen i rutan (valet barn/vuxen ligger i en egen väljare), och den fyller raden. */}
              <div className="seg newplayer-actions">
                <button className="btn primary" disabled={!newName.trim() || !newKind} onClick={() => void create()} data-testid="create-profile">{t("settings.create")}</button>
                <button className="btn ghost" onClick={() => { setAdding(false); setNewName(""); setNewKind(null); }}>{t("common.cancel")}</button>
              </div>
            </div>
          )}
        </section>

        {/* 2. Ljud. */}
        <section className="form section">
          <h3>{t("settings.sound")}</h3>
          <div className="seg"><button className={`btn small ${soundOn ? "on" : ""}`} onClick={() => audio.setEnabled(true)}>{t("walk.soundOn")}</button><button className={`btn small ${!soundOn ? "on" : ""}`} onClick={() => audio.setEnabled(false)}>{t("walk.soundOff")}</button></div>
        </section>

        {/* 3. Data: säkerhetskopia. */}
        <Backup />

        {/* 4. Längst ner: radera profilen och diagnostik. */}
        <section className="form section">
          <h3>{t("settings.advanced")}</h3>
          <Link className="btn small" href="/field" data-testid="field-test">{t("settings.diagnostics")}</Link>
        </section>
      </div>
    </main>
  );
}
