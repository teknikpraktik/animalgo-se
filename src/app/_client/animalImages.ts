"use client";

import type { SpeciesId } from "@/engine/species";
import { BUILD_ID } from "./build";
import type { AnimalImages } from "./CameraView";
import { imagesFor, type VariantImages } from "@/camera/variants";

/**
 * Djurbilderna ur public/animals/manifest.json (spec: Bilder av djuren). Riktiga bilder byts in genom att lägga filerna i public/animals/ och
 * uppdatera manifestet; ingen kod behöver ändras. Licensen dokumenteras per art i manifestet.
 */
export interface AnimalManifest { version: number; species: Record<SpeciesId, { views: AnimalImages; license: string; placeholder?: boolean; variants?: Record<string, VariantImages> }> }

/** En individs bilder ur manifestet: variantens om de finns (plan fas 3, 1D), annars artens. */
export function animalImages(m: AnimalManifest | null, species: SpeciesId, variant?: string): AnimalImages | undefined {
  const s = m?.species[species];
  return s ? imagesFor(s.views, variant, s.variants) : undefined;
}

/**
 * Lägsta manifestversionen med den ullhåriga noshörningen (2026-12-27). Ett äldre manifest pekar på mammutbilderna, och de får aldrig
 * visas: då används inga bilder alls för det hemliga djuret.
 */
export const MANIFEST_MIN_VERSION = 3;

/**
 * Manifestet hämtas med byggets version i adressen, så att en äldre service worker (som svarar ur cachen först) inte ger ett gammalt
 * manifest efter en uppdatering. Utan nät används den vanliga adressen (den cachade kopian).
 */
let p: Promise<AnimalManifest | null> | null = null;
export function animalManifest(): Promise<AnimalManifest | null> {
  const get = (url: string) => fetch(url).then((r) => (r.ok ? (r.json() as Promise<AnimalManifest>) : Promise.reject(new Error(String(r.status)))));
  p ??= get(`/animals/manifest.json?v=${encodeURIComponent(BUILD_ID)}`).catch(() => get("/animals/manifest.json"))
    .then(upToDate).catch(() => { p = null; return null; });
  return p;
}

/** Ett manifest från före noshörningen: utan det hemliga djurets (mammutens) bilder. */
export function upToDate(m: AnimalManifest): AnimalManifest {
  if ((m.version ?? 0) >= MANIFEST_MIN_VERSION) return m;
  const { mammoth: _old, ...species } = m.species;
  return { ...m, species: species as AnimalManifest["species"] };
}
