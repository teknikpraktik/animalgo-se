import { fromLocal, haversineM, toLocal, type LatLon } from "@/geo/geometry";
import { multiArea, polyArea, ringArea, type MultiPoly, type Poly, type PolygonOps, type Pt } from "./ops";

/**
 * Reservatsgeometri, "buffra och fyll" (spec: Reservat → Geometri och Validering). Ren funktion, körbar i Node.
 *
 * 1. Spåret delas i sammanhängande delar: dåliga fixar bort, enstaka GPS-hopp bort, glapp under 50 m (och tidsmässigt rimliga) och avbrott upp till 300 m i gångfart överbryggas,
 *    längre glapp och för hög fart bryter spåret.
 * 2. Varje del förenklas (Douglas–Peucker) och buffras med halva slutningstoleransen till en korridor. Slutar (eller börjar) en del inom
 *    `snapM` från en tidigare del av spåret (minst `snapMinTrackM` bort längs spåret), binds de ihop med en rak linje: en slinga som går
 *    tillbaka nästan till starten sluts även om GPS:en lagt start och slut en bit isär (fälttest 1).
 * 3. Korridoren slås ihop med spelarens befintliga reservat. Varje inre hål som korridoren gränsar till och som är minst 0,1 ha är innesluten yta.
 * 4. Hålet plus den del av korridoren som ligger runt det (hålet buffrat tillbaka med samma avstånd ≈ ytan innanför den gångna linjen) blir ny
 *    reservatsyta, inom taket per promenad.
 *    Små fickor mellan den gångna linjen och ett befintligt reservat räknas efter själva linjen, från `minPocketM2` (Per 2026-12-30).
 * 5. Allt slås ihop med befintliga reservat. Reservat som växer ihop blir ett (det största behåller sitt id). Arealen räknas på den sammanslagna
 *    ytan, så inget räknas två gånger. Hål i reservaten upp till `fillHoleM2` fylls, också gamla.
 */
export interface TrackPoint extends LatLon {
  tMs: number;
  accuracyM: number;
}

export interface Reserve {
  id: string;
  /** Yttre ring och hål, [lon, lat] som GeoJSON (ringarna är inte slutna). */
  rings: [number, number][][];
  areaM2: number;
  createdAt: number;
  updatedAt: number;
}

export interface ReserveOptions {
  /** Halva slutningstoleransen (m): buffertens radie. Glipor upp till två gånger detta sluts. */
  halfToleranceM: number;
  simplifyM: number;
  /** Utjämning längs spåret (m åt varje håll) före förenklingen: punktvis GPS-brus gör annars korridoren taggig och hålet för litet. */
  smoothM: number;
  minNewAreaM2: number;
  /**
   * Minsta hål som prövas (m²): bara skräp från avrundningen sorteras bort. Korridoren äter 18 m av en ficka mellan spåret och ett
   * befintligt reservat, så hålet kan vara litet fast ytan är över `minNewAreaM2` (Per 2026-12-29: en triangel på 0,14 ha gav inget).
   */
  minHoleM2: number;
  /**
   * Små öglor (Per, fälttest: smalare än korridoren, ca 36 m, fylls de helt av den och gav inget reservat): ytan direkt innanför
   * spårets egna öglor räknas också, om den är minst `minNewAreaM2` och i snitt minst så här bred (2 · yta / omkrets). En smal
   * flik av GPS-brus när man går fram och tillbaka samma väg räknas inte.
   */
  minLoopWidthM: number;
  /**
   * Fickor mot ett befintligt reservat (Per, fälttest 2026-12-30: fickor på 200–500 m² blev kvar): ytan mellan den gångna linjen och
   * reservatets gräns, minst så här stor och i snitt minst så här bred. Fristående ytor kräver fortfarande `minNewAreaM2`.
   */
  minPocketM2: number;
  minPocketWidthM: number;
  /** Hål i ett eget reservat som är högst så här stora fylls av sig själva (Per 2026-12-30). Större hål måste man gå runt. */
  fillHoleM2: number;
  /** Utjämning och förenkling (m) av spåret för de små öglorna: mindre än för korridoren, så att öglan inte krymper bort. */
  loopSmoothM: number;
  loopSimplifyM: number;
  /** Spårets ändpunkter binds ihop med en tidigare punkt inom så här många meter (förlåtande slutning; under spec-gränsen 80 m). */
  snapM: number;
  /** ... om punkten ligger minst så här långt bort längs spåret (så att en vanlig kurva inte räknas som slinga). */
  snapMinTrackM: number;
  /** Glapp mellan två spårpunkter som överbryggas (m, s). */
  bridgeGapM: number;
  bridgeGapS: number;
  /**
   * Längre glapp (avbrott: samtal, appen i bakgrunden, en titt i menyn) fylls också i med en rak linje, om de är högst `longGapM` långa,
   * högst `longGapS` sekunder och snittfarten över glappet är högst `longGapMps` (gång eller lugn löpning; inte bil).
   */
  longGapM: number;
  longGapS: number;
  longGapMps: number;
  /** Maxfart (m/s) och hur länge den får överskridas (s) innan spåret bryts. */
  maxSpeedMps: number;
  speedToleranceS: number;
  /** Över denna fart är en enstaka punkt ett GPS-hopp. */
  jumpSpeedMps: number;
  maxAccuracyM: number;
  /** Tak för ny yta per promenad (m²) och hur mycket som redan lagts till under promenaden. */
  maxNewAreaPerWalkM2: number;
  addedThisWalkM2: number;
}

export const DEFAULT_RESERVE_OPTIONS: ReserveOptions = {
  halfToleranceM: 18,
  simplifyM: 5,
  smoothM: 10,
  minNewAreaM2: 1000,
  minHoleM2: 20,
  minLoopWidthM: 10,
  minPocketM2: 100,
  minPocketWidthM: 3,
  fillHoleM2: 10_000,
  loopSmoothM: 4,
  loopSimplifyM: 2,
  snapM: 50,
  snapMinTrackM: 120,
  bridgeGapM: 50,
  bridgeGapS: 120,
  longGapM: 800,
  longGapS: 3600,
  longGapMps: 9 / 3.6,
  maxSpeedMps: 12 / 3.6,
  speedToleranceS: 20,
  jumpSpeedMps: 25 / 3.6,
  maxAccuracyM: 30,
  maxNewAreaPerWalkM2: 500_000,
  addedThisWalkM2: 0,
};

export type BreakReason = "gap" | "speed" | "jump" | "accuracy";

export interface ReserveResult {
  /** Alla spelarens reservat efter operationen. */
  reserves: Reserve[];
  /** Ny yta (m²) som lagts till, efter sammanslagning (inget dubbelräknat). */
  addedM2: number;
  created: string[];
  grown: string[];
  /** Reservat som vuxit ihop: `from` finns inte längre, de ingår i `into`. */
  merged: { into: string; from: string[] }[];
  /** Inneslutna ytor som inte lades till eftersom taket per promenad nåddes. */
  capped: number[];
  /** Var spåret bröts och varför (för fältloggen). */
  breaks: { atMs: number; reason: BreakReason }[];
  /** Nya ytor (lat/lon) för animationen när en slinga sluts. Bara de som är minst `minNewAreaM2`: fickor och fyllda hål läggs till i tysthet. */
  newPieces: [number, number][][][];
}

// ---------- 1. Spårets delar ----------

/** Glapp som binds ihop med en rak linje: korta glapp som förut, och avbrott upp till `longGapM` i gångfart (generöst; inte bil). */
export function bridgeable(dM: number, dtS: number, o: Pick<ReserveOptions, "bridgeGapM" | "bridgeGapS" | "longGapM" | "longGapS" | "longGapMps">): boolean {
  if (dM < o.bridgeGapM && dtS <= o.bridgeGapS) return true;
  return dM <= o.longGapM && dtS <= o.longGapS && dM / Math.max(1, dtS) <= o.longGapMps;
}

/** Gräns (m) över vilken ett överbryggat glapp visas streckat på kartan (ifyllt, inte gånget). */
export const DRAWN_GAP_M = 30;

/**
 * Spåret för kartan: heldragna delar som gåtts, streckade raka linjer där ett glapp fyllts i, och inget alls över glapp som inte
 * godtas (t.ex. en bilresa). Samma regel som reservatsberäkningen.
 */
export function trackForMap(pts: TrackPoint[], o: ReserveOptions = DEFAULT_RESERVE_OPTIONS): { solid: LatLon[][]; bridged: [LatLon, LatLon][] } {
  const solid: LatLon[][] = [];
  const bridged: [LatLon, LatLon][] = [];
  let cur: LatLon[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[i - 1];
    if (!q) { cur.push(p); continue; }
    const d = haversineM(q, p), dt = (p.tMs - q.tMs) / 1000;
    if (d < DRAWN_GAP_M || (d < o.bridgeGapM && dt <= o.bridgeGapS)) { cur.push(p); continue; }
    if (cur.length > 1) solid.push(cur);
    if (bridgeable(d, dt, o)) bridged.push([q, p]);
    cur = [p];
  }
  if (cur.length) solid.push(cur);
  return { solid, bridged };
}

export function splitTrack(pts: TrackPoint[], o: ReserveOptions, origin: LatLon): { runs: (Pt & { t: number })[][]; breaks: ReserveResult["breaks"] } {
  const breaks: ReserveResult["breaks"] = [];
  const good = pts.filter((p) => {
    const ok = Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.accuracyM < o.maxAccuracyM;
    return ok;
  }).map((p) => ({ ...toLocal(origin, p), t: p.tMs }));
  // Enstaka hopp: en punkt som ligger orimligt långt från både föregående och nästa, när de två grannarna ligger rimligt nära varandra.
  const speed = (a: { x: number; y: number; t: number }, b: { x: number; y: number; t: number }) => Math.hypot(b.x - a.x, b.y - a.y) / Math.max(0.5, (b.t - a.t) / 1000);
  const clean: typeof good = [];
  for (let i = 0; i < good.length; i++) {
    const prev = clean[clean.length - 1], cur = good[i], next = good[i + 1];
    if (prev && next && speed(prev, cur) > o.jumpSpeedMps && speed(cur, next) > o.jumpSpeedMps && speed(prev, next) <= o.jumpSpeedMps) {
      breaks.push({ atMs: cur.t, reason: "jump" });
      continue;
    }
    clean.push(cur);
  }
  const runs: (Pt & { t: number })[][] = [];
  let run: typeof clean = [];
  let fastSince: number | null = null;
  let fastStartIdx = 0;
  const close = () => { if (run.length >= 2) runs.push(run); run = []; };
  for (const p of clean) {
    const prev = run[run.length - 1];
    if (!prev) { run.push(p); continue; }
    const d = Math.hypot(p.x - prev.x, p.y - prev.y), dt = (p.t - prev.t) / 1000;
    const v = d / Math.max(0.5, dt);
    if (!bridgeable(d, dt, o)) { breaks.push({ atMs: p.t, reason: "gap" }); close(); fastSince = null; run.push(p); continue; }
    if (v > o.jumpSpeedMps) { breaks.push({ atMs: p.t, reason: "speed" }); close(); fastSince = null; run.push(p); continue; }
    if (v > o.maxSpeedMps) {
      if (fastSince === null) { fastSince = prev.t; fastStartIdx = run.length - 1; }
      if ((p.t - fastSince) / 1000 > o.speedToleranceS) {
        // För fort för länge (cykel, bil): delen före den snabba sträckan behålls, den snabba kastas.
        breaks.push({ atMs: p.t, reason: "speed" });
        run = run.slice(0, fastStartIdx + 1);
        close();
        fastSince = null;
        run.push(p);
        continue;
      }
    } else fastSince = null;
    run.push(p);
  }
  close();
  return { runs, breaks };
}

/** Glidande medelvärde längs spåret: varje punkt ersätts med medelvärdet av punkterna inom `halfM` meter (längs spåret) åt varje håll. */
export function smooth(pts: Pt[], halfM: number): Pt[] {
  if (halfM <= 0 || pts.length < 3) return pts.slice();
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const out: Pt[] = [];
  let a = 0, b = 0, sx = 0, sy = 0;
  for (let i = 0; i < pts.length; i++) {
    while (b < pts.length && cum[b] - cum[i] <= halfM) { sx += pts[b].x; sy += pts[b].y; b++; }
    while (cum[i] - cum[a] > halfM) { sx -= pts[a].x; sy -= pts[a].y; a++; }
    // Ändpunkterna behålls: de avgör om slingan sluts.
    out.push(i === 0 || i === pts.length - 1 ? pts[i] : { x: sx / (b - a), y: sy / (b - a) });
  }
  return out;
}

/** Douglas–Peucker. */
export function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b];
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy);
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const P = pts[i];
      const d = len === 0 ? Math.hypot(P.x - A.x, P.y - A.y) : Math.abs(dy * P.x - dx * P.y + B.x * A.y - B.y * A.x) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------- 2–5. Buffra och fyll ----------

/** Linjens halva bredd (m) när fickorna mot ett reservat räknas: går man så här nära gränsen utan att korsa den sluts fickan ändå. */
const POCKET_LINE_M = 2;

/**
 * Förlåtande slutning: för varje dels start- och slutpunkt, närmaste punkt i spåret inom `snapM` som ligger minst `minTrackM` bort längs
 * spåret (i en annan del räknas allt). Ger raka länkar som buffras som spåret. Gå ut och tillbaka samma väg ger en länk utan yta.
 */
export function closingLinks(runs: Pt[][], snapM: number, minTrackM: number): Pt[][] {
  if (snapM <= 0) return [];
  const cum = runs.map((run) => { const c = [0]; for (let i = 1; i < run.length; i++) c.push(c[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y)); return c; });
  const links: Pt[][] = [];
  runs.forEach((run, ri) => {
    for (const ei of run.length > 1 ? [0, run.length - 1] : [0]) {
      const e = run[ei];
      let best: { p: Pt; d: number } | null = null;
      runs.forEach((other, oi) => other.forEach((p, pi) => {
        if (oi === ri && Math.abs(cum[ri][pi] - cum[ri][ei]) < minTrackM) return;
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (d <= snapM && (!best || d < best.d)) best = { p, d };
      }));
      const b = best as { p: Pt; d: number } | null;
      if (b && b.d > 1) links.push([{ x: e.x, y: e.y }, { x: b.p.x, y: b.p.y }]);
    }
  });
  return links;
}

/** Skärningspunkten mellan sträckorna a–b och c–d (utan ändpunkterna), eller null. */
function segHit(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9 ? { x: a.x + r.x * t, y: a.y + r.y * t } : null;
}

/**
 * Spårets egna öglor: där linjen korsar sig själv bildas en sluten ring (den minsta, senaste först), och slutar spåret inom `snapM` från
 * en tidigare punkt minst `minTrackM` bort längs spåret sluts den sista biten med en rak linje (förlåtande slutning, som för korridoren).
 */
export function trackLoops(pts: Pt[], snapM: number, minTrackM: number): Pt[][] {
  const rings: Pt[][] = [];
  if (pts.length < 3) return rings;
  let path: Pt[] = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const b = pts[k], a = path[path.length - 1];
    for (let i = path.length - 3; i >= 0; i--) {
      const q = segHit(path[i], path[i + 1], a, b);
      if (!q) continue;
      rings.push([q, ...path.slice(i + 1)]);
      path = [...path.slice(0, i + 1), q];
      break;
    }
    path.push(b);
  }
  // Förlåtande slutning av den sista biten.
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const e = path[path.length - 1], end = cum[cum.length - 1];
  let best = -1, bestD = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    if (end - cum[i] < minTrackM) break;
    const d = Math.hypot(path[i].x - e.x, path[i].y - e.y);
    if (d <= snapM && d < bestD) { bestD = d; best = i; }
  }
  if (best >= 0) rings.push(path.slice(best));
  return rings;
}

const perimeter = (r: Pt[]): number => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + Math.hypot(q.x - p.x, q.y - p.y); }, 0);

const ll = (origin: LatLon, r: Pt[]): [number, number][] => r.map((p) => { const q = fromLocal(origin, p); return [q.lon, q.lat]; });
const local = (origin: LatLon, r: [number, number][]): Pt[] => r.map(([lon, lat]) => toLocal(origin, { lat, lon }));
const reservePoly = (origin: LatLon, r: Reserve): Poly => ({ outer: local(origin, r.rings[0]), holes: r.rings.slice(1).map((h) => local(origin, h)) });

export interface ReserveInput {
  track: TrackPoint[];
  existing: Reserve[];
  nowMs: number;
  newId: () => string;
  options?: Partial<ReserveOptions>;
}

export function computeReserves(ops: PolygonOps, input: ReserveInput): ReserveResult {
  const o = { ...DEFAULT_RESERVE_OPTIONS, ...input.options };
  const empty = (breaks: ReserveResult["breaks"] = []): ReserveResult => ({ reserves: input.existing, addedM2: 0, created: [], grown: [], merged: [], capped: [], breaks, newPieces: [] });
  if (input.track.length < 3) return empty();
  const origin: LatLon = { lat: input.track[0].lat, lon: input.track[0].lon };
  const { runs, breaks } = splitTrack(input.track, o, origin);
  if (!runs.length) return empty(breaks);
  const lines = runs.map((r) => simplify(smooth(r, o.smoothM), o.simplifyM));
  const r = o.halfToleranceM;
  const corridor = ops.bufferLines([...lines, ...closingLinks(runs, o.snapM, o.snapMinTrackM)], r);
  const existing: MultiPoly = input.existing.map((x) => reservePoly(origin, x));
  const existingAll = existing.length ? ops.union(existing, []) : [];
  const existingArea = multiArea(existingAll);
  const all = ops.union(corridor, existingAll);

  // Hål som den nya korridoren gränsar till (inte gamla hål i reservat som spelaren inte rört).
  const corridorTouch = ops.bufferPolys(corridor, 1);
  const candidates: Poly[] = [];
  for (const p of all) for (const h of p.holes) {
    if (ringArea(h) < o.minHoleM2) continue; // hålet växer med bufferten; slutlig yta prövas nedan
    const hole: Poly = { outer: h, holes: [] };
    if (multiArea(ops.intersect([hole], corridorTouch)) > 0.01) candidates.push(hole);
  }
  // Hålet buffrat tillbaka = ytan innanför den gångna linjen, begränsad till hål + korridor + befintliga reservat.
  const pieces = candidates
    .map((h) => ops.intersect(ops.bufferPolys([h], r, "miter"), ops.union([h], all)))
    .map((m) => ({ m, area: multiArea(m) }))
    .filter((x) => x.area >= o.minNewAreaM2)
    .sort((a, b) => a.area - b.area);

  // Små öglor som korridoren fyllde helt (Per): ytan innanför spårets egna öglor, om den är stor och bred nog och inte redan ingår ovan.
  const holeCover = pieces.length ? ops.union(pieces.flatMap((p) => p.m), []) : [];
  for (const run of runs) for (const ring of trackLoops(simplify(smooth(run, o.loopSmoothM), o.loopSimplifyM), o.snapM, o.snapMinTrackM)) {
    if (ring.length < 3 || Math.abs(ringArea(ring)) < o.minNewAreaM2 * 0.8) continue;
    const m = ops.union([{ outer: ring, holes: [] }], []);
    const area = multiArea(m);
    if (area < o.minNewAreaM2 || (2 * area) / perimeter(ring) < o.minLoopWidthM) continue;
    if (holeCover.length && multiArea(ops.intersect(m, holeCover)) > area * 0.5) continue;
    if (existingAll.length && multiArea(ops.intersect(m, existingAll)) > area * 0.9) continue;
    pieces.push({ m, area });
  }

  // Fickor mellan den gångna linjen och ett befintligt reservat: korridoren (36 m) täcker dem helt, så här används linjen som den gåtts.
  if (existingAll.length) {
    const cover = pieces.length ? ops.union(pieces.flatMap((p) => p.m), []) : [];
    const thin = ops.bufferLines(runs.map((run) => simplify(smooth(run, o.loopSmoothM), o.loopSimplifyM)), POCKET_LINE_M);
    // Hål som fanns redan rörs inte av linjen och hoppas över. Operationer mot hela spåret görs bara en gång (annars sekunder på en lång promenad).
    const oldHoles = existingAll.flatMap((p) => p.holes.map(ringArea));
    for (const p of ops.union(thin, existingAll)) for (const h of p.holes) {
      const a = ringArea(h);
      if (a < o.minHoleM2 || oldHoles.some((x) => Math.abs(x - a) < 0.05)) continue; // linjen äter av fickan; slutlig yta prövas nedan
      const m = ops.bufferPolys([{ outer: h, holes: [] }], POCKET_LINE_M); // tillbaka till linjens mitt
      if (multiArea(m) < o.minPocketM2) continue;
      const inReserve = multiArea(ops.intersect(m, existingAll));
      if (inReserve < 0.01) continue; // en fristående ögla räknas inte här
      const area = multiArea(m) - inReserve; // bara ny yta
      if (area < o.minPocketM2 || (2 * area) / perimeter(h) < o.minPocketWidthM) continue;
      if (cover.length && multiArea(ops.intersect(m, cover)) > area * 0.5) continue;
      pieces.push({ m, area });
    }
  }
  pieces.sort((a, b) => a.area - b.area);

  // Tak per promenad: minsta ytorna först, så att en stor felaktig yta (GPS-fel) inte tränger undan riktiga.
  const accepted: MultiPoly = [];
  const shown: MultiPoly = [];
  const capped: number[] = [];
  let budget = o.maxNewAreaPerWalkM2 - o.addedThisWalkM2;
  for (const p of pieces) {
    if (p.area <= budget) { accepted.push(...p.m); if (p.area >= o.minNewAreaM2) shown.push(...p.m); budget -= p.area; } else capped.push(p.area);
  }
  // Små hål i reservaten fylls. Skräp från avrundningen (under 2 m²) räcker inte för att räkna om reservaten.
  const grownAll = accepted.length ? ops.union(existingAll, accepted) : existingAll;
  const small = (h: Pt[]) => ringArea(h) <= o.fillHoleM2;
  const heal = grownAll.some((p) => p.holes.some((h) => small(h) && ringArea(h) >= 2));
  if (!accepted.length && !heal) return { ...empty(breaks), capped };
  const merged = heal ? ops.union(grownAll.map((p) => ({ outer: p.outer, holes: p.holes.filter((h) => !small(h)) })), []) : grownAll;
  const addedM2 = Math.max(0, multiArea(merged) - existingArea);

  // Id: ett nytt reservat som överlappar ett eller flera gamla behåller det största gamlas id; de andra går upp i det.
  const out: Reserve[] = [];
  const created: string[] = [], grown: string[] = [], mergedInfo: ReserveResult["merged"] = [];
  const oldByIdx = input.existing.map((x, i) => ({ x, poly: existing[i], area: polyArea(existing[i]) }));
  for (const p of merged) {
    const area = polyArea(p);
    const overl = oldByIdx.filter((o2) => multiArea(ops.intersect([p], [o2.poly])) > 1).sort((a, b) => b.area - a.area);
    const rings = [ll(origin, p.outer), ...p.holes.map((h) => ll(origin, h))];
    if (!overl.length) {
      const id = input.newId();
      created.push(id);
      out.push({ id, rings, areaM2: area, createdAt: input.nowMs, updatedAt: input.nowMs });
      continue;
    }
    const keep = overl[0].x;
    const grew = area > overl.reduce((s, x) => s + x.area, 0) + 1;
    if (overl.length > 1) mergedInfo.push({ into: keep.id, from: overl.slice(1).map((x) => x.x.id) });
    if (grew || overl.length > 1) grown.push(keep.id);
    out.push({ ...keep, rings: grew || overl.length > 1 ? rings : keep.rings, areaM2: grew || overl.length > 1 ? area : keep.areaM2, updatedAt: grew || overl.length > 1 ? input.nowMs : keep.updatedAt });
  }
  return {
    reserves: out,
    addedM2,
    created,
    grown,
    merged: mergedInfo,
    capped,
    breaks,
    newPieces: shown.map((p) => [ll(origin, p.outer), ...p.holes.map((h) => ll(origin, h))]),
  };
}

/** Total areal (m²) över alla reservat. Reservaten överlappar aldrig (de slås ihop), så summan räknar inget två gånger. */
export const totalAreaM2 = (rs: Reserve[]): number => rs.reduce((s, r) => s + r.areaM2, 0);
