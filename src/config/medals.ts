import type { Rarity } from "@/engine/species";

/**
 * Djurens färger efter klass: brons, silver och guld, så att man ser hur sällsynt ett djur är (inga poäng). Guld är exklusivt.
 * vanlig = brons (8 arter), ovanlig och sällsynt = silver (5), mycket sällsynt = guld som glittrar (3: varg, brunbjörn, lodjur).
 */
/** Platina: bara det hemliga djuret (ljus, kall och glänsande, tydligt skild från silver). */
export type Medal = "bronze" | "silver" | "gold" | "platinum";
export const MEDAL: Record<Rarity, Medal> = { common: "bronze", uncommon: "silver", rare: "silver", very_rare: "gold", legendary: "platinum" };
/** Fyllnadsfärg (tassar, ring) per metall. Valda så att de syns mot kartans gröna och beige. */
export const MEDAL_COLOR: Record<Medal, string> = { bronze: "#a8612a", silver: "#8d9aa6", gold: "#d9a316", platinum: "#dfeaf2" };
