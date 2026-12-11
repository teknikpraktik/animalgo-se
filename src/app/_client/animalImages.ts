"use client";

import type { SpeciesId } from "@/engine/species";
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

let p: Promise<AnimalManifest | null> | null = null;
export function animalManifest(): Promise<AnimalManifest | null> {
  p ??= fetch("/animals/manifest.json").then((r) => (r.ok ? (r.json() as Promise<AnimalManifest>) : null)).catch(() => { p = null; return null; });
  return p;
}
