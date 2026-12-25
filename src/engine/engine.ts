// Struktur och koncept från teknikpraktik/solosurvival@033a121 src/engine/core/engine.ts (fast tidssteg, seedad slump, händelser,
// serialiserbart tillstånd) och spawning/spawn.ts + ai/culling.ts (säker spawnplats, minsta avstånd, gallring av klumpar). Nytt innehåll.
import { fromLocal, haversineM, toLocal, type LatLon } from "@/geo/geometry";
import { safeSpot, type Environment, type Habitat } from "@/geo/environment";
import { rand } from "./core/rng";
import { BEHAVIOR, EASE, MAMMOTH, SPAWN } from "./config";
import { hash32 } from "./hash";
import { GAIT, SPECIES, TEMPO_FACTOR, WATER_ZONE, inWaterZone, isSecret, photoRange, type SpeciesId, type Tempo } from "./species";
import { candidates, cellsAround, idlePose, reserveCandidates, residentCandidate, waterAt, windowOf, type Candidate, type Cell, type Resident } from "./world";
import { LevelIndex } from "./levels";

/** Profilens del av världen: reservatsnivåer och inflyttade djur (spec: per profil). */
export interface ProfileWorld { key: string; levels: LevelIndex; residents: Resident[] }
export type AppearVia = "base" | "reserve" | "resident" | "observation" | "moved_in";

/** Hur länge (ms) en fågel syns lyfta innan den är borta. */
const FLY_MS = 1500;

/** leave = går sin väg efter ett foto (och tonar bort). */
export type AnimalState = "rest" | "graze" | "wander" | "alert" | "flee" | "leave" | "gone";
/** fled = sprang iväg, dove = dök undan i vattnet, flew = lyfte, left = gick sin väg, far = för långt bort. */
export type GoneReason = "fled" | "dove" | "flew" | "left" | "far";

export interface Animal {
  id: string;
  species: SpeciesId;
  seed: number;
  cell: Cell;
  window: number;
  n: number;
  variant?: string;
  home: LatLon;
  pos: LatLon;
  headingDeg: number;
  state: AnimalState;
  /** Oro 0–1 (1 = flyr). */
  alarm: number;
  /** Störd: följer inte längre den delade tomgångsbanan. */
  disturbed: boolean;
  appearedAtMs: number;
  flee?: { target: LatLon; leftM: number; kind: "run" | "dive" | "fly"; untilMs?: number; from?: LatLon };
  goneAtMs?: number;
  goneReason?: GoneReason;
  /** Spår som leder mot djuret från spelarens håll (spec: spår på kartan), eller flyktvägen efter en flykt. */
  trail?: LatLon[];
  /** Antal flykter hittills (se EASE[klass].flees). */
  flees?: number;
  /** Strövande för ett stört djur: mål (eller paus till `untilMs`). */
  roam?: { target?: LatLon; untilMs: number; n: number };
  /** Går sin väg efter ett foto. */
  leave?: { target: LatLon; leftM: number; mps?: number };
}

export interface EngineState {
  version: 1;
  tMs: number;
  budget: number;
  lastPos: LatLon | null;
  lastPosMs?: number;
  metersWalked: number;
  active: Animal[];
  /** Individer som redan dykt upp för den här profilen (id → fönster), så att de inte dyker upp igen i samma fönster. */
  used: Record<string, number>;
  encounters: number;
  /** Aktuella observationer (spec: sällsynt observation i närheten): kan aktiveras som vanliga kandidater tills de går ut. */
  observations?: { c: Candidate; untilMs: number }[];
}

export type EngineEvent =
  | { type: "appear"; id: string; species: SpeciesId; distM: number; habitat: Habitat; tMs: number; via: AppearVia }
  | { type: "alert"; id: string; tMs: number }
  | { type: "calm"; id: string; tMs: number }
  /** Djuret slutade fly och stannade (vaksamt) en bit bort. */
  | { type: "halt"; id: string; tMs: number }
  | { type: "flee"; id: string; distM: number; tempo: Tempo; tMs: number }
  | { type: "gone"; id: string; reason: GoneReason; tMs: number };

export interface StepInput {
  tMs: number;
  /** Filtrerad position (aldrig rå GPS), eller null. */
  pos: LatLon | null;
  tempo: Tempo;
  /** Position som duger för spelet (GPS-kvalitet bättre än "poor"). */
  posOk: boolean;
  /** Tempot kommer från rörelsesensorn (snabbt). Från GPS-fart (utjämnad över sekunder) tolereras smygande under frys-momentet. */
  tempoFromMotion?: boolean;
}

export function newEngineState(tMs: number): EngineState {
  return { version: 1, tMs, budget: SPAWN.startBudget, lastPos: null, metersWalked: 0, active: [], used: {}, encounters: 0 };
}

const NATURE: Habitat[] = ["forest", "wetland", "park", "grass", "field"];
export const metersPerEncounter = (h: Habitat) => (NATURE.includes(h) ? SPAWN.metersPerEncounter.nature : h === "urban" ? SPAWN.metersPerEncounter.urban : SPAWN.metersPerEncounter.mixed);

/**
 * Världsmotorn för en profil under en promenad. Ren TypeScript, körbar i Node. All slump kommer ur individernas seed (delad värld) eller ur
 * motorns tillstånd; samma indata ger samma utdata.
 */
export class WorldEngine {
  private candCache = new Map<string, Candidate[]>();
  private profile: ProfileWorld = { key: "", levels: new LevelIndex([]), residents: [] };
  constructor(public s: EngineState, private env: Environment, profile?: ProfileWorld) {
    if (profile) this.profile = profile;
    // Sparat före 2026-11-29: frys-momentet är borttaget. Ett djur som tittade blir betande; gamla fält tas bort.
    for (const a of s.active) {
      const o = a as Animal & { look?: unknown; nextLookMs?: unknown; looks?: unknown };
      if ((o.state as string) === "look") o.state = "graze";
      delete o.look; delete o.nextLookMs; delete o.looks;
    }
  }

  /** Nya reservat eller inflyttade: byggs om av sessionen när de ändras. */
  setProfileWorld(p: ProfileWorld): void { this.profile = p; this.candCache.clear(); }
  get levels(): LevelIndex { return this.profile.levels; }

  /** Ett djur dyker upp direkt, utan budget (inflyttning när en slinga sluts: garanterat möte). */
  forceAppear(c: Candidate, tMs: number, player: LatLon | null, via: AppearVia = "moved_in"): EngineEvent {
    const pose = idlePose(c, tMs, this.env);
    this.s.used[c.id] = c.window;
    this.s.encounters++;
    this.s.active.push(this.animalFrom(c, pose, tMs));
    return { type: "appear", id: c.id, species: c.species, distM: player ? Math.round(haversineM(pose.pos, player)) : 0, habitat: this.env.habitat(pose.pos), tMs, via };
  }

  /** En observation: kandidaten kan aktiveras som andra (inom räckhåll, med budget) fram till `untilMs`. */
  addObservation(c: Candidate, untilMs: number): void { (this.s.observations ??= []).push({ c, untilMs }); }

  private animalFrom(c: Candidate, pose: ReturnType<typeof idlePose>, tMs: number): Animal {
    return { id: c.id, species: c.species, seed: c.seed, cell: c.cell, window: c.window, n: c.n, ...(c.variant ? { variant: c.variant } : {}), home: c.home, pos: pose.pos, headingDeg: pose.headingDeg, state: pose.state, alarm: 0, disturbed: false, appearedAtMs: tMs };
  }

  setEnvironment(env: Environment): void { this.env = env; this.candCache.clear(); }

  /** Avancera till `in.tMs` i fasta steg. Returnerar händelserna. */
  step(input: StepInput): EngineEvent[] {
    const ev: EngineEvent[] = [];
    // Sträckan driver budgeten (inte tiden): stillastående och för hög fart ger ingenting.
    // `lastPos` är ett ankare: sträckan räknas först när spelaren flyttat sig `budgetStepM` från det, och bara när rörelsesensorn säger att
    // spelaren rör sig. Darr i GPS:en när man står still ger alltså ingenting.
    if (input.pos && input.posOk) {
      if (!this.s.lastPos) { this.s.lastPos = input.pos; this.s.lastPosMs = input.tMs; }
      const d = haversineM(this.s.lastPos, input.pos);
      if (d >= SPAWN.budgetStepM) {
        const dt = Math.max(0.001, (input.tMs - (this.s.lastPosMs ?? input.tMs)) / 1000);
        const moving = input.tempo !== "still" || d / dt >= SPAWN.minBudgetSpeedMps;
        if (moving && d / dt <= SPAWN.maxBudgetSpeedMps && d < 200) {
          this.s.metersWalked += d;
          this.s.budget = Math.min(SPAWN.maxBudget, this.s.budget + d / metersPerEncounter(this.env.habitat(input.pos)));
        }
        this.s.lastPos = input.pos;
        this.s.lastPosMs = input.tMs;
      }
    }
    // Tiden ger också budget (fälttest 2: djur ska komma även när man smyger eller står still). Långa avbrott räknas inte.
    if (input.pos && input.posOk) {
      const dtS = Math.min(5, Math.max(0, (input.tMs - this.s.tMs) / 1000));
      this.s.budget = Math.min(SPAWN.maxBudget, this.s.budget + dtS / SPAWN.secondsPerEncounter);
    }
    // Fast tidssteg för beteendet; långa avbrott (appen i bakgrunden) räknas inte steg för steg.
    const stepMs = BEHAVIOR.stepS * 1000;
    let t = this.s.tMs;
    const target = input.tMs;
    if (target - t > 120_000) t = target - 120_000;
    if (input.pos && input.posOk) this.secretPresence(input.tMs, input.pos, ev);
    while (t + stepMs <= target) {
      t += stepMs;
      this.behave(t, input, ev);
    }
    this.s.tMs = Math.max(this.s.tMs, t);
    if (input.pos && input.posOk) this.spawn(input.tMs, input.pos, ev);
    this.prune(input.tMs);
    return ev;
  }

  /** Djuret går att fotografera: inom artens fotoavstånd (photoRange; PHOTO.rangeM som standard) och inte på flykt eller på väg bort. Spelaren behöver inte stå still (Per). */
  canPhotograph(a: Animal, player: LatLon): boolean {
    return a.state !== "flee" && a.state !== "gone" && a.state !== "leave" && haversineM(a.pos, player) <= photoRange(a.species).rangeM;
  }

  /** Efter ett foto: djuret går lugnt iväg, bort från spelaren, och försvinner (Per). */
  leave(id: string, player: LatLon, t: number): boolean {
    const a = this.s.active.find((x) => x.id === id);
    if (!a || a.state === "flee" || a.state === "gone" || a.state === "leave") return false;
    // Mammuten stannar kvar efter ett foto och går att fota igen (samma individ).
    if (isSecret(a.species)) return false;
    a.disturbed = true;
    this.walkOff(a, player, t);
    return true;
  }

  /** Går bort från `from` (spelaren, eller där flykten började) och tonas bort på kartan. Ingen väg bort: försvinner där det står. */
  private walkOff(a: Animal, from: LatLon, t: number, mps?: number): void {
    a.roam = undefined;
    const r = { rngState: hash32(a.seed, "leave", Math.floor(t / 1000)) };
    const away = toLocal(from, a.pos), base = Math.atan2(away.x, away.y);
    const [l0, l1] = BEHAVIOR.leaveM, dist = l0 + (l1 - l0) * rand(r);
    let target: LatLon | null = null;
    for (const offDeg of [0, -40, 40, -80, 80, -120, 120]) {
      const ang = base + ((offDeg + (rand(r) - 0.5) * 30) * Math.PI) / 180;
      const p = fromLocal(a.pos, { x: Math.sin(ang) * dist, y: Math.cos(ang) * dist });
      if (safeSpot(this.env, p, SPAWN.maxFromWalkM) && !this.env.segmentBlocked(a.pos, p)) { target = p; break; }
    }
    a.state = "leave";
    a.leave = { target: target ?? a.pos, leftM: target ? dist : 0, mps };
  }

  /** Djur som syns på kartan. Mammuten syns i hela sitt reservat, oavsett avstånd. */
  visible(player: LatLon | null): Animal[] {
    return this.s.active.filter((a) => a.state !== "gone" && (!player || isSecret(a.species) || haversineM(a.pos, player) <= BEHAVIOR.visibleM));
  }

  /**
   * Mammuten (MAMMOTH): finns alltid när spelaren är i dess reservat (eller nära kanten), utan budget och utanför taket. Vilket reservat
   * räknas ur hemmets läge varje gång, så den finns kvar om reservat växer ihop. Utanför reservatet tas den bort tyst, och kommer tillbaka.
   */
  private secretPresence(tMs: number, player: LatLon, ev: EngineEvent[]): void {
    for (const r of this.profile.residents) {
      if (!isSecret(r.species)) continue;
      const res = this.profile.levels.reserveAt(r.home);
      const here = !!res && this.profile.levels.nearReserve(player, res.id, MAMMOTH.presenceM);
      const cur = this.s.active.find((a) => a.id === r.id && a.state !== "gone");
      if (here && !cur) {
        const c = residentCandidate(r, windowOf(tMs));
        const pose = idlePose(c, tMs, this.env);
        const animal = this.animalFrom(c, pose, tMs);
        animal.trail = this.makeTrail(animal, player);
        this.s.active = this.s.active.filter((a) => a.id !== r.id);
        this.s.active.push(animal);
        ev.push({ type: "appear", id: c.id, species: c.species, distM: Math.round(haversineM(pose.pos, player)), habitat: this.env.habitat(pose.pos), tMs, via: "resident" });
      } else if (!here && cur) this.s.active = this.s.active.filter((a) => a.id !== r.id);
    }
  }

  // ---------- spawn ----------

  private candidatesFor(c: Cell, window: number): Candidate[] {
    const k = `${c.row},${c.col},${window}`;
    let v = this.candCache.get(k);
    if (!v) { v = candidates(c, window, this.env); this.candCache.set(k, v); if (this.candCache.size > 400) this.candCache.delete(this.candCache.keys().next().value!); }
    return v;
  }

  private spawn(tMs: number, player: LatLon, ev: EngineEvent[]): void {
    if (this.s.budget < 1) return;
    // Mammuten räknas inte mot taket (MAMMOTH).
    const live = this.s.active.filter((a) => a.state !== "gone" && !isSecret(a.species));
    if (live.length >= SPAWN.maxActive) return;
    const w = windowOf(tMs);
    const eligible: { c: Candidate; pos: LatLon; d: number; key: number; via: AppearVia }[] = [];
    const pool: { c: Candidate; via: AppearVia }[] = [];
    for (const cell of cellsAround(player, SPAWN.maxDistM)) {
      for (const c of this.candidatesFor(cell, w)) pool.push({ c, via: "base" });
      if (!this.profile.levels.empty) for (const c of this.reserveFor(cell, w)) pool.push({ c, via: "reserve" });
    }
    for (const r of this.profile.residents) if (!isSecret(r.species) && haversineM(r.home, player) <= SPAWN.maxDistM + 120) pool.push({ c: residentCandidate(r, w), via: "resident" });
    for (const o of this.s.observations ?? []) if (o.untilMs > tMs) pool.push({ c: o.c, via: "observation" });
    {
      for (const { c, via } of pool) {
        if (this.s.used[c.id] !== undefined) continue;
        const pose = idlePose(c, tMs, this.env);
        const d = haversineM(pose.pos, player);
        if (d < SPAWN.minDistM || d > SPAWN.maxDistM) continue;
        if (live.some((a) => haversineM(a.pos, pose.pos) < SPAWN.minSpacingM)) continue;
        // Deterministisk men spridd ordning: samma val på två telefoner på samma plats.
        // Inflyttade och observerade djur går före: de är skälet att gå dit.
        eligible.push({ c, pos: pose.pos, d, key: via === "resident" || via === "observation" ? 0 : hash32(c.id, "pick"), via });
      }
    }
    if (!eligible.length) return;
    eligible.sort((a, b) => a.key - b.key || (a.c.id < b.c.id ? -1 : 1));
    const { c, d, via } = eligible[0];
    const pose = idlePose(c, tMs, this.env);
    this.s.budget -= 1;
    this.s.used[c.id] = c.window;
    this.s.encounters++;
    if (via === "observation") this.s.observations = (this.s.observations ?? []).filter((o) => o.c.id !== c.id);
    const animal = this.animalFrom(c, pose, tMs);
    animal.trail = this.makeTrail(animal, player);
    this.s.active.push(animal);
    ev.push({ type: "appear", id: c.id, species: c.species, distM: Math.round(d), habitat: this.env.habitat(player), tMs, via });
  }

  private reserveFor(c: Cell, window: number): Candidate[] {
    const k = `r${c.row},${c.col},${window}`;
    let v = this.candCache.get(k);
    if (!v) { v = reserveCandidates(c, window, this.env, this.profile.key, this.profile.levels); this.candCache.set(k, v); }
    return v;
  }

  private prune(tMs: number): void {
    const w = windowOf(tMs);
    if (this.s.observations) this.s.observations = this.s.observations.filter((o) => o.untilMs > tMs);
    for (const [id, win] of Object.entries(this.s.used)) if (win < w - 1) delete this.s.used[id];
    this.s.active = this.s.active.filter((a) => a.state !== "gone" || tMs - (a.goneAtMs ?? tMs) < 5000);
  }

  // ---------- beteende ----------

  private behave(t: number, input: StepInput, ev: EngineEvent[]): void {
    const dt = BEHAVIOR.stepS;
    const player = input.pos;
    for (const a of this.s.active) {
      if (a.state === "gone") continue;
      const sp = SPECIES[a.species];
      // Mammuten är lugn: blir aldrig orolig, flyr inte och går inte undan; den går långsamt nära sitt hem (tomgångsbanan) och tas inte
      // bort för avstånd eller tid (secretPresence sköter när den finns).
      if (isSecret(a.species)) {
        const p = idlePose({ id: a.id, species: a.species, home: a.home, seed: a.seed, cell: a.cell, window: a.window, n: a.n }, t, this.env);
        a.pos = p.pos; a.state = p.state === "wander" || p.state === "rest" ? p.state : "graze"; a.headingDeg = p.headingDeg; a.alarm = 0;
        continue;
      }
      const d = player ? haversineM(a.pos, player) : Infinity;
      if (d > SPAWN.dropDistM) { this.gone(a, t, "far", ev); continue; }
      if (a.state === "flee") { this.fleeStep(a, dt, t, ev); continue; }
      if (a.state === "leave") { this.leaveStep(a, dt, t, ev); continue; }
      // Oro: växer med närhet och spelarens tempo, avtar annars. GPS-brus påverkar inte tempot (det kommer från rörelsesensorn).
      const R = sp.detectionM * TEMPO_FACTOR[input.tempo];
      // Står spelaren still lugnar sig djuret, också på nära håll (smyg, stanna, smyg: så kommer man nära sällsynta djur).
      if (player && input.posOk && d < R && input.tempo !== "still") a.alarm += BEHAVIOR.alarmRate * (1 - d / R) * BEHAVIOR.tempoAlarm[input.tempo] * (0.5 + sp.skittish) * EASE[sp.rarity].alarm * dt;
      else a.alarm = Math.max(0, a.alarm - BEHAVIOR.alarmDecay * (player && input.posOk && d < R ? BEHAVIOR.stillCalmFrac : 1) * dt);
      if (a.alarm >= 1 && player) { this.startFlee(a, player, t, input.tempo, d, ev); continue; }
      // Skygghet (Per): för nära eller oroligt går djuret lugnt undan, bort från spelaren, i stället för att stå still.
      const tooClose = !!player && input.posOk && d < Math.min(BEHAVIOR.comfortMaxM, Math.max(BEHAVIOR.comfortMinM, sp.detectionM * BEHAVIOR.comfortFrac));
      if (a.alarm >= BEHAVIOR.alertAt) {
        if (a.state !== "alert") { a.state = "alert"; a.disturbed = true; a.roam = undefined; ev.push({ type: "alert", id: a.id, tMs: t }); }
      } else if (a.state === "alert") { a.state = "graze"; ev.push({ type: "calm", id: a.id, tMs: t }); }
      if (player && (tooClose || a.state === "alert")) {
        a.disturbed = true;
        a.roam = undefined;
        if (!this.retreat(a, player, dt, tooClose) && player) { const v = toLocal(a.pos, player); a.headingDeg = ((Math.atan2(v.x, v.y) * 180) / Math.PI + 360) % 360; }
        if (a.state !== "alert") a.state = "wander";
        continue;
      }
      // Ostört djur följer den delade tomgångsbanan; ett stört strövar i korta etapper där det är.
      if (!a.disturbed) {
        const p = idlePose({ id: a.id, species: a.species, home: a.home, seed: a.seed, cell: a.cell, window: a.window, n: a.n, variant: a.variant }, t, this.env);
        a.pos = p.pos; a.state = p.state; a.headingDeg = p.headingDeg;
        if ((t - a.appearedAtMs) / 1000 > sp.lifetimeS && d > sp.photoM * 1.5) this.gone(a, t, "left", ev);
      } else this.roamStep(a, dt, t);
    }
  }

  /** Får djuret stå/gå här (inte spärrat, ingen fara, inom vattenzonen för vattenarter)? */
  private okStep(a: Animal, from: LatLon, to: LatLon): boolean {
    const sp = SPECIES[a.species];
    if (this.env.segmentBlocked(from, to) || this.env.hazard(to)) return false;
    return !sp.needs?.waterZone || inWaterZone(sp, waterAt(this.env, to));
  }

  /**
   * Ett steg bort från spelaren (rakt bort, annars snett). För nära: i skygg takt; bara vaksamt: långsamt, så att man kan smyga ikapp.
   * false om djuret inte kan gå (havsörnen, eller instängt).
   */
  private retreat(a: Animal, player: LatLon, dt: number, tooClose: boolean): boolean {
    const sp = SPECIES[a.species];
    if (sp.walkMps <= 0) return false;
    const g = GAIT[a.species].mps;
    const step = (tooClose ? Math.max(BEHAVIOR.retreatMinMps, g[1] * BEHAVIOR.retreatFrac) : Math.max(0.25, g[0] * BEHAVIOR.alertWalkFrac)) * dt;
    const away = toLocal(player, a.pos), base = Math.atan2(away.x, away.y);
    for (const offDeg of [0, -30, 30, -60, 60, -95, 95]) {
      const ang = base + (offDeg * Math.PI) / 180;
      const next = fromLocal(a.pos, { x: Math.sin(ang) * step, y: Math.cos(ang) * step });
      if (!this.okStep(a, a.pos, next)) continue;
      a.pos = next;
      a.headingDeg = ((ang * 180) / Math.PI + 360) % 360;
      return true;
    }
    return false;
  }

  /** Stört djur: korta etapper åt olika håll med pauser emellan (inte stå på samma fläck). Deterministiskt ur individen. */
  private roamStep(a: Animal, dt: number, t: number): void {
    const sp = SPECIES[a.species];
    if (sp.walkMps <= 0) { a.state = "rest"; return; }
    const r = a.roam;
    if (r && !r.target && t < r.untilMs) { a.state = "graze"; return; }
    if (r?.target) {
      const v = toLocal(a.pos, r.target), len = Math.hypot(v.x, v.y);
      const step = Math.min(len, GAIT[a.species].mps[0] * 1.5 * dt);
      const next = len < 0.3 ? r.target : fromLocal(a.pos, { x: (v.x / len) * step, y: (v.y / len) * step });
      if (len < 0.3 || !this.okStep(a, a.pos, next)) {
        const g = { rngState: hash32(a.seed, "roamp", r.n) }, [p0, p1] = BEHAVIOR.roamPauseS;
        a.roam = { untilMs: t + (p0 + (p1 - p0) * rand(g)) * 1000, n: r.n + 1 };
        a.state = "graze";
        return;
      }
      a.pos = next;
      a.headingDeg = ((Math.atan2(v.x, v.y) * 180) / Math.PI + 360) % 360;
      a.state = "wander";
      return;
    }
    // Nytt mål: mjuk sväng från förra riktningen, och tillbaka mot hemmet om djuret kommit långt därifrån.
    const n = r?.n ?? 0, g = { rngState: hash32(a.seed, "roam", n) }, [m0, m1] = BEHAVIOR.roamM;
    const off = toLocal(a.home, a.pos), far = Math.hypot(off.x, off.y) > 60;
    for (let k = 0; k < 6; k++) {
      const dir = far ? Math.atan2(-off.x, -off.y) + (rand(g) - 0.5) : ((a.headingDeg + (rand(g) - 0.5) * 200) * Math.PI) / 180;
      const dist = m0 + (m1 - m0) * rand(g);
      const p = fromLocal(a.pos, { x: Math.sin(dir) * dist, y: Math.cos(dir) * dist });
      if (safeSpot(this.env, p, SPAWN.maxFromWalkM) && this.okStep(a, a.pos, p)) { a.roam = { target: p, untilMs: 0, n: n + 1 }; return; }
    }
    a.roam = { untilMs: t + BEHAVIOR.roamPauseS[0] * 1000, n: n + 1 };
    a.headingDeg = (a.headingDeg + 140) % 360;
    a.state = "graze";
  }

  /** Efter ett foto: lugnt bort mot målet, sedan borta ("left"). */
  private leaveStep(a: Animal, dt: number, t: number, ev: EngineEvent[]): void {
    const f = a.leave;
    if (!f || f.leftM <= 0) { this.gone(a, t, "left", ev); return; }
    const v = toLocal(a.pos, f.target), len = Math.hypot(v.x, v.y);
    const step = Math.min(len, (f.mps ?? Math.max(BEHAVIOR.retreatMinMps, GAIT[a.species].mps[1] * BEHAVIOR.retreatFrac)) * dt);
    const next = len < 0.5 ? f.target : fromLocal(a.pos, { x: (v.x / len) * step, y: (v.y / len) * step });
    if (len < 0.5 || !this.okStep(a, a.pos, next)) { this.gone(a, t, "left", ev); return; }
    a.headingDeg = ((Math.atan2(v.x, v.y) * 180) / Math.PI + 360) % 360;
    a.pos = next;
    f.leftM -= step;
  }

  /**
   * Spår från spelarens håll mot djuret: 70–110 m långt, slutar 15 m före djuret, bara över säker mark. Deterministiskt ur individen.
   * Varje delsträcka (även den sista biten fram till djuret) prövas exakt mot byggnader och vatten, så att spåret aldrig går genom ett hus (Per).
   */
  private makeTrail(a: Animal, player: LatLon): LatLon[] {
    const r = { rngState: hash32(a.seed, "trail") };
    const toward = toLocal(a.pos, player);
    const base = Math.atan2(toward.x, toward.y) + (rand(r) - 0.5) * (80 * Math.PI) / 180;
    const len = 70 + 40 * rand(r);
    const pts: LatLon[] = [];
    let prev = a.pos;
    for (let m = 15; m <= len; m += 8) {
      const wob = Math.sin(m / 9 + rand(r)) * 3;
      const p = fromLocal(a.pos, { x: Math.sin(base) * m + Math.cos(base) * wob, y: Math.cos(base) * m - Math.sin(base) * wob });
      if (this.env.hazard(p) || this.env.segmentBlocked(prev, p)) break;
      pts.push(p);
      prev = p;
    }
    return pts.reverse();
  }

  /** Spår för djur som finns men inte syns än (längre bort än synavståndet). */
  trails(player: LatLon | null): { id: string; species: SpeciesId; points: LatLon[] }[] {
    if (!player) return [];
    return this.s.active.filter((a) => a.state !== "gone" && a.state !== "flee" && a.state !== "leave" && a.trail?.length).map((a) => ({ a, d: haversineM(a.pos, player) }))
      .filter((x) => x.d <= BEHAVIOR.trailM || isSecret(x.a.species)).map((x) => ({ id: x.a.id, species: x.a.species, points: x.a.trail! }));
  }

  private startFlee(a: Animal, player: LatLon, t: number, tempo: Tempo, d: number, ev: EngineEvent[]): void {
    const sp = SPECIES[a.species];
    a.state = "flee";
    a.disturbed = true;
    ev.push({ type: "flee", id: a.id, distM: Math.round(d), tempo, tMs: t });
    if (sp.escape === "fly") {
      // Lyftet är en animation i gränssnittet, ingen rörelse över vatten eller land.
      a.flee = { target: a.pos, leftM: 0, kind: "fly", untilMs: t + FLY_MS };
      return;
    }
    const r = { rngState: hash32(a.seed, "flee", Math.floor(t / 1000)) };
    if (sp.escape === "dive") {
      // Utter och bäver: mot närmaste större vatten, och borta vid zonens inre gräns (spec: dyker undan). Aldrig ut på vattnet.
      const area = sp.needs?.waterAreaM2 ?? WATER_ZONE.defaultAreaM2;
      let best: { p: LatLon; w: number } | null = null;
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * 2 * Math.PI;
        const p = fromLocal(a.pos, { x: Math.sin(ang) * 25, y: Math.cos(ang) * 25 });
        if (this.env.blocked(p) || this.env.hazard(p)) continue;
        const w = this.env.waterDistM(p, WATER_ZONE.maxM + 30, area, sp.needs?.streams);
        if (!best || w < best.w) best = { p, w };
      }
      a.flee = { target: best?.p ?? a.pos, leftM: best ? 25 : 0, kind: "dive" };
      return;
    }
    const away = toLocal(player, a.pos);
    const base = Math.atan2(away.x, away.y);
    const [f0, f1] = BEHAVIOR.fleeDistM;
    const dist = f0 + (f1 - f0) * rand(r);
    // Bort från spelaren, viktat mot skydd (skog) och bort från spärrade ytor och faror.
    let best: { p: LatLon; score: number } | null = null;
    for (const offDeg of [0, -30, 30, -60, 60, -90, 90]) {
      const ang = base + (offDeg * Math.PI) / 180;
      const p = fromLocal(a.pos, { x: Math.sin(ang) * dist, y: Math.cos(ang) * dist });
      if (!safeSpot(this.env, p, SPAWN.maxFromWalkM)) continue;
      const score = Math.cos((offDeg * Math.PI) / 180) + (this.env.forestWithin(p, 15) ? 0.6 : 0) + rand(r) * 0.1;
      if (!best || score > best.score) best = { p, score };
    }
    a.flee = { target: best?.p ?? a.pos, leftM: best ? dist : 0, kind: "run", from: a.pos };
  }

  /**
   * Slutet på en springande flykt: djuret stannar vaksamt (och lämnar flyktvägen som spår) om det har flykter kvar. Annars fortsätter det
   * bort på kartan och tonas bort, i stället för att bara försvinna där det slutade springa (Per 2026-12-25, fälttest: älgen var plötsligt borta).
   */
  private endRun(a: Animal, t: number, ev: EngineEvent[]): void {
    a.flees = (a.flees ?? 0) + 1;
    if (a.flee?.kind !== "run") { this.gone(a, t, "fled", ev); return; }
    if (a.flees >= EASE[SPECIES[a.species].rarity].flees) {
      const from = a.flee.from ?? a.pos;
      a.flee = undefined;
      // I halv flyktfart, så att man ser det springa undan medan det tonas bort.
      this.walkOff(a, from, t, SPECIES[a.species].fleeMps / 2);
      return;
    }
    const from = a.flee.from;
    a.flee = undefined;
    a.state = "alert";
    a.alarm = BEHAVIOR.alertAt;
    if (from) {
      const v = toLocal(from, a.pos), len = Math.hypot(v.x, v.y), pts: LatLon[] = [];
      for (let m = 0; m <= len - 6; m += 8) pts.push(fromLocal(from, { x: (v.x / len) * m, y: (v.y / len) * m }));
      if (pts.length) a.trail = pts;
    }
    ev.push({ type: "halt", id: a.id, tMs: t });
  }

  private fleeStep(a: Animal, dt: number, t: number, ev: EngineEvent[]): void {
    const f = a.flee;
    if (f?.kind === "fly") { if (t >= (f.untilMs ?? t)) this.gone(a, t, "flew", ev); return; }
    const reason: GoneReason = f?.kind === "dive" ? "dove" : "fled";
    if (f?.kind === "run" && f.leftM <= 0) { this.endRun(a, t, ev); return; }
    if (!f || f.leftM <= 0) { this.gone(a, t, reason, ev); return; }
    const sp = SPECIES[a.species];
    if (f.kind === "dive" && this.env.waterDistM(a.pos, WATER_ZONE.minM + 1, sp.needs?.waterAreaM2 ?? WATER_ZONE.defaultAreaM2, sp.needs?.streams) <= WATER_ZONE.minM + 1) { this.gone(a, t, "dove", ev); return; }
    const v = toLocal(a.pos, f.target);
    const len = Math.hypot(v.x, v.y);
    const step = Math.min(len, sp.fleeMps * dt);
    if (len < 0.5) { if (f.kind === "run") this.endRun(a, t, ev); else this.gone(a, t, reason, ev); return; }
    const next = fromLocal(a.pos, { x: (v.x / len) * step, y: (v.y / len) * step });
    // Aldrig in i byggnad, vatten eller över större väg: hellre försvinna (in i buskarna) än att springa dit.
    if (this.env.segmentBlocked(a.pos, next) || this.env.hazard(next)) { if (f.kind === "run") this.endRun(a, t, ev); else this.gone(a, t, reason, ev); return; }
    a.headingDeg = ((Math.atan2(v.x, v.y) * 180) / Math.PI + 360) % 360;
    a.pos = next;
    f.leftM -= step;
  }

  private gone(a: Animal, t: number, reason: GoneReason, ev: EngineEvent[]): void {
    a.state = "gone";
    a.goneAtMs = t;
    a.goneReason = reason;
    ev.push({ type: "gone", id: a.id, reason, tMs: t });
  }
}
