import { fromLocal, toLocal, type LatLon } from "@/geo/geometry";
import { safeSegment, safeSpot, type Environment, type Habitat } from "@/geo/environment";
import { rand, type RngHolder } from "./core/rng";
import { BEHAVIOR, MAMMOTH, SPAWN, WORLD } from "./config";
import { hash32, idOf } from "./hash";
import { LAND_SPECIES, GAIT, SPECIES, WATER_ZONE, inWaterZone, speciesWeight, type DayPhase, type Rarity, type SpeciesId, type WaterContext } from "./species";
import { LEVELS, inside, type Level, type LevelIndex } from "./levels";
import { dayPhase } from "./sun";
import { isUpland } from "@/geo/regions";
import { UPLAND_PROMINENCE_M } from "@/geo/terrain";

/**
 * Den delade, deterministiska världen (spec: Djur och spelvärld → Deterministisk värld). Ingen server: varje telefon räknar fram samma
 * individer ur (ruta, tidsfönster, världsnyckel) och samma miljödata.
 */
export interface Cell { row: number; col: number }

const M_PER_DEG = 111_320;
const CELL_DLAT = WORLD.cellM / M_PER_DEG;

/** Rutnät i grader: rader med fast höjd, kolumner med bredd efter radens latitud (rutorna är ~250 × 250 m överallt). */
export function cellOf(p: LatLon): Cell {
  const row = Math.floor(p.lat / CELL_DLAT);
  return { row, col: Math.floor(p.lon / cellDLon(row)) };
}
function cellDLon(row: number): number {
  const lat = (row + 0.5) * CELL_DLAT;
  return WORLD.cellM / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
}
export function cellBounds(c: Cell): { s: number; n: number; w: number; e: number } {
  const dLon = cellDLon(c.row);
  return { s: c.row * CELL_DLAT, n: (c.row + 1) * CELL_DLAT, w: c.col * dLon, e: (c.col + 1) * dLon };
}
/** Rutor vars mittpunkt ligger inom `r` m (plus en halv ruta) från p. */
export function cellsAround(p: LatLon, r: number): Cell[] {
  const out: Cell[] = [];
  const c0 = cellOf(p);
  const k = Math.ceil(r / WORLD.cellM) + 1;
  for (let dr = -k; dr <= k; dr++) {
    const row = c0.row + dr;
    const dLon = cellDLon(row);
    const lat = (row + 0.5) * CELL_DLAT;
    const colC = Math.floor(p.lon / dLon);
    for (let dc = -k; dc <= k; dc++) {
      const col = colC + dc;
      const ctr = toLocal(p, { lat, lon: (col + 0.5) * dLon });
      if (Math.hypot(ctr.x, ctr.y) <= r + WORLD.cellM * 0.75) out.push({ row, col });
    }
  }
  return out;
}

export const windowOf = (tMs: number) => Math.floor(tMs / WORLD.windowMs);
export const cellSeed = (c: Cell, window: number) => hash32(WORLD.key, c.row, c.col, window);

/** En möjlig individ: samma på alla telefoner för samma ruta, fönster och miljö. */
export interface Candidate {
  id: string;
  species: SpeciesId;
  home: LatLon;
  /** Seed för individens egna slumpval (rörelser, flykt). */
  seed: number;
  cell: Cell;
  window: number;
  /** Ordning inom rutan (löpnummer). */
  n: number;
  /** Sällsynt utseende (spec: Varianter), eller undefined. */
  variant?: string;
}

/** Vattnet runt en plats för artvikterna (lat: räknas bara om en vattenart frågar). */
export function waterAt(env: Environment, p: LatLon): WaterContext {
  const memo = new Map<string, number>();
  return {
    distToWater: (a, streams = false) => {
      const k = `${a}:${streams}`;
      let d = memo.get(k);
      if (d === undefined) { d = env.waterDistM(p, WATER_ZONE.maxM + 1, a, streams); memo.set(k, d); }
      return d;
    },
  };
}

const rng = (seed: number): RngHolder => ({ rngState: seed >>> 0 });

/** Rutans möjliga individer i fönstret. Platser som inte är säkra hoppas över (deterministiskt: samma försök i samma ordning). */
export function candidates(c: Cell, window: number, env: Environment): Candidate[] {
  const seed = cellSeed(c, window);
  const b = cellBounds(c);
  const out: Candidate[] = [];
  for (let n = 0; n < WORLD.candidatesPerCell; n++) {
    const indSeed = hash32(seed, n);
    const r = rng(indSeed);
    let home: LatLon | null = null;
    for (let t = 0; t < WORLD.placeTries && !home; t++) {
      const p = { lat: b.s + (b.n - b.s) * rand(r), lon: b.w + (b.e - b.w) * rand(r) };
      if (safeSpot(env, p, SPAWN.maxFromWalkM)) home = p;
    }
    if (!home) continue;
    // Dygnets fas mitt i fönstret och mitt i rutan: samma för alla telefoner.
    const phase = dayPhase((window + 0.5) * WORLD.windowMs, (b.s + b.n) / 2, (b.w + b.e) / 2);
    const pick = pickSpecies(r, env, home, phase, 0);
    if (!pick) continue;
    const { species, variant } = pick;
    out.push({ id: idOf(indSeed), species, home, seed: indSeed, cell: c, window, n, ...(variant ? { variant } : {}) });
  }
  return out;
}

/**
 * Höglänt terräng (renen): fjällregionen, eller (Per 2026-12-25) en plats som är minst `UPLAND_PROMINENCE_M` högre än omgivningen, som
 * toppen av Bryngfjordsbacken i Karlstad.
 */
export function uplandAt(env: Environment, p: LatLon): boolean {
  return isUpland(p) || (env.prominenceM?.(p) ?? -Infinity) >= UPLAND_PROMINENCE_M;
}

/**
 * Lotta art (och ev. variant) för en plats: habitat, skogsbryn, vattenzon, dygnsfas och reservatsnivå. `only` begränsar till vissa klasser
 * (inflyttning vid nivå 2 och 3). Samma slumpföljd som tidigare för basvärlden, så att den inte ändras.
 */
export function pickSpecies(r: RngHolder, env: Environment, home: LatLon, phase: DayPhase, level: Level, only?: Rarity[] | ((id: SpeciesId) => boolean)): { species: SpeciesId; variant?: string } | null {
  const hab = env.habitat(home);
  const forestNear = hab !== "forest" && env.forestWithin(home, 40);
  const ctx = { habitat: hab, forestNear, water: waterAt(env, home), phase, level, upland: uplandAt(env, home), rarityWeight: LEVELS.rarity[level] };
  const allowed = (id: SpeciesId) => !only || (typeof only === "function" ? only(id) : only.includes(SPECIES[id].rarity));
  const weights = LAND_SPECIES.map((id) => (allowed(id) ? speciesWeight(SPECIES[id], ctx) : 0));
  const total = weights.reduce((a, x) => a + x, 0);
  if (total <= 0) return null;
  let x = rand(r) * total, species = LAND_SPECIES[LAND_SPECIES.length - 1];
  for (let i = 0; i < weights.length; i++) { x -= weights[i]; if (x <= 0) { species = LAND_SPECIES[i]; break; } }
  let variant: string | undefined;
  for (const v of SPECIES[species].variants ?? []) if (rand(r) < v.chance) { variant = v.id; break; }
  return variant ? { species, variant } : { species };
}

/** Säker plats i en ruta (samma försök i samma ordning), eller null. */
function placeIn(r: RngHolder, env: Environment, b: ReturnType<typeof cellBounds>, ok: (p: LatLon) => boolean = () => true): LatLon | null {
  for (let t = 0; t < WORLD.placeTries; t++) {
    const p = { lat: b.s + (b.n - b.s) * rand(r), lon: b.w + (b.e - b.w) * rand(r) };
    if (safeSpot(env, p, SPAWN.maxFromWalkM) && ok(p)) return p;
  }
  return null;
}

/**
 * Reservatsdjur (per profil): i och runt profilens reservat finns fler möjliga individer, lottade med reservatsnivåns klassvikter (spec:
 * Reservatsnivåer – nivån styr sällsynthet, inte antal möten). Seeden innehåller profilens nyckel: syskon ser samma basdjur men var sina
 * reservatsdjur.
 */
export function reserveCandidates(c: Cell, window: number, env: Environment, profileKey: string, levels: LevelIndex): Candidate[] {
  if (levels.empty) return [];
  const b = cellBounds(c);
  const seed = hash32(WORLD.key, "reserve", profileKey, c.row, c.col, window);
  const phase = dayPhase((window + 0.5) * WORLD.windowMs, (b.s + b.n) / 2, (b.w + b.e) / 2);
  const out: Candidate[] = [];
  for (let n = 0; n < WORLD.reserveCandidatesPerCell; n++) {
    const indSeed = hash32(seed, n);
    const r = rng(indSeed);
    const home = placeIn(r, env, b, (p) => levels.levelAt(p) > 0);
    if (!home) continue;
    const pick = pickSpecies(r, env, home, phase, levels.levelAt(home));
    if (!pick) continue;
    out.push({ id: idOf(indSeed, "r"), species: pick.species, home, seed: indSeed, cell: c, window, n: 100 + n, ...(pick.variant ? { variant: pick.variant } : {}) });
  }
  return out;
}

/** Ett inflyttat djur (spec: Direkt återkoppling; nivå 2 – sällsynta arter kan slå sig ner och hittas igen). Per profil, sparas mellan promenader. */
export interface Resident {
  id: string;
  species: SpeciesId;
  variant?: string;
  home: LatLon;
  reserveId: string;
  since: number;
  /** Spelarens eget namn på djuret (Per 2026-12-30). Saknas på djur utan namn och i äldre sparfiler. */
  name?: string;
  /** "secret": det hemliga diamantdjuret (mammuten), när ett reservat nått MAMMOTH.reserveM2. */
  reason: "moved_in" | "level2" | "level3" | "level4" | "level5" | "level6" | "secret";
}

/** Högsta längd på ett djurs namn, och namnet som det sparas: utan extra mellanslag, eller undefined om det är tomt. */
export const PET_NAME_MAX = 20;
export function cleanPetName(name: unknown): string | undefined {
  if (typeof name !== "string") return undefined;
  return [...name.replace(/\s+/g, " ").trim()].slice(0, PET_NAME_MAX).join("").trim() || undefined;
}

/** Den inflyttades kandidat i ett fönster: samma individ, ny tomgångsbana per fönster. */
export function residentCandidate(r: Resident, window: number): Candidate {
  return { id: r.id, species: r.species, home: r.home, seed: hash32(r.id, window), cell: cellOf(r.home), window, n: 200, ...(r.variant ? { variant: r.variant } : {}) };
}

/** En inflyttning: en säker plats i ytan (lat/lon-ringar) och en art för platsens nivå. Deterministisk ur `seed`. */
export function chooseResident(env: Environment, rings: LatLon[][], seed: number, tMs: number, level: Level, only?: Rarity[] | ((id: SpeciesId) => boolean), avoid?: { p: LatLon; m: number }): { home: LatLon; species: SpeciesId; variant?: string } | null {
  const r = rng(seed);
  let s = 90, n = -90, w = 180, e = -180;
  for (const p of rings[0] ?? []) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon); }
  const phase = dayPhase(tMs, (s + n) / 2, (w + e) / 2);
  for (let t = 0; t < 40; t++) {
    const p = { lat: s + (n - s) * rand(r), lon: w + (e - w) * rand(r) };
    if (!inside(p, rings) || !safeSpot(env, p, SPAWN.maxFromWalkM)) continue;
    if (avoid && Math.hypot(toLocal(avoid.p, p).x, toLocal(avoid.p, p).y) < avoid.m) continue;
    const pick = pickSpecies(r, env, p, phase, level, only);
    if (pick) return { home: p, ...pick };
  }
  return null;
}

/** Arter som kan annonseras som observation: de sällsynta, och havsörnen (spec: nivå 3 eller sällsynt observation). */
export const OBSERVABLE: SpeciesId[] = ["capercaillie", "otter", "lynx", "white_tailed_eagle"];
export const OBSERVATION = { everyM: 1500, chance: 0.35, minM: 300, maxM: 900, durationMs: 45 * 60_000 } as const;

/**
 * En observation i närheten (spec: Miljö → Nudge och Arter): efter varje 1,5 km promenad finns en chans att en sällsynt art (eller havsörn vid
 * stora vatten) annonseras 300–900 m bort, i rätt miljö. Deterministisk ur profil, fönster och sträcka. `allowed` begränsar platsen
 * (hemområdet, fas 2.7).
 */
export function planObservation(env: Environment, player: LatLon, profileKey: string, tMs: number, kmIndex: number, allowed: (p: LatLon) => boolean = () => true): Candidate | null {
  const window = windowOf(tMs);
  const seed = hash32(WORLD.key, "obs", profileKey, window, kmIndex);
  const r = rng(seed);
  if (rand(r) >= OBSERVATION.chance) return null;
  const phase = dayPhase(tMs, player.lat, player.lon);
  for (let t = 0; t < 24; t++) {
    const d = OBSERVATION.minM + (OBSERVATION.maxM - OBSERVATION.minM) * rand(r), a = rand(r) * 2 * Math.PI;
    const p = fromLocal(player, { x: Math.sin(a) * d, y: Math.cos(a) * d });
    if (!allowed(p) || !safeSpot(env, p, SPAWN.maxFromWalkM)) continue;
    const pick = pickSpecies(r, env, p, phase, 3, (id) => OBSERVABLE.includes(id));
    if (!pick) continue;
    return { id: idOf(hash32(seed, t), "o"), species: pick.species, home: p, seed: hash32(seed, "ind", t), cell: cellOf(p), window, n: 300, ...(pick.variant ? { variant: pick.variant } : {}) };
  }
  return null;
}

// ---------- Tomgång: rörelse som funktion av tiden (lat simulering vid observation) ----------

export type IdleState = "rest" | "graze" | "wander";
export interface IdlePose { pos: LatLon; state: IdleState; headingDeg: number }

/**
 * Var en ostörd individ är vid tiden `tMs`. Räknas fram från fönstrets början med individens egen seed: en följd av moment (vila, beta,
 * vandra) där vandringar bara går till säkra platser nära hemmet. Samma tid ger samma plats på alla telefoner; inget räknas i bakgrunden.
 */
/** Ett moment på tomgång: från `t0` till `t1` (ms) går djuret från `from` till `to` (står still om de är samma). */
interface Leg { t0: number; t1: number; from: LatLon; to: LatLon; state: IdleState; heading: number }
/** Tomgångsbanor per miljö och individ, byggda stegvis och sparade (en bana är samma varje gång den räknas fram). */
const legCache = new WeakMap<Environment, Map<string, { r: RngHolder; legs: Leg[]; pos: LatLon; heading: number; t: number }>>();
const LEG_CACHE_MAX = 600;

/**
 * Var en ostörd individ är vid tiden `tMs` (deterministiskt ur individens seed: samma på alla telefoner). Djuret rör sig nästan hela tiden
 * med en fart som passar arten (`GAIT`), lottad per sträcka och oftast lugn, och står still korta stunder. Håller sig inom 80 m från hemmet,
 * på säker mark och (vattenarter) i vattenzonen.
 */
export function idlePose(c: Candidate, tMs: number, env: Environment): IdlePose {
  const sp = SPECIES[c.species];
  const t0 = c.window * WORLD.windowMs;
  // Havsörnen sitter still (högt, på en trädtopp eller ett stenblock).
  if (sp.walkMps <= 0) return { pos: c.home, state: "rest", headingDeg: rand(rng(hash32(c.seed, "idle"))) * 360 };
  let byEnv = legCache.get(env);
  if (!byEnv) { byEnv = new Map(); legCache.set(env, byEnv); }
  const key = `${c.id}:${c.window}`;
  let tr = byEnv.get(key);
  if (!tr) {
    const r = rng(hash32(c.seed, "idle"));
    tr = { r, legs: [], pos: c.home, heading: rand(r) * 360, t: t0 };
    byEnv.set(key, tr);
    if (byEnv.size > LEG_CACHE_MAX) byEnv.delete(byEnv.keys().next().value!);
  }
  const g = GAIT[c.species];
  // Mammuten (2026-12-24) går bara på naturmark nära hemmet, aldrig in bland hus, i vatten, på järnväg eller större väg.
  const secret = sp.rarity === "legendary", homePark = secret && env.habitat(c.home) === "park";
  const zoneOk = (p: LatLon) => (!sp.needs?.waterZone || inWaterZone(sp, waterAt(env, p))) && (!secret || secretGroundOk(env, p, homePark));
  const roamMax = secret ? MAMMOTH.roamM : 80;
  // Hela sträckan (var 5:e meter), inte bara målet, ska vara naturmark för mammuten.
  const segmentOk = (a: LatLon, b: LatLon) => {
    const d = toLocal(a, b), n = Math.max(1, Math.ceil(Math.hypot(d.x, d.y) / 5));
    for (let i = 1; i < n; i++) if (!secretGroundOk(env, fromLocal(a, { x: (d.x * i) / n, y: (d.y * i) / n }), homePark)) return false;
    return true;
  };
  const [p0, p1] = BEHAVIOR.idlePauseS, [w0, w1] = BEHAVIOR.wanderM;
  // Bygg ut banan tills den når tMs (högst ett fönster).
  for (let guard = 0; tr.t <= tMs && guard < 4000; guard++) {
    const r = tr.r;
    if (rand(r) < g.pause) {
      const dur = (p0 + (p1 - p0) * rand(r)) * 1000;
      tr.legs.push({ t0: tr.t, t1: tr.t + dur, from: tr.pos, to: tr.pos, state: rand(r) < 0.7 ? "graze" : "rest", heading: tr.heading });
      tr.t += dur;
      continue;
    }
    // Fart: oftast lugn (fördelningen lutar mot den lägre farten), ibland snabb.
    const v = g.mps[0] + (g.mps[1] - g.mps[0]) * rand(r) ** 2;
    const dist = w0 + (w1 - w0) * rand(r);
    // Riktningen ändras mjukt (±60° från förra), och vänder hemåt när djuret är långt från hemmet.
    const off = toLocal(c.home, tr.pos);
    const homeward = (Math.atan2(-off.x, -off.y) * 180) / Math.PI;
    const dir = Math.hypot(off.x, off.y) > (secret ? MAMMOTH.roamM * 0.6 : 50) ? homeward + (rand(r) - 0.5) * 60 : tr.heading + (rand(r) - 0.5) * 120;
    const a = (dir * Math.PI) / 180;
    const nx = off.x + Math.sin(a) * dist, ny = off.y + Math.cos(a) * dist;
    const tgt = fromLocal(c.home, { x: nx, y: ny });
    const ok = Math.hypot(nx, ny) <= roamMax && safeSegment(env, tr.pos, tgt, secret ? MAMMOTH.pathM + MAMMOTH.roamM : SPAWN.maxFromWalkM) && zoneOk(tgt) && (!secret || segmentOk(tr.pos, tgt));
    if (!ok) {
      // Vägen är spärrad: stå kvar en kort stund och vänd.
      const dur = p0 * 1000;
      tr.heading = (tr.heading + 120 + rand(r) * 120) % 360;
      tr.legs.push({ t0: tr.t, t1: tr.t + dur, from: tr.pos, to: tr.pos, state: "graze", heading: tr.heading });
      tr.t += dur;
      continue;
    }
    const dur = (dist / v) * 1000;
    const heading = ((dir % 360) + 360) % 360;
    tr.legs.push({ t0: tr.t, t1: tr.t + dur, from: tr.pos, to: tgt, state: "wander", heading });
    tr.pos = tgt; tr.heading = heading; tr.t += dur;
  }
  // Sök momentet som innehåller tMs (binärsökning).
  const legs = tr.legs;
  let lo = 0, hi = legs.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (legs[m].t1 <= tMs) lo = m + 1; else hi = m; }
  const L = legs[lo];
  if (!L) return { pos: c.home, state: "rest", headingDeg: tr.heading };
  if (L.from === L.to || tMs <= L.t0) return { pos: L.from, state: L.state, headingDeg: L.heading };
  const k = Math.min(1, (tMs - L.t0) / (L.t1 - L.t0));
  return { pos: { lat: L.from.lat + (L.to.lat - L.from.lat) * k, lon: L.from.lon + (L.to.lon - L.from.lon) * k }, state: L.state, headingDeg: L.heading };
}

/** Naturmark för mammuten: skog, fält, äng, våtmark och annan öppen mark. Aldrig bebyggelse; parken bara som sista utväg. */
export const NATURE: ReadonlySet<Habitat> = new Set<Habitat>(["forest", "field", "grass", "wetland", "open"]);

/** Får mammuten stå eller gå här? Naturmark (eller park om hemmet är i en park), inte vid hus, inte i vatten, på järnväg eller större väg. */
export function secretGroundOk(env: Environment, p: LatLon, homeIsPark = false): boolean {
  const h = env.habitat(p);
  if (!(NATURE.has(h) || (homeIsPark && h === "park")) || env.inUrban(p)) return false;
  return !env.blocked(p) && !env.hazard(p) && env.buildingDistM(p, MAMMOTH.houseM) === Infinity;
}

/**
 * Mammutens hem (MAMMOTH, 2026-12-24): i reservatet, på naturmark, säkert (inte i vatten, vid järnväg eller större väg) och högst
 * `pathM` från en gångbar väg eller stig. Bäst är minst `buildingM` från närmaste byggnad (helst 100–250 m från spelaren); annars den
 * naturplats som ligger längst från byggnader; en park är sista utvägen. Bara platser som `covered` (inläst karta) prövas.
 * `tier`: 1 = bra plats, 2 = natur nära hus, 3 = park. Null om ingen plats finns. Deterministisk ur `seed`.
 */
export function chooseSecretHome(env: Environment, rings: LatLon[][], player: LatLon, seed: number, covered: (p: LatLon) => boolean = () => true): { home: LatLon; tier: 1 | 2 | 3 } | null {
  const r = rng(seed);
  let s = 90, n = -90, w = 180, e = -180;
  for (const p of rings[0] ?? []) { s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon); }
  const pts: LatLon[] = [];
  for (let t = 0; t < 300; t++) {
    const d = 40 + 460 * rand(r), a = rand(r) * 2 * Math.PI;
    pts.push(fromLocal(player, { x: Math.sin(a) * d, y: Math.cos(a) * d }));
  }
  for (let t = 0; t < 300; t++) pts.push({ lat: s + (n - s) * rand(r), lon: w + (e - w) * rand(r) });
  let best: { home: LatLon; tier: 1 | 2 | 3; score: number } | null = null;
  for (const p of pts) {
    if (!inside(p, rings) || !covered(p) || env.blocked(p) || env.hazard(p) || env.walkableDistM(p, MAMMOTH.pathM) > MAMMOTH.pathM) continue;
    const h = env.habitat(p);
    if ((!NATURE.has(h) && h !== "park") || env.inUrban(p)) continue;
    const bd = env.buildingDistM(p, MAMMOTH.buildingM);
    const tier: 1 | 2 | 3 = h === "park" ? 3 : bd === Infinity ? 1 : 2;
    const dp = Math.hypot(toLocal(player, p).x, toLocal(player, p).y);
    // Lägre är bättre: först nivån, sedan (nivå 1) närheten till bandet 100–250 m, annars (nivå 2–3) avståndet till husen.
    const band = dp < MAMMOTH.homeMinM ? MAMMOTH.homeMinM - dp : dp > MAMMOTH.homeMaxM ? dp - MAMMOTH.homeMaxM : 0;
    const score = tier * 1e6 + (tier === 1 ? band : -Math.min(bd, MAMMOTH.buildingM));
    if (!best || score < best.score) best = { home: p, tier, score };
  }
  return best ? { home: best.home, tier: best.tier } : null;
}
