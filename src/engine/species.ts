import { WATER_CLEARANCE_M, type Habitat } from "@/geo/environment";
import { EASE, PHOTO } from "./config";

/**
 * Artdata (spec: Djur och spelvärld → Arter, startvärden). Alla värden är konfigurerbara startvärden som justeras efter fälttest.
 * En ändring här ändrar världen: fingeravtrycket (src/tests/fixtures/world-fingerprint.txt) uppdateras i samma PR.
 */
export type SpeciesId =
  | "squirrel" | "hare" | "roe_deer" | "red_fox" | "hedgehog"
  | "badger" | "beaver" | "wild_boar" | "moose"
  | "capercaillie" | "otter" | "lynx"
  | "wolf" | "brown_bear" | "white_tailed_eagle"
  | "reindeer"
  // Katten (brons) och kronhjorten (silver), Per 2026-12-27.
  | "cat" | "red_deer"
  | "mammoth"
  // Fiskarna (fiske steg 3, 2026-12-26): räknas i samlingen som de andra djuren men finns aldrig på land (FISH_SPECIES).
  | "perch" | "pike" | "roach" | "bream" | "zander" | "brown_trout" | "salmon"
  // Regnbågsöringen (Per 2026-12-26: "en magisk regnbågsöring som specialfångst"); guld sedan 2026-12-27, förut hemlig diamant.
  | "rainbow_trout";
/** `legendary` (diamant): bara det hemliga djuret, den ullhåriga noshörningen (SECRET_SPECIES). Lottas aldrig som vanliga arter. */
export type Rarity = "common" | "uncommon" | "rare" | "very_rare" | "legendary";
export type DayPhase = "dawn" | "day" | "dusk" | "night";
/** Hur djuret flyr: springer, dyker undan i vatten (utter, bäver) eller lyfter (fåglar). */
export type Escape = "run" | "dive" | "fly";

export interface Variant { id: string; chance: number }

export interface Species {
  id: SpeciesId;
  rarity: Rarity;
  /** Vikt per habitat (0 = förekommer inte). "edge" är en bonus när skog finns inom 40 m men platsen inte är skog (skogsbryn). */
  habitat: Partial<Record<Habitat, number>> & { edge?: number };
  /** Aktivitet per dygnsfas 0–1 (spec: Aktiv). Saknad fas = inaktiv. */
  active: Partial<Record<DayPhase, number>>;
  /** Krav (spec: kolumnen Krav). */
  needs?: {
    /** Bara i vattenzonen: på land 12–100 m från större vatten. */
    waterZone?: boolean;
    /** Minsta vattenyta (m²) som räknas som "större vatten" för arten. Hav räknas alltid. */
    waterAreaM2?: number;
    /** Åar och bäckar räknas också som vatten för vattenzonen (bäver, utter). */
    streams?: boolean;
    /** Bara i höglänt terräng (fjällen och de högre delarna av norra Dalarna och Värmland), se `geo/regions.ts`. */
    upland?: boolean;
    /** Lägsta reservatsnivå där arten kan finnas (fas 2.3). */
    minLevel?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  };
  escape: Escape;
  /** Upptäcktsradie i gångtempo (m); multipliceras med tempofaktorn. */
  detectionM: number;
  /** Fotoavstånd (m): kameran blir aktiv inom detta. */
  photoM: number;
  /** Flyktbenägenhet 0–1: hur fort oron växer. */
  skittish: number;
  walkMps: number;
  fleeMps: number;
  /** Höjd i meter (för kameran). */
  heightM: number;
  /** Ungefärlig livslängd i världen när djuret inte störs (s): vanliga ersätts oftare, sällsynta lever längre (spec: Beteende). */
  lifetimeS: number;
  /** Sällsynta utseenden (spec: Varianter), med sannolikhet per individ. */
  variants?: Variant[];
  /**
   * Eget fotoavstånd (2026-12-24, mammuten): kameraknappen inom `rangeM`, stängning efter `rangeM + closeExtraM`, och bilden skarp ut till
   * `sharpToM`. Saknas det gäller PHOTO (20 och 30 m). Läs alltid via `photoRange`.
   */
  photo?: { rangeM: number; closeExtraM: number; sharpToM?: number };
  /** Fisk: fångas med fiske (`engine/fishing.ts`), lottas aldrig i världen. */
  fish?: true;
}

/** Grundvikt per klass utan reservat (nivå 0). Reservatsnivåerna (fas 2.3) höjer de ovanligare klasserna. */
export const RARITY_WEIGHT: Record<Rarity, number> = { common: 1, uncommon: 0.3, rare: 0.04, very_rare: 0, legendary: 0 };

/** Vattenzonen (spec: Vatten): på land minst 12 m och högst 100 m från större vatten. */
export const WATER_ZONE = { minM: WATER_CLEARANCE_M, maxM: 100, defaultAreaM2: 5000 } as const;

const L = { common: 1500, uncommon: 2400, rare: 3600, very_rare: 3600, legendary: 3600 };

/** Artdatan före lätthetsnivån (`EASE`): specens startvärden. */
export const BASE_SPECIES: Record<SpeciesId, Species> = {
  squirrel: {
    id: "squirrel", rarity: "common", escape: "run",
    habitat: { forest: 1, park: 1, urban: 0.5, grass: 0.2, field: 0.05, wetland: 0.2, open: 0.3 },
    active: { day: 1, dawn: 0.5, dusk: 0.3 },
    detectionM: 25, photoM: 15, skittish: 0.6, walkMps: 0.6, fleeMps: 4, heightM: 0.25, lifetimeS: L.common,
    variants: [{ id: "black", chance: 0.04 }],
  },
  hare: {
    id: "hare", rarity: "common", escape: "run",
    habitat: { forest: 0.6, edge: 0.6, grass: 1, field: 1, park: 0.2, urban: 0.05, wetland: 0.3, open: 0.6 },
    active: { dusk: 1, dawn: 1, day: 0.5, night: 0.5 },
    detectionM: 40, photoM: 25, skittish: 0.8, walkMps: 0.8, fleeMps: 9, heightM: 0.35, lifetimeS: L.common,
    variants: [{ id: "winter_white", chance: 0.05 }],
  },
  roe_deer: {
    id: "roe_deer", rarity: "common", escape: "run",
    habitat: { forest: 0.5, edge: 0.6, field: 1, grass: 0.8, park: 0.4, urban: 0.1, wetland: 0.4, open: 0.5 },
    active: { dusk: 1, dawn: 1, day: 0.6, night: 0.3 },
    detectionM: 70, photoM: 35, skittish: 0.7, walkMps: 0.6, fleeMps: 8, heightM: 0.8, lifetimeS: L.common,
    variants: [{ id: "big_buck", chance: 0.04 }],
  },
  red_fox: {
    id: "red_fox", rarity: "common", escape: "run",
    habitat: { forest: 0.6, edge: 0.3, field: 0.7, grass: 0.6, park: 0.6, urban: 0.5, wetland: 0.4, open: 0.6 },
    active: { dawn: 1, day: 0.7, dusk: 1, night: 1 },
    detectionM: 50, photoM: 30, skittish: 0.5, walkMps: 0.9, fleeMps: 6, heightM: 0.45, lifetimeS: L.common,
    variants: [{ id: "dark", chance: 0.03 }],
  },
  hedgehog: {
    id: "hedgehog", rarity: "common", escape: "run",
    habitat: { park: 1, urban: 0.7, grass: 0.4, edge: 0.3, forest: 0.1, field: 0.1, open: 0.3 },
    active: { dusk: 1, night: 1, dawn: 0.3, day: 0.1 },
    detectionM: 12, photoM: 8, skittish: 0.2, walkMps: 0.3, fleeMps: 0.8, heightM: 0.15, lifetimeS: L.common,
  },
  badger: {
    id: "badger", rarity: "common", escape: "run",
    habitat: { forest: 0.8, edge: 0.5, field: 0.2, grass: 0.1, park: 0.1, urban: 0.03, wetland: 0.1, open: 0.1 },
    active: { dusk: 1, night: 0.8, dawn: 0.3, day: 0.05 },
    detectionM: 35, photoM: 20, skittish: 0.5, walkMps: 0.5, fleeMps: 3, heightM: 0.35, lifetimeS: L.uncommon,
  },
  beaver: {
    id: "beaver", rarity: "common", escape: "dive",
    habitat: { forest: 1, wetland: 1, edge: 1, grass: 0.8, park: 0.5, field: 0.5, open: 0.8, urban: 0.1 },
    active: { dusk: 1, night: 0.7, dawn: 0.6, day: 0.1 },
    // Vid åar, bäckar och sjöar.
    needs: { waterZone: true, streams: true },
    detectionM: 40, photoM: 25, skittish: 0.6, walkMps: 0.5, fleeMps: 2.5, heightM: 0.4, lifetimeS: L.uncommon,
  },
  wild_boar: {
    id: "wild_boar", rarity: "common", escape: "run",
    habitat: { forest: 1, edge: 0.8, field: 0.8, grass: 0.3, wetland: 0.3, park: 0.05, urban: 0, open: 0.2 },
    active: { dusk: 1, night: 0.8, dawn: 0.6, day: 0.1 },
    detectionM: 45, photoM: 30, skittish: 0.5, walkMps: 0.8, fleeMps: 7, heightM: 0.9, lifetimeS: L.uncommon,
  },
  moose: {
    id: "moose", rarity: "uncommon", escape: "run",
    habitat: { forest: 1, wetland: 1, edge: 0.3, field: 0.3, grass: 0.1, park: 0.02, urban: 0, open: 0.1 },
    active: { dusk: 1, dawn: 1, day: 0.7, night: 0.2 },
    detectionM: 60, photoM: 40, skittish: 0.4, walkMps: 0.7, fleeMps: 6, heightM: 1.9, lifetimeS: L.uncommon,
    variants: [{ id: "big_bull", chance: 0.05 }],
  },
  capercaillie: {
    id: "capercaillie", rarity: "common", escape: "fly",
    // Specen: barrskog. OpenMapTiles skiljer inte barr- från lövskog i landcover, så all skog räknas.
    habitat: { forest: 1, wetland: 0.2, edge: 0.2 },
    active: { dawn: 1, day: 0.8, dusk: 0.3 },
    detectionM: 50, photoM: 30, skittish: 0.8, walkMps: 0.5, fleeMps: 0, heightM: 0.8, lifetimeS: L.rare,
  },
  otter: {
    id: "otter", rarity: "common", escape: "dive",
    habitat: { forest: 1, wetland: 1, edge: 1, grass: 0.7, park: 0.3, field: 0.5, open: 0.7, urban: 0.05 },
    active: { dusk: 1, night: 0.6, dawn: 0.7, day: 0.2 },
    needs: { waterZone: true, streams: true },
    detectionM: 40, photoM: 25, skittish: 0.7, walkMps: 0.8, fleeMps: 4, heightM: 0.3, lifetimeS: L.rare,
  },
  lynx: {
    id: "lynx", rarity: "very_rare", escape: "run",
    habitat: { forest: 1, edge: 0.4, wetland: 0.2 },
    active: { dusk: 1, night: 0.6, dawn: 0.6, day: 0.1 },
    needs: { minLevel: 5 },
    detectionM: 60, photoM: 35, skittish: 0.8, walkMps: 0.8, fleeMps: 8, heightM: 0.65, lifetimeS: L.rare,
  },
  wolf: {
    id: "wolf", rarity: "very_rare", escape: "run",
    habitat: { forest: 1, edge: 0.3, wetland: 0.3 },
    active: { dusk: 1, night: 0.6, dawn: 0.7, day: 0.1 },
    needs: { minLevel: 6 },
    // 80 m igen (2026-12-25), som före fotoavståndet 20 m (då 57 m); blir 56 m efter EASE (0,7).
    detectionM: 80, photoM: 45, skittish: 0.8, walkMps: 1.2, fleeMps: 9, heightM: 0.8, lifetimeS: L.very_rare,
  },
  brown_bear: {
    id: "brown_bear", rarity: "very_rare", escape: "run",
    habitat: { forest: 1, wetland: 0.4, edge: 0.3 },
    active: { day: 1, dusk: 1, dawn: 0.6, night: 0.1 },
    needs: { minLevel: 6 },
    detectionM: 60, photoM: 45, skittish: 0.4, walkMps: 0.8, fleeMps: 6, heightM: 1.1, lifetimeS: L.very_rare,
  },
  white_tailed_eagle: {
    id: "white_tailed_eagle", rarity: "rare", escape: "fly",
    habitat: { forest: 1, wetland: 1, edge: 1, grass: 1, field: 1, open: 1, park: 0.3, urban: 0 },
    active: { day: 1, dawn: 0.3, dusk: 0.3 },
    // Sitter högt vid kusten eller stora sjöar (≥ 50 ha). Silver sedan 2026-11-28 (förut mycket sällsynt och bara på nivå 3).
    needs: { waterZone: true, waterAreaM2: 500_000 },
    detectionM: 80, photoM: 50, skittish: 0.6, walkMps: 0, fleeMps: 0, heightM: 0.9, lifetimeS: L.very_rare,
  },
  // Tillägg utöver specens 15 arter (Pers önskemål 2026-11-21): bara i höglänt terräng, till exempel Sälen, Idre, Branäs och fjällen,
  // och sedan 2026-12-25 även på toppen av en backe som är minst 20 m högre än omgivningen (Bryngfjordsbacken i Karlstad).
  reindeer: {
    id: "reindeer", rarity: "uncommon", escape: "run",
    habitat: { open: 1, grass: 1, wetland: 0.8, forest: 0.6, edge: 0.8, field: 0.3, park: 0.05, urban: 0 },
    active: { dawn: 1, day: 0.8, dusk: 1, night: 0.3 },
    needs: { upland: true },
    detectionM: 50, photoM: 30, skittish: 0.35, walkMps: 0.7, fleeMps: 6, heightM: 1.1, lifetimeS: L.uncommon,
    variants: [{ id: "white", chance: 0.03 }],
  },
  // Katten (Per 2026-12-27: "vanlig; nära byggnader, gårdar och trädgårdar; mindre skygg; kan vila; vänder sig nyfiket mot spelaren").
  // Bebyggelse och park väger tyngst, åker och äng (gårdar) en del, skogen nästan inget. Den är lugnare än andra djur (skittish) och kortare
  // upptäcktsradie; nyfikenheten är bildvalet i manifestet (uppmärksam = framifrån, blicken mot spelaren) och vilan är gångarten (GAIT).
  cat: {
    id: "cat", rarity: "common", escape: "run",
    habitat: { urban: 1, park: 1, field: 0.6, grass: 0.6, edge: 0.3, open: 0.4, forest: 0.05, wetland: 0.05 },
    active: { dawn: 1, dusk: 1, night: 0.8, day: 0.6 },
    detectionM: 20, photoM: 15, skittish: 0.25, walkMps: 0.5, fleeMps: 4, heightM: 0.32, lifetimeS: L.common,
  },
  // Kronhjorten (Per 2026-12-27: "nytt silverdjur"): ovanlig, i skog, skogsbryn och på öppen mark, mest i skymning och gryning. Skygg
  // som rådjuret men större (bilden med hornen är ungefär 1,8 m hög).
  red_deer: {
    id: "red_deer", rarity: "uncommon", escape: "run",
    habitat: { forest: 1, edge: 0.8, field: 0.8, grass: 0.6, wetland: 0.4, open: 0.4, park: 0.05, urban: 0 },
    active: { dusk: 1, dawn: 1, night: 0.5, day: 0.3 },
    detectionM: 70, photoM: 40, skittish: 0.75, walkMps: 0.7, fleeMps: 8, heightM: 1.8, lifetimeS: L.uncommon,
  },
  // Det hemliga diamantdjuret (2026-12-24): flyttar in när ett enskilt reservat når nivå 7 (SECRET_RESERVE_M2, 500 ha).
  // Lottas aldrig: finns inte i ALL_SPECIES. Lugn (motorn), aktiv dygnet runt i alla miljöer.
  // Sedan 2026-12-27 är det en ullhårig noshörning (Coelodonta antiquitatis; Per: "Noshörning ersätter"), inte en mammut. Id:t `mammoth`
  // är kvar så att sparade spel (inflyttade djur, observationer, foton, export) fungerar utan migrering; allt spelaren ser och hör är
  // noshörningens (namn, bilder, läte, röst; filerna heter woolly_rhino, se MEDIA_NAME). Höjden i kameran är kvar 4 m (en riktig ullhårig
  // noshörning var ungefär 2 m), eftersom fotovillkoren (knappen vid 100 m, minst 10 % av bildhöjden där) skulle ändras annars.
  mammoth: {
    id: "mammoth", rarity: "legendary", escape: "run",
    habitat: { forest: 1, edge: 1, wetland: 1, grass: 1, field: 1, open: 1, park: 1, urban: 1 },
    active: { dawn: 1, day: 1, dusk: 1, night: 1 },
    detectionM: 0, photoM: 100, skittish: 0, walkMps: 0.3, fleeMps: 0, heightM: 4, lifetimeS: L.legendary,
    // Så stor att den syns och går att fota på långt håll: knappen vid 100 m, stängning vid 120 m, skarp ut till 100 m.
    photo: { rangeM: 100, closeExtraM: 20, sharpToM: 100 },
  },
  // Fiskarna (Per 2026-12-26: "gör fiskarna som bronsdjur i allmänhet, kanske öring kan vara silver och lax guld"). Fälten för djur på
  // land används inte; var de nappar och hur starka de är står i `engine/fishing.ts`. Höjden är fiskens längd (fångstbilden).
  perch: fishSpecies("perch", "common", 0.25),
  pike: fishSpecies("pike", "common", 0.7),
  roach: fishSpecies("roach", "common", 0.2),
  bream: fishSpecies("bream", "common", 0.4),
  zander: fishSpecies("zander", "common", 0.55),
  brown_trout: fishSpecies("brown_trout", "uncommon", 0.4),
  // Per 2026-12-27: "flytta regnbågsöringen från hemlig fångst till ett gulddjur. flytta ner laxen till ett silverdjur." Laxen är
  // sällsynt (silver) utan reservatskrav; regnbågsöringen är mycket sällsynt (guld) och nappar, som de andra guldarterna, bara i ett
  // reservat på minst nivå 5 (100 ha, Per 2026-12-28).
  salmon: fishSpecies("salmon", "rare", 0.8),
  rainbow_trout: { ...fishSpecies("rainbow_trout", "very_rare", 0.5), needs: { minLevel: 5 } },
};

function fishSpecies(id: SpeciesId, rarity: Rarity, lengthM: number): Species {
  return { id, rarity, fish: true, escape: "dive", habitat: {}, active: { dawn: 1, day: 1, dusk: 1, night: 1 }, detectionM: 0, photoM: 0, skittish: 0, walkMps: 0, fleeMps: 0, heightM: lengthM, lifetimeS: L.common };
}

/** Artdatan i spelet: fotoavstånd och upptäcktsradie justerade per klass (`EASE`; oron i motorn). */
export const SPECIES: Record<SpeciesId, Species> = Object.fromEntries(Object.entries(BASE_SPECIES).map(([id, s]) => {
  const e = EASE[s.rarity];
  return [id, { ...s, photoM: Math.round(s.photoM * e.photo), detectionM: Math.round(s.detectionM * e.detection) }];
})) as Record<SpeciesId, Species>;

/**
 * Gångart på tomgång (fälttest 2: "djuren ska röra sig kontinuerligt med en fart som är naturlig för djuret; snabba djur som haren kan
 * stanna till ibland och gå sakta ibland"). `mps`: lägsta och högsta fart (m/s) för en sträcka; farten lottas per sträcka och är oftast
 * lugn. `pause`: andel av momenten då djuret står still en kort stund (betar, vilar, spanar). Havsörnen sitter still.
 */
export const GAIT: Record<SpeciesId, { mps: [number, number]; pause: number }> = {
  squirrel: { mps: [0.4, 2.5], pause: 0.45 },
  hare: { mps: [0.3, 3.0], pause: 0.4 },
  roe_deer: { mps: [0.3, 1.4], pause: 0.3 },
  red_fox: { mps: [0.5, 1.8], pause: 0.2 },
  hedgehog: { mps: [0.1, 0.4], pause: 0.25 },
  badger: { mps: [0.2, 0.8], pause: 0.3 },
  beaver: { mps: [0.2, 0.6], pause: 0.4 },
  wild_boar: { mps: [0.3, 1.1], pause: 0.3 },
  moose: { mps: [0.3, 1.2], pause: 0.35 },
  capercaillie: { mps: [0.1, 0.5], pause: 0.45 },
  otter: { mps: [0.3, 1.5], pause: 0.3 },
  lynx: { mps: [0.3, 1.3], pause: 0.3 },
  wolf: { mps: [0.6, 2.0], pause: 0.2 },
  brown_bear: { mps: [0.3, 1.0], pause: 0.35 },
  white_tailed_eagle: { mps: [0, 0], pause: 1 },
  reindeer: { mps: [0.3, 1.3], pause: 0.3 },
  // Katten står still och vilar ofta, och går mest lugnt.
  cat: { mps: [0.2, 1.0], pause: 0.55 },
  red_deer: { mps: [0.3, 1.4], pause: 0.3 },
  mammoth: { mps: [0.15, 0.4], pause: 0.5 },
  perch: { mps: [0, 0], pause: 1 }, pike: { mps: [0, 0], pause: 1 }, roach: { mps: [0, 0], pause: 1 }, bream: { mps: [0, 0], pause: 1 },
  zander: { mps: [0, 0], pause: 1 }, brown_trout: { mps: [0, 0], pause: 1 }, salmon: { mps: [0, 0], pause: 1 },
  rainbow_trout: { mps: [0, 0], pause: 1 },
};

/**
 * Artens fotoavstånd: `rangeM` (kameraknappen, avtryckaren, stjärnorna), `closeM` (den öppna kameran stängs efter detta) och `blurRefM`
 * (bildens skärpa räknas mot detta; distanceQuality är 1 ut till halva). Standard är PHOTO; mammuten har egna.
 */
export function photoRange(id: SpeciesId): { rangeM: number; closeM: number; blurRefM: number } {
  const p = BASE_SPECIES[id].photo;
  const rangeM = p?.rangeM ?? PHOTO.rangeM, closeM = rangeM + (p?.closeExtraM ?? PHOTO.closeExtraM);
  return { rangeM, closeM, blurRefM: p?.sharpToM ? 2 * p.sharpToM : closeM };
}

/**
 * Hemliga arter: lottas aldrig som vanliga arter (inte som vanligt djur, reservatsdjur, observation eller napp) och räknas inte i
 * samlingens räknare; visas som "+1" i diamant. Den ullhåriga noshörningen (id `mammoth`) flyttar in i ett stort reservat.
 * Regnbågsöringen var hemlig 2026-12-26 och är sedan 2026-12-27 en vanlig guldfisk.
 */
export const SECRET_SPECIES = ["mammoth"] as const satisfies readonly SpeciesId[];
export type SecretSpeciesId = (typeof SECRET_SPECIES)[number];

/**
 * Filnamn för artens läte och röst (public/sounds, public/voice), om det inte är artens id. Den ullhåriga noshörningen har kvar mammutens
 * id men egna filer med nya namn, så att en cachad mammutfil (service workern) aldrig spelas.
 */
export const MEDIA_NAME: Partial<Record<SpeciesId, string>> = { mammoth: "woolly_rhino" };
export const mediaName = (id: SpeciesId): string => MEDIA_NAME[id] ?? id;
export const isSecret = (id: SpeciesId): boolean => (SECRET_SPECIES as readonly SpeciesId[]).includes(id);
/** Samlingens arter: djuren på land och fiskarna, i specens ordning. Det hemliga djuret är inte med. */
export const ALL_SPECIES = (Object.keys(SPECIES) as SpeciesId[]).filter((id) => !isSecret(id));
export const isFish = (id: SpeciesId): boolean => !!BASE_SPECIES[id].fish;
/** Fiskarna, som fångas med fiske. */
export const FISH_SPECIES = ALL_SPECIES.filter(isFish);
/** Djuren på land (16) som lottas i världen, som reservatsdjur och som observationer. Fiskarna är inte med. */
export const LAND_SPECIES = ALL_SPECIES.filter((id) => !isFish(id));

/** Var platsen ligger i förhållande till vatten, för vattenarterna. */
export interface WaterContext {
  /** Avstånd (m) till närmaste vatten av minst den storlek arten kräver (med `streams` även åar och bäckar), eller Infinity. */
  distToWater(minAreaM2: number, streams?: boolean): number;
}

export interface WeightContext {
  habitat: Habitat;
  forestNear: boolean;
  water: WaterContext;
  phase: DayPhase;
  /** Reservatsnivå på platsen (0 utanför reservat). */
  level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Platsen ligger i höglänt terräng (`geo/regions.ts`). */
  upland?: boolean;
  /** Klassvikter för nivån (fas 2.3); standard RARITY_WEIGHT. */
  rarityWeight?: Record<Rarity, number>;
}

export function inWaterZone(s: Species, w: WaterContext): boolean {
  const d = w.distToWater(s.needs?.waterAreaM2 ?? WATER_ZONE.defaultAreaM2, s.needs?.streams);
  return d >= WATER_ZONE.minM && d <= WATER_ZONE.maxM;
}

/** Artens vikt på en plats: habitat (+ skogsbryn) × klassvikt × aktivitet, med specens krav (vattenzon, nivå). */
export function speciesWeight(s: Species, c: WeightContext): number {
  if ((s.needs?.minLevel ?? 0) > c.level) return 0;
  if (s.needs?.upland && !c.upland) return 0;
  if (s.needs?.waterZone && !inWaterZone(s, c.water)) return 0;
  const base = s.habitat[c.habitat] ?? 0;
  const edge = c.forestNear && c.habitat !== "forest" ? s.habitat.edge ?? 0 : 0;
  return Math.max(base, edge) * (c.rarityWeight ?? RARITY_WEIGHT)[s.rarity] * (s.active[c.phase] ?? 0);
}

/** Storleken på ett djur som ännu är okänt för spelaren (kartans kort och Mina reservat). Det hemliga djuret är "giant". */
export type SizeClass = "small" | "medium" | "large" | "giant";
export const sizeOf = (sp: SpeciesId): SizeClass => (isSecret(sp) ? "giant" : SPECIES[sp].heightM < 0.45 ? "small" : SPECIES[sp].heightM < 1 ? "medium" : "large");

/** Tempo och upptäcktsfaktor (spec: stilla 0,4 · smyg 0,7 · gång 1,0 · spring 1,6). */
export type Tempo = "still" | "sneak" | "walk" | "run";
export const TEMPO_FACTOR: Record<Tempo, number> = { still: 0.4, sneak: 0.7, walk: 1, run: 1.6 };
