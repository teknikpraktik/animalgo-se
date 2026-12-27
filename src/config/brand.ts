/**
 * Produktens publika namn och varumärkestexter, på ett ställe.
 *
 * Skrivregler: Animal Go, med gemener, både i titeln och i löpande text på båda språken. Interna identifierare (databasnamn, lagringsnycklar, exportformat, världsnyckel, cachenamn, paketnamn)
 * använder "animal-go". Databasnamnet, lagringsnycklarna, exportformatet och världsnyckeln bär spelarnas data och den delade världen: byt dem inte när det väl finns spelare.
 */
export const BRAND = {
  /** Titel, appnamn, ikonnamn på hemskärmen. */
  name: "Animal Go",
  /** I löpande svensk text. */
  prose: { sv: "Animal Go", en: "Animal Go" },
  /** Webbläsarens titel. */
  title: "Animal Go – Wildlife Adventure",
  /** Produktionens adress (delningsbildens adress måste vara fullständig). */
  url: "https://animalgo-se.vercel.app",
  /** Kort beskrivning (manifest, metadata, delning). */
  description: "Upptäck och fotografera vilda djur där du går, och skapa egna naturreservat genom att gå slutna slingor.",
} as const;

/**
 * Filnamn vid delning och export: bara ASCII. Webbläsare (bl.a. Chromium) ignorerar `download`-namn med tecken som Å och sparar då filen
 * som "download". Därför innehåller filnamnen inte produktnamnet, och å/ä/ö skrivs a/a/o.
 */
export function asciiFileName(name: string): string {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_");
}
