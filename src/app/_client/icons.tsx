import type { Rarity } from "@/engine/species";
import { MEDAL } from "@/config/medals";

/**
 * Alla gränssnittets ikoner, på ett ställe: 24 × 24, rundade streck i textens färg (2 px). Inga emojier eller tecken som ikoner. Ikonerna är
 * dekor: knappen som bär dem har en text eller aria-label.
 */
const P = {
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  down: <path d="M5 9l7 7 7-7" />,
  up: <path d="M5 15l7-7 7 7" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.4 9.4a2.7 2.7 0 1 1 3.8 2.4c-.8.4-1.2.9-1.2 1.7v.3" /><circle cx="12" cy="17" r=".6" fill="currentColor" /></>,
  // Exakt symmetriskt kring mitten (12, 12): åtta lika tänder och navet som egen cirkel (Per: det gamla kugghjulet var snett).
  gear: <><path d="M19.26 10.59 L21.53 10.83 L21.53 13.17 L19.26 13.41 L18.13 16.14 L19.56 17.91 L17.91 19.56 L16.14 18.13 L13.41 19.26 L13.17 21.53 L10.83 21.53 L10.59 19.26 L7.86 18.13 L6.09 19.56 L4.44 17.91 L5.87 16.14 L4.74 13.41 L2.47 13.17 L2.47 10.83 L4.74 10.59 L5.87 7.86 L4.44 6.09 L6.09 4.44 L7.86 5.87 L10.59 4.74 L10.83 2.47 L13.17 2.47 L13.41 4.74 L16.14 5.87 L17.91 4.44 L19.56 6.09 L18.13 7.86 Z" /><circle cx="12" cy="12" r="3.2" /></>,
  install: <><path d="M12 4v10M8 10.5l4 4 4-4" /><path d="M5 17v2.5h14V17" /></>,
  camera: <><path d="M8.6 5.2 7.4 7H5a2.4 2.4 0 0 0-2.4 2.4v8.2A2.4 2.4 0 0 0 5 20h14a2.4 2.4 0 0 0 2.4-2.4V9.4A2.4 2.4 0 0 0 19 7h-2.4l-1.2-1.8a1.6 1.6 0 0 0-1.3-.7H9.9a1.6 1.6 0 0 0-1.3.7Z" /><circle cx="12" cy="13.2" r="3.9" /></>,
  fish: <><path d="M3 12c3.2-4.2 8.6-5 12.6-2.2L20 6.5v11l-4.4-3.3C11.6 17 6.2 16.2 3 12Z" /><circle cx="8" cy="11.2" r=".7" fill="currentColor" /></>,
  sound: <><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>,
  read: <><path d="M4.5 5.5H15a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9.5L6 18.8v-3.3H4.5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" fill="currentColor" /><path d="M20 8.5a3.8 3.8 0 0 1 0 4.8" /></>,
  pen: <path d="M4 20l1-4.5L16.2 4.3a1.8 1.8 0 0 1 2.5 0l1 1a1.8 1.8 0 0 1 0 2.5L8.5 19 4 20ZM14 6.5l3.5 3.5" />,
  record: <><circle cx="12" cy="15" r="5.5" /><path d="M8.5 10.5 5.5 3.5h4l2.5 6 2.5-6h4l-3 7" /></>,
} as const;
export type IconName = keyof typeof P;

export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[name]}</svg>;
}

/** Bocken på ett fotograferat djur på kartan (markörerna där är HTML, inte React). */
export const CHECK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

/** Startsidans två tecknade ikoner: en uppslagen bok med tass och kvist, och en ö med tre granar. Lätt ojämna linjer, som ritade för hand. */
export function BookDrawing() {
  return (
    <svg viewBox="0 0 96 64" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M48 13.5C40.6 7.4 27.4 5.6 13.6 8.2c-.9.2-1.4.8-1.3 1.7L11 46.8c13.6-2.9 28.6-1 37 6.4 8.6-7.4 23.4-9.2 37-6.3L83.8 9.8c0-.9-.6-1.5-1.5-1.6C68.6 5.6 55.4 7.5 48 13.5Z" />
      <path d="M48 14v38.4" />
      <path d="M6.6 14.6 5.2 53.4c14.2-1.6 27.8-1.6 37.4 3.4 3.6 1.8 7.2 1.8 10.8 0 9.6-5 23.2-5 37.4-3.4l-1.4-38.8" />
      <g fill="currentColor" stroke="none"><ellipse cx="29" cy="33.6" rx="6.2" ry="5" /><ellipse cx="21" cy="26.6" rx="2.6" ry="3.3" transform="rotate(-24 21 26.6)" /><ellipse cx="26.3" cy="22" rx="2.6" ry="3.5" transform="rotate(-6 26.3 22)" /><ellipse cx="32.4" cy="22.2" rx="2.6" ry="3.5" transform="rotate(8 32.4 22.2)" /><ellipse cx="37.4" cy="27.2" rx="2.5" ry="3.2" transform="rotate(26 37.4 27.2)" /></g>
      <path d="M59.4 39.4C62.6 31 68 24 74.6 18.6" strokeWidth="2.4" />
      <g fill="currentColor" stroke="none"><path d="M62.8 32.4c-4.4-.6-6.4-3.4-6.6-7.4 4.4.4 6.8 3.2 6.6 7.4Z" /><path d="M68 25.4c-2.8-2.6-3-5.8-1.2-9 2.8 2.6 3.2 5.8 1.2 9Z" /><path d="M64.6 32.6c1.6-3.8 5-5 9-4-1.8 3.8-5 5.2-9 4Z" /></g>
    </svg>
  );
}
export function IslandDrawing() {
  return (
    <svg viewBox="0 0 96 64" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g fill="currentColor" stroke="none"><path d="M49 2.4 41 14.2l3.6-.8-7 9.8 4.8-.8-7.4 10.4 12 .2v5.6h4.4v-5.7l11.8-.6-7.6-10.2 4.8.9-7.2-10 3.8.8Z" /><path d="m28.4 15.8-6 9 2.8-.6-5.2 7.4 3.4-.4-4.8 6.8 8 .2v3.4h3.8v-3.4l7.6-.4-4.6-6.6 3.4.5-5.2-7.3 2.8.6Z" /><path d="m69 17-5.6 8.4 2.6-.5-5 7 3.4-.4-4.6 6.5 7.6.2v4h3.6v-4l7.6-.5-4.6-6.2 3.2.5-5-7 2.6.6Z" /></g>
      <path d="M14.4 51.4c1.8-5.6 6.6-8.8 13-8.6 4.6-4.2 12.4-6.2 20.8-6 8.6-.1 15.8 2 20.4 6.2 6.6-.2 11.4 2.8 13.4 8.2" />
      <path d="M4.6 53.6c5.4-2.4 9.8-2.2 14.6.2 5 2.4 9.6 2.4 14.4 0 5-2.4 9.6-2.4 14.6 0 4.8 2.4 9.4 2.4 14.4 0 4.8-2.4 9.4-2.4 14.4 0 4.6 2.2 9 2.2 14.2-.2" />
      <path d="M30 61.4c4-1.4 7.4-1.2 11 .2M55.6 61.4c4-1.4 7.2-1.2 10.8.2" strokeWidth="2.4" />
    </svg>
  );
}

/** Klassmärket: brons en prick, silver två, guld tre och diamanten en slipad sten (formen säger samma sak som färgen). */
export function Medal({ rarity }: { rarity: Rarity }) {
  const m = MEDAL[rarity];
  if (m === "diamond") return <svg className={`medal m-${rarity}`} viewBox="0 0 14 10" aria-hidden="true"><path d="M3 0h8l3 3.4L7 10 0 3.4Z" fill="currentColor" /></svg>;
  const n = m === "bronze" ? 1 : m === "silver" ? 2 : 3;
  return <svg className={`medal m-${rarity}`} viewBox={`0 0 ${n * 12 - 2} 10`} aria-hidden="true">{Array.from({ length: n }, (_, i) => <circle key={i} cx={5 + i * 12} cy="5" r="5" fill="currentColor" />)}</svg>;
}
