import type { Rarity } from "@/engine/species";

/**
 * Djurens färger efter klass (fälttest 2: brons, silver och guld, så att man ser vilket djur som är värt mest). Klasserna och poängen är
 * oförändrade: vanlig = brons, ovanlig = silver, sällsynt = guld, mycket sällsynt = guld som glittrar (värt mest).
 */
export type Medal = "bronze" | "silver" | "gold";
export const MEDAL: Record<Rarity, Medal> = { common: "bronze", uncommon: "silver", rare: "gold", very_rare: "gold" };
/** Fyllnadsfärg (tassar, ring) per metall. Valda så att de syns mot kartans gröna och beige. */
export const MEDAL_COLOR: Record<Medal, string> = { bronze: "#a8612a", silver: "#8d9aa6", gold: "#d9a316" };
