// Mönster från teknikpraktik/solosurvival@033a121 src/play/session.ts: wake lock, visibilitychange, pagehide, frånvaro, ögonblicksbild.
// Matchlogiken är inte kopierad. Sessionen äger promenaden: GPS → filter → spår, motor, reservat, foton, lagring.
import { fishRecords, recordOutcome, type CatchRecordOutcome, type FishRecord } from "@/engine/fishWeight";
import { ratePhoto, type Rating } from "@/camera/rating";
import type { Placement } from "@/camera/projection";
import { MAX_PLAUSIBLE_SPEED_MPS } from "@/config/gps";
import { newEngineState, WorldEngine, type Animal, type EngineEvent } from "@/engine/engine";
import { MAMMOTH } from "@/engine/config";
import { hash32 } from "@/engine/hash";
import { LevelIndex, MAX_LEVEL, SECRET_RESERVE_M2, levelForArea, toNextLevelM2, type Level } from "@/engine/levels";
import { OBSERVATION, chooseResident, chooseSecretHome, planObservation, residentCandidate, windowOf, cleanPetName, type Resident } from "@/engine/world";
import { collectionFrom, discoveryFor, individualKey, individualsOf, type Collection, type Discovery } from "@/engine/collection";
import { SPECIES, isSecret, photoRange, sizeOf, type SizeClass, type SpeciesId, type Tempo } from "@/engine/species";
import type { Environment } from "@/geo/environment";
import { bearingDeg, fromLocal, haversineM, type LatLon } from "@/geo/geometry";
import { clipper2Ts } from "@/geo/reserves/ops-clipper2-ts";
import { bridgeable, computeReserves, DEFAULT_RESERVE_OPTIONS, totalAreaM2, trackForMap, type Reserve, type TrackPoint } from "@/geo/reserves/reserves";
import { GpsFilter } from "@/gps/filters/filter";
import { GpsProvider, type GeoLike, type GpsErrorCode, type GpsEvent } from "@/gps/provider/provider";
import { canPhotograph as gpsPhotoOk, canTrack, type GpsQuality } from "@/gps/types";
import { HeadingTracker } from "@/sensors/heading";
import { SpeedTracker } from "@/sensors/speed";
import { currentTempo, StepDetector } from "@/sensors/tempo";
import { CHUNK_POINTS, type Observation, type Profile, type Repo, type WalkMeta } from "@/storage/repo";
import { FieldLog, loadLog } from "./fieldlog";
import { SoundDirector, ambienceFor, type Ambience, type SoundCue } from "@/audio/director";
import { dayPhase } from "@/engine/sun";
import { fishingAt, pickFish, type FishingCheck, type FishingSpot } from "@/engine/fishing";

export interface MotionSource {
  /** iOS kräver en användargest: anropas från klicket som startar promenaden. */
  requestPermission(): Promise<"granted" | "denied" | "unsupported">;
  start(onSample: (mag: number, tMs: number) => void): void;
  stop(): void;
}

export interface SessionDeps {
  geo: GeoLike | undefined;
  repo: Repo | null;
  loadEnv: (center: LatLon, radiusM: number) => Promise<Environment | null>;
  motion?: MotionSource;
  wakeLock?: { request(): Promise<{ release(): Promise<void> } | null> };
  now?: () => number;
  newId?: () => string;
  onLog?: (event: string, data?: Record<string, unknown>) => void;
  /** För fältloggen. */
  build?: string;
  userAgent?: string;
  standalone?: boolean;
  /** Ljud (spec: UX → Ljud): närhet, frys-varning, flykt, inflyttning och ambient. Utelämnat = tyst (Node, tester). */
  onSound?: (c: SoundCue) => void;
  onAmbience?: (a: Ambience) => void;
  /** navigator.storage.persist(): begärs när en promenad startar (spec: Lagring). */
  persist?: () => Promise<boolean>;
}

/** `caught`: individen är redan fotograferad av profilen. Den kan fotograferas igen men räknas bara en gång i samlingen. */
export interface AnimalView { id: string; species: SpeciesId; variant?: string; lat: number; lon: number; state: Animal["state"]; headingDeg: number; distM: number; caught?: boolean; resident?: boolean; name?: string }

export interface ClosureView { id: number; ha: number; kind: "new" | "grew"; pieces: [number, number][][][]; atMs: number }

/**
 * Ett inflyttat djur för Mina reservat. `species` är null tills spelaren har fotograferat arten: då visas bara storleken, som på kartan, och
 * det hemliga djuret avslöjas aldrig i förväg.
 */
export interface ResidentView { id: string; species: SpeciesId | null; size: SizeClass; variant?: string; home: LatLon; reserveId: string; since: number; name?: string }

export interface WalkView {
  stage: "loading" | "idle" | "paused" | "walking";
  profile: Profile | null;
  profiles: Profile[];
  walk: WalkMeta | null;
  pos: LatLon | null;
  accuracyM: number | null;
  quality: GpsQuality;
  headingDeg: number | null;
  tempo: Tempo;
  tempoSource: "motion" | "gps";
  gpsError: GpsErrorCode | null;
  track: LatLon[];
  /** Spåret för kartan: gångna delar, ifyllda glapp (raka linjer) och inget över glapp som inte godtas (samma regel som reservaten). */
  trackMap: { solid: LatLon[][]; bridged: [LatLon, LatLon][] };
  /** Senaste spårpunkt eller promenadens start (ms), för frågan efter ett långt uppehåll. */
  lastActiveAtMs: number | null;
  reserves: Reserve[];
  totalAreaM2: number;
  /** Sträcka i avslutade promenader sedan profilen skapades, meter (sparas lokalt per promenad). Totalen med pågående promenad: totalWalkedM(). */
  walkedM: number;
  lastClosure: ClosureView | null;
  /** Kort meddelande till spelaren (inflyttning, ny nivå, observation). `id` ändras för varje nytt. */
  notice: { id: number; key: NoticeKey; vars: Record<string, string | number> } | null;
  /** Reservatet spelaren står i: nivå och vad som krävs för nästa (spec: kartan visar nivån och nästa mål). */
  levelInfo: { id: string; level: Level; areaM2: number; toNextM2: number | null } | null;
  /** Annonserade observationer (ungefärlig plats). */
  sightings: { id: string; species: SpeciesId; lat: number; lon: number; untilMs: number }[];
  /** Spår mot djur som ännu inte syns. */
  trails: { id: string; species: SpeciesId; points: LatLon[] }[];
  animals: AnimalView[];
  /**
   * Fotomålet för kameraknappen: närmaste djur inom PHOTO.rangeM (Per: man behöver inte stå still). why: "gps" = för svag GPS. En öppen
   * kamera följer sina egna regler (play/cameraRules): den håller fast vid sitt djur till stängningsavståndet.
   */
  photoTarget: { id: string; ready: boolean; why: null | "gps" } | null;
  /** Artsamlingen: fotograferade arter och individer (inga poäng). */
  collection: Collection;
  /** Det hemliga djuret har flyttat in (Mina djur: "Finns i ditt reservat"). Bara en flagga, aldrig arten. */
  secretHere: boolean;
  /** Djuren som har flyttat in i reservaten, det senaste först. */
  residents: ResidentView[];
  /** Fiskeplats här (fiske steg 1: visas bara i diagnostiken tills fiskevyn finns). Null utan position eller miljö. */
  fishing: FishingCheck | null;
  env: "none" | "loading" | "ok" | "missing";
  storage: "ok" | "none";
}

export type NoticeKey = "walk.secretMovedIn" | "walk.secretOnWay" | "walk.movedIn" | "walk.movedInUnknown" | "walk.levelUp" | "walk.levelSpecies" | "walk.levelUnknown" | "walk.observation" | "walk.trackGap";

/** Sammanfattning efter en avslutad promenad. */
export interface WalkSummary { distanceM: number; durationS: number; photos: number; addedM2: number; newSpecies: number; totalWalkedM: number }

/** Spelarens totala promenadsträcka: avslutade promenader plus den pågående. */
export const totalWalkedM = (v: Pick<WalkView, "walkedM" | "walk">): number => v.walkedM + (v.walk?.distanceM ?? 0);
/** Summan av avslutade promenaders sträcka. */
export const endedWalksM = (walks: { endedAt: number | null; distanceM: number }[]): number => walks.reduce((a, w) => a + (w.endedAt !== null && Number.isFinite(w.distanceM) ? w.distanceM : 0), 0);


/** Väderstreck för en bäring (för observationer). */
export const compassPoint = (deg: number): "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW" => (["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const)[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/**
 * Ett taget foto: kom djuret med i bild, och vad det betyder för samlingen. `discovery`: "species" = ny art (och första individen),
 * "individual" = ny individ av en art man redan fotograferat, "known" = en individ man fotograferat förut (räknas inte igen).
 * `speciesIndividuals` = antal unika individer av arten efter fotot. `rating` räknas internt men visas inte.
 */
/** Det fotoögonblicket behöver, innan fotot är sparat. */
export interface PhotoPreview { inFrame: boolean; newSpecies: boolean; newVariant: boolean; species: SpeciesId }
export interface PhotoResult { inFrame: boolean; rating: Rating; newSpecies: boolean; discovery: Discovery | null; speciesIndividuals: number; species: SpeciesId; variant?: string; newVariant?: boolean; photoId: string; observation: Observation | null; name?: string }

/** Avrundad så att vyn inte byts varje sekund: avståndet på 5 m och bäringen på 5°. */
const roundFishing = (f: FishingCheck): FishingCheck =>
  f.kind === "spot" ? { ...f, distM: Math.round(f.distM / 5) * 5, bearingDeg: Math.round(f.bearingDeg / 5) * 5, at: { lat: Math.round(f.at.lat * 1e4) / 1e4, lon: Math.round(f.at.lon * 1e4) / 1e4 } } : f;

const ENV_RADIUS_M = 900;
const ENV_RELOAD_M = 500;
const TRACK_MIN_STEP_M = 5;
const RESERVE_EVERY_MS = 10_000;
const SNAPSHOT_EVERY_MS = 15_000;
const TICK_MS = 1000;

export class WalkSession {
  private listeners = new Set<() => void>();
  private view: WalkView;
  private nowFn: () => number;
  private readonly now = () => this.nowFn();
  private provider: GpsProvider;
  private filter = new GpsFilter({ maxPlausibleSpeedMps: MAX_PLAUSIBLE_SPEED_MPS });
  private heading = new HeadingTracker();
  private speed = new SpeedTracker();
  private steps: StepDetector | null = null;
  private engine: WorldEngine | null = null;
  private env: Environment | null = null;
  private envCenter: LatLon | null = null;
  private envLoading = false;
  private track: TrackPoint[] = [];
  private savedChunks = 0;
  private trackDirtySince = 0;
  private lastReserveMs = 0;
  private lastSnapMs = 0;
  private addedThisWalkM2 = 0;
  private observations: Observation[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lock: { release(): Promise<void> } | null = null;
  private hidden = false;
  private closureSeq = 0;
  private noticeSeq = 0;
  private sound = new SoundDirector();
  private ambience: Ambience = "none";
  private setAmbience(a: Ambience) { if (a !== this.ambience) { this.ambience = a; this.d.onAmbience?.(a); } }
  private playSound(c: SoundCue) { this.d.onSound?.(c); this.log("sound", { kind: c.kind, ...(c.sample ? { sample: c.sample } : {}), pan: Math.round(c.pan * 100) / 100, gain: Math.round(c.gain * 100) / 100 }); }
  private residents: Resident[] = [];
  /** Spårets delar för vyn (lista, karta och senaste aktivitet). */
  private trackView(): Pick<WalkView, "track" | "trackMap" | "lastActiveAtMs"> {
    const last = this.track[this.track.length - 1];
    return { track: this.track.map(ll), trackMap: trackForMap(this.track), lastActiveAtMs: last?.tMs ?? this.view.walk?.startedAt ?? null };
  }
  private knownSpecies() { return new Set(this.observations.filter((o) => o.stars > 0).map((o) => o.species)); }
  private residentViews(): ResidentView[] {
    const known = this.knownSpecies();
    return [...this.residents].sort((a, b) => b.since - a.since).map((r) => {
      const seen = known.has(r.species), name = cleanPetName(r.name);
      return { id: r.id, species: seen ? r.species : null, size: sizeOf(r.species), ...(seen && r.variant ? { variant: r.variant } : {}), home: r.home, reserveId: r.reserveId, since: r.since, ...(name ? { name } : {}) };
    });
  }
  /** Namnger ett inflyttat djur (Per 2026-12-30). Ett tomt namn tar bort det. Bara namnet ändras: djuret, dess hem och reglerna är desamma. */
  async nameResident(id: string, name: string): Promise<void> {
    const p = this.view.profile;
    if (!p || !this.residents.some((r) => r.id === id)) return;
    const n = cleanPetName(name);
    this.residents = this.residents.map((r) => { if (r.id !== id) return r; const { name: _old, ...rest } = r; return n ? { ...rest, name: n } : rest; });
    this.syncProfileWorld();
    this.set({ residents: this.residentViews(), animals: this.view.animals.map((a) => { if (a.id !== id) return a; const { name: _old, ...rest } = a; return n ? { ...rest, name: n } : rest; }) });
    await this.d.repo?.saveResidents(p.id, this.residents);
  }
  private notify(key: NoticeKey, vars: Record<string, string | number>) { this.set({ notice: { id: ++this.noticeSeq, key, vars } }); }
  /** Profilens värld till motorn: nivåer ur reservaten och de inflyttade. */
  private syncProfileWorld(reserves = this.view.reserves) {
    this.engine?.setProfileWorld({ key: this.view.profile?.id ?? "p1", levels: new LevelIndex(reserves), residents: this.residents });
  }

  constructor(private readonly d: SessionDeps) {
    this.nowFn = d.now ?? Date.now;
    this.provider = new GpsProvider(d.geo, () => this.now());
    this.view = {
      stage: "loading", profile: null, profiles: [], walk: null, pos: null, accuracyM: null, quality: "unavailable", headingDeg: null, tempo: "still", tempoSource: "gps", gpsError: null,
      track: [], trackMap: { solid: [], bridged: [] }, lastActiveAtMs: null, reserves: [], totalAreaM2: 0, walkedM: 0, lastClosure: null, notice: null, levelInfo: null, sightings: [], trails: [], animals: [], photoTarget: null, collection: collectionFrom([]), secretHere: false, residents: [], fishing: null, env: "none", storage: d.repo ? "ok" : "none",
    };
  }

  // ---------- extern butik (useSyncExternalStore) ----------
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  getView = () => this.view;
  private set(patch: Partial<WalkView>) { this.view = { ...this.view, ...patch }; this.listeners.forEach((f) => f()); }
  private fieldLog: FieldLog | null = null;
  private log(event: string, data?: Record<string, unknown>) { this.d.onLog?.(event, data); this.fieldLog?.add(this.now(), event, data); }
  /** Fältloggen sparas direkt efter viktiga händelser (möte, flykt, foto, reservat, kamerafel), inte bara med ögonblicksbilden. */
  private saveLog() { const db = this.d.repo?.db; if (db && this.fieldLog) void this.fieldLog.save(db).catch(() => undefined); }
  /** Händelser från gränssnittet (t.ex. kamerafel) till fältloggen. */
  logEvent(event: string, data?: Record<string, unknown>): void { this.log(event, data); this.saveLog(); }
  /** Fältloggen för den pågående promenaden (för /field). */
  currentLog(): FieldLog | null { return this.fieldLog; }
  private id() { return this.d.newId?.() ?? `${this.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`; }

  /** Vid appstart: profil, sparade reservat och observationer, och en promenad som var igång när appen stängdes. */
  async init(lang: Profile["lang"]): Promise<void> {
    const repo = this.d.repo;
    if (!repo) { this.set({ stage: "idle" }); return; }
    const profile = await repo.ensureProfile(lang, this.now());
    await this.loadProfile(profile);
  }

  /** Läser in en profils data (reservat, observationer, inflyttade, en pausad promenad). */
  private async loadProfile(profile: Profile): Promise<void> {
    const repo = this.d.repo!;
    this.engine = null; this.track = []; this.fieldLog = null; this.addedThisWalkM2 = 0;
    const profiles = (await repo.profiles()).sort((a, b) => a.createdAt - b.createdAt);
    const [reserves, observations, walks, residents] = await Promise.all([repo.reserves(profile.id), repo.observations(profile.id), repo.walks(profile.id), repo.residents(profile.id)]);
    const active = walks.find((w) => w.endedAt === null) ?? null;
    this.observations = observations;
    this.residents = residents;
    const patch: Partial<WalkView> = { profile, profiles, reserves, totalAreaM2: totalAreaM2(reserves), walkedM: endedWalksM(walks), collection: collectionFrom(observations), secretHere: residents.some((r) => isSecret(r.species)), residents: this.residentViews(), sightings: [], trails: [], animals: [], lastClosure: null, levelInfo: null };
    if (active) {
      this.track = await repo.track(profile.id, active.id);
      this.savedChunks = Math.ceil(this.track.length / CHUNK_POINTS);
      const snap = await repo.snapshot(profile.id, active.id);
      const saved = await loadLog(repo.db, active.id).catch(() => undefined);
      this.fieldLog = saved ? FieldLog.fromData(saved) : new FieldLog(active.id, this.now(), this.d.build ?? "dev", this.d.userAgent, this.d.standalone);
      if (snap) { this.addedThisWalkM2 = snap.addedThisWalkM2; this.engine = new WorldEngine(snap.engine, emptyEnv); this.syncProfileWorld(reserves); }
      this.set({ ...patch, stage: "paused", walk: active });
      this.set({ ...this.trackView(), lastActiveAtMs: this.track[this.track.length - 1]?.tMs ?? active.startedAt });
      this.log("restore", { walk: active.id, points: this.track.length, snapshot: !!snap });
      return;
    }
    this.set({ ...patch, stage: "idle", walk: null, track: [], trackMap: { solid: [], bridged: [] }, lastActiveAtMs: null });
  }

  // ---------- profiler (spec: flera lokala profiler per telefon) ----------
  /**
   * Pausa en pågående promenad: sensorerna stängs och läget sparas (ögonblicksbild, spår, fältlogg). Promenaden ligger kvar som aktiv för
   * profilen och återupptas därifrån (samma väg som efter en omstart av appen).
   */
  async pause(): Promise<void> {
    if (this.view.stage !== "walking") return;
    this.stopSensors();
    this.setAmbience("none");
    this.sound.reset();
    await this.releaseWakeLock();
    await this.saveSnapshot();
    const w = this.view.walk, repo = this.d.repo;
    if (w && repo) await repo.saveWalk({ ...w, trackPoints: this.track.length });
    if (this.fieldLog && repo) await this.fieldLog.save(repo.db).catch(() => undefined);
    this.log("walk_pause", { walk: w?.id });
    this.set({ stage: "paused", animals: [], photoTarget: null });
  }
  private canChangeProfile() { return !!this.d.repo; }
  /** Byt profil. En pågående promenad pausas och sparas först; den fortsätter när man byter tillbaka. */
  async switchProfile(id: string): Promise<boolean> {
    const repo = this.d.repo;
    if (!repo || !this.canChangeProfile()) return false;
    if (id === this.view.profile?.id) return true;
    await this.pause();
    const p = (await repo.profiles()).find((x) => x.id === id);
    if (!p) return false;
    await repo.setActiveProfile(id);
    await this.loadProfile(p);
    this.log("profile_switch", { id });
    return true;
  }
  async createProfile(name: string, kind: Profile["kind"], lang: Profile["lang"]): Promise<Profile | null> {
    const repo = this.d.repo;
    if (!repo || !this.canChangeProfile()) return null;
    // Skapas bara (Per): vem som spelar väljs separat (startsidans profilväljare), så den aktiva profilen och en promenad påverkas inte.
    const p = await repo.createProfile(name, kind, lang, this.now());
    this.set({ profiles: (await repo.profiles()).sort((a, b) => a.createdAt - b.createdAt) });
    this.log("profile_create", { id: p.id });
    return p;
  }
  /**
   * Testläge (fältsidan): en egen testprofil med ett kvadratiskt reservat på högsta nivån (lite över gränsen) runt `center`, och byter till den.
   * Spelarens riktiga profil rörs inte. Inflyttningen sker sedan som vanligt under nästa promenad, med samma regler för hemmet.
   */
  async createTopLevelTestProfile(name: string, center: LatLon): Promise<Profile | null> {
    const repo = this.d.repo;
    if (!repo || !this.canChangeProfile()) return null;
    const p = await this.createProfile(name, "adult", this.view.profile?.lang ?? "sv");
    if (!p) return null;
    const h = Math.sqrt(SECRET_RESERVE_M2 * 1.02) / 2, now = this.now();
    const ring = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => { const q = fromLocal(center, { x, y }); return [q.lon, q.lat] as [number, number]; });
    await repo.replaceReserves(p.id, [{ id: `testmax-${now.toString(36)}`, rings: [ring], areaM2: (2 * h) ** 2, createdAt: now, updatedAt: now }]);
    await this.switchProfile(p.id);
    this.log("test_top_level_profile", { id: p.id });
    return p;
  }
  /** Ändra en profil (den aktiva om `id` saknas). */
  async updateProfile(patch: Partial<Pick<Profile, "name" | "kind" | "lang">>, id?: string): Promise<void> {
    const repo = this.d.repo, p = id ? this.view.profiles.find((x) => x.id === id) : this.view.profile;
    if (!repo || !p) return;
    const np = { ...p, ...patch };
    await repo.saveProfile(np);
    this.set({ profile: this.view.profile?.id === np.id ? np : this.view.profile, profiles: this.view.profiles.map((x) => (x.id === np.id ? np : x)) });
  }
  async deleteProfile(id: string): Promise<boolean> {
    const repo = this.d.repo;
    if (!repo || !this.canChangeProfile() || this.view.profiles.length <= 1) return false;
    const wasActive = id === this.view.profile?.id;
    if (wasActive) await this.pause();
    await repo.deleteProfile(id);
    // En annan profil raderas: den aktiva (och en pågående promenad) påverkas inte.
    if (!wasActive) { this.set({ profiles: (await repo.profiles()).sort((a, b) => a.createdAt - b.createdAt) }); return true; }
    const next = await repo.ensureProfile(this.view.profile?.lang ?? "sv", this.now());
    await repo.setActiveProfile(next.id);
    await this.loadProfile(next);
    return true;
  }

  /** Starta en ny promenad (eller fortsätt en pausad). Anropas från ett klick (iOS: rörelsesensorn kräver en gest). */
  async start(): Promise<void> {
    const motion = this.d.motion ? await this.d.motion.requestPermission().catch(() => "denied" as const) : "unsupported";
    this.log("motion_permission", { status: motion });
    if (this.d.persist) void this.d.persist().then((ok) => this.log("storage_persist", { granted: ok }), () => this.log("storage_persist", { granted: false }));
    const repo = this.d.repo, profile = this.view.profile;
    let walk = this.view.walk;
    if (!walk) {
      walk = { id: this.id(), profileId: profile?.id ?? "p1", startedAt: this.now(), endedAt: null, distanceM: 0, trackPoints: 0, photos: 0, points: 0, addedM2: 0 }; // points: platshållare så att en äldre version som återupptar promenaden inte räknar fram NaN; läses aldrig
      this.track = []; this.savedChunks = 0; this.addedThisWalkM2 = 0;
      this.engine = new WorldEngine(newEngineState(this.now()), emptyEnv);
      this.fieldLog = new FieldLog(walk.id, this.now(), this.d.build ?? "dev", this.d.userAgent, this.d.standalone);
      await repo?.saveWalk(walk);
      this.log("walk_start", { walk: walk.id });
    } else this.log("walk_resume", { walk: walk.id });
    this.engine ??= new WorldEngine(newEngineState(this.now()), emptyEnv);
    this.syncProfileWorld();
    this.obsKm = Math.floor(this.engine.s.metersWalked / OBSERVATION.everyM);
    this.set({ stage: "walking", walk });
    this.set(this.trackView());
    this.startSensors(motion === "granted");
    void this.acquireWakeLock();
  }

  async end(): Promise<WalkSummary | null> {
    let summary: WalkSummary | null = null;
    const speciesBefore = new Set(this.observations.filter((o) => o.walkId !== this.view.walk?.id && o.stars > 0).map((o) => o.species));
    this.stopSensors();
    this.setAmbience("none");
    this.sound.reset();
    await this.releaseWakeLock();
    const w = this.view.walk, repo = this.d.repo, p = this.view.profile;
    if (w && repo && p) {
      await this.recomputeReserves(true);
      this.fieldLog?.summarize({ distanceM: Math.round(w.distanceM), trackPoints: this.track.length, addedM2: Math.round(this.addedThisWalkM2), durationS: Math.round((this.now() - w.startedAt) / 1000) });
      if (this.fieldLog) await this.fieldLog.save(repo.db).catch(() => undefined);
      const done = { ...w, endedAt: this.now(), trackPoints: this.track.length };
      await repo.saveWalk(done);
      await repo.deleteSnapshot(p.id, w.id);
      this.log("walk_end", { walk: w.id, trackPoints: this.track.length, addedM2: Math.round(this.addedThisWalkM2) });
      const mine = this.observations.filter((o) => o.walkId === w.id && o.stars > 0);
      summary = { distanceM: w.distanceM, durationS: Math.max(0, Math.round((done.endedAt - w.startedAt) / 1000)), photos: w.photos, addedM2: Math.max(this.addedThisWalkM2, w.addedM2 ?? 0), newSpecies: new Set(mine.map((o) => o.species).filter((x) => !speciesBefore.has(x))).size, totalWalkedM: this.view.walkedM + w.distanceM };
    }
    this.engine = null;
    this.fieldLog = null;
    this.track = [];
    this.set({ stage: "idle", walk: null, walkedM: summary ? summary.totalWalkedM : this.view.walkedM, track: [], trackMap: { solid: [], bridged: [] }, lastActiveAtMs: null, animals: [], photoTarget: null, lastClosure: null });
    return summary;
  }

  /** Rörelsesensorn efter en återupptagen promenad (iOS kräver en användargest): anropas vid första trycket på kartan. */
  async enableMotion(): Promise<void> {
    if (this.steps || !this.d.motion || this.view.stage !== "walking") return;
    const r = await this.d.motion.requestPermission().catch(() => "denied" as const);
    if (r === "granted" && !this.steps) { this.steps = new StepDetector(); this.d.motion.start((m, t) => this.steps?.push(m, t)); }
  }

  // ---------- sensorer ----------
  private startSensors(motion: boolean) {
    if (motion && this.d.motion) { this.steps = new StepDetector(); this.d.motion.start((m, t) => this.steps?.push(m, t)); }
    this.provider.start((e) => this.onGps(e));
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }
  private stopSensors() {
    this.provider.stop();
    this.d.motion?.stop();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** document.visibilitychange: allt som drar batteri vilar när sidan är dold. Motorn räknar ikapp vid återkomst. */
  onVisibility(hidden: boolean): void {
    this.hidden = hidden;
    if (this.view.stage !== "walking") return;
    if (hidden) {
      this.setAmbience("none");
      this.stopSensors();
      void this.saveSnapshot();
      void this.releaseWakeLock();
      this.log("hidden");
    } else {
      this.startSensors(!!this.steps);
      void this.acquireWakeLock();
      this.log("visible");
    }
  }

  onPageHide(): void { void this.saveSnapshot(); }

  private async acquireWakeLock() {
    if (this.lock || !this.d.wakeLock || this.hidden) return;
    try { this.lock = await this.d.wakeLock.request(); this.log("wakelock", { ok: !!this.lock }); } catch (e) { this.lock = null; this.log("wakelock", { ok: false, error: String(e) }); }
  }
  private async releaseWakeLock() {
    const l = this.lock; this.lock = null;
    try { await l?.release(); } catch { /* redan släppt */ }
  }

  /** För e2e och simulering: byt klocka (simulerad tid). */
  useClock(now: () => number): void { this.nowFn = now; }

  /** För e2e och simulering: mata en GPS-händelse direkt (samma väg som riktig GPS). */
  injectGps(e: GpsEvent): void { this.onGps(e); }

  private onGps(e: GpsEvent) {
    if (e.type === "error") { if (this.fieldLog) this.fieldLog.data.gps.errors++; this.set({ gpsError: e.code, quality: this.filter.qualityAt(this.now()) }); this.log("gps_error", { code: e.code }); return; }
    const out = this.filter.push(e.fix, e.receivedAtMs);
    this.fieldLog?.fix(e.receivedAtMs, out.verdict === "accepted" || out.verdict === "reacquired", out.verdict === "jump", e.fix.accuracyM);
    if (out.verdict === "reacquired") this.heading.rebase();
    if (out.verdict === "jump") this.log("gps_jump", { acc: e.fix.accuracyM });
    const pos = out.position;
    if (pos && (out.verdict === "accepted" || out.verdict === "reacquired")) {
      this.speed.push(pos, e.fix.timestampMs, e.fix.speedMps);
      this.heading.update({ pos, accuracyM: e.fix.accuracyM, gpsHeadingDeg: e.fix.headingDeg, gpsSpeedMps: e.fix.speedMps, tMs: e.fix.timestampMs });
      if (canTrack(out.quality)) this.appendTrack({ lat: pos.lat, lon: pos.lon, tMs: e.fix.timestampMs, accuracyM: e.fix.accuracyM });
    }
    this.set({ pos, accuracyM: e.fix.accuracyM, quality: out.quality, headingDeg: this.heading.heading, gpsError: null });
    this.tick(e.receivedAtMs);
  }

  private appendTrack(p: TrackPoint) {
    const last = this.track[this.track.length - 1];
    if (last && haversineM(last, p) < TRACK_MIN_STEP_M) return;
    // Ett glapp som inte fylls i (för långt eller för fort, t.ex. bil): spåret fortsätter härifrån.
    if (last) {
      const d = haversineM(last, p), dt = (p.tMs - last.tMs) / 1000;
      if (d >= DEFAULT_RESERVE_OPTIONS.bridgeGapM && !bridgeable(d, dt, DEFAULT_RESERVE_OPTIONS)) {
        this.notify("walk.trackGap", { km: (d / 1000).toLocaleString("sv-SE", { maximumFractionDigits: 1 }) });
        this.log("track_gap", { m: Math.round(d), s: Math.round(dt) });
      }
    }
    this.track.push(p);
    if (!this.trackDirtySince) this.trackDirtySince = this.now();
    const w = this.view.walk, repo = this.d.repo;
    if (w && repo) {
      const seq = Math.floor((this.track.length - 1) / CHUNK_POINTS);
      void repo.saveChunk(w.profileId, w.id, seq, this.track.slice(seq * CHUNK_POINTS, seq * CHUNK_POINTS + CHUNK_POINTS));
      this.savedChunks = Math.max(this.savedChunks, seq + 1);
      if (last) w.distanceM += haversineM(last, p);
    }
    this.set(this.trackView());
  }

  // ---------- motor, reservat, ögonblicksbild ----------
  private tick(tMs = this.now()) {
    if (this.view.stage !== "walking" || !this.engine) return;
    const pos = this.view.pos;
    const tempo = currentTempo(this.steps, tMs, this.speed.speedAt(tMs));
    if (pos && (!this.envCenter || haversineM(pos, this.envCenter) > ENV_RELOAD_M)) void this.loadEnv(pos);
    let events: EngineEvent[] = [];
    if (this.env) events = this.engine.step({ tMs, pos, tempo: tempo.tempo, tempoFromMotion: tempo.source === "motion", posOk: pos !== null && this.view.quality !== "poor" && this.view.quality !== "unavailable" });
    for (const ev of events) this.log(`animal_${ev.type}`, ev as unknown as Record<string, unknown>);
    if (pos && this.env) this.maybeObservation(pos, tMs);
    if (pos && this.env) void this.maybeSecret(pos, tMs);
    if (this.d.onSound || this.d.onAmbience) {
      const heard = this.engine.s.active.map((a) => ({ id: a.id, species: a.species, pos: a.pos, gone: a.state === "gone" }));
      const night = pos ? dayPhase(tMs, pos.lat, pos.lon) === "night" : false;
      for (const c of this.sound.update({ tMs, player: pos, headingDeg: this.heading.heading, animals: heard, events, ambience: this.ambience, night })) this.playSound(c);
      if (pos && this.env) this.setAmbience(ambienceFor(this.env.habitat(pos), this.env.waterDistM(pos, 61, 2000)));
    }
    const fishing = pos && this.env ? roundFishing(fishingAt(this.env, pos)) : null;
    if (JSON.stringify(fishing) !== JSON.stringify(this.view.fishing)) this.set({ fishing });
    const inRes = pos ? this.engine.levels.reserveAt(pos) : null;
    const levelInfo = inRes ? { id: inRes.id, level: levelForArea(inRes.areaM2), areaM2: inRes.areaM2, toNextM2: toNextLevelM2(inRes.areaM2) } : null;
    if (JSON.stringify(levelInfo) !== JSON.stringify(this.view.levelInfo)) this.set({ levelInfo });
    if (events.some((e) => e.type === "appear" || e.type === "flee")) this.saveLog();
    const animals: AnimalView[] = this.engine.visible(pos).map((a) => ({ id: a.id, species: a.species, ...(a.variant ? { variant: a.variant } : {}), lat: a.pos.lat, lon: a.pos.lon, state: a.state, headingDeg: a.headingDeg, distM: pos ? haversineM(pos, a.pos) : Infinity, ...(this.isCaught(a) ? { caught: true } : {}), ...(this.residents.some((r) => r.id === a.id) ? { resident: true } : {}), ...this.nameOf(a.id) }));
    // Kameran kan användas inom PHOTO.rangeM från djuret (Per, 2026-12-04: inte längre stå still). Ett djur på väg bort efter ett foto räknas inte.
    // Varje art har sitt fotoavstånd (photoRange): mammuten 100 m, övriga 20 m. Ett ofotat vanligt djur inom räckhåll går före mammuten.
    const target = pickPhotoTarget(animals.filter((a) => a.state !== "flee" && a.state !== "gone" && a.state !== "leave" && a.distM <= photoRange(a.species).rangeM));
    const ready = gpsPhotoOk(this.view.quality);
    const photoTarget: WalkView["photoTarget"] = target ? { id: target.id, ready, why: ready ? null : "gps" } : null;
    this.set({ tempo: tempo.tempo, tempoSource: tempo.source, animals, photoTarget, trails: this.engine.trails(pos) });
    if (this.trackDirtySince && tMs - this.lastReserveMs >= RESERVE_EVERY_MS) void this.recomputeReserves();
    if (tMs - this.lastSnapMs >= SNAPSHOT_EVERY_MS) void this.saveSnapshot();
  }

  private async loadEnv(center: LatLon) {
    if (this.envLoading) return;
    this.envLoading = true;
    this.set({ env: "loading" });
    try {
      const env = await this.d.loadEnv(center, ENV_RADIUS_M);
      if (env) {
        this.env = env; this.envCenter = center; this.engine?.setEnvironment(env); this.set({ env: "ok" }); this.log("env_loaded", { objects: env.size });
        const pc = this.pendingClosure;
        this.pendingClosure = null;
        if (pc) await this.afterClosure(pc.before, this.view.reserves, pc.pieces);
      }
      else { this.envCenter = center; this.set({ env: "missing" }); this.log("env_missing"); }
    } finally { this.envLoading = false; }
  }

  private obsKm = 0;
  /** Observationer: efter varje 1,5 km gången sträcka, med en chans (deterministisk), en sällsynt art annonseras i närheten. */
  private maybeObservation(pos: LatLon, tMs: number) {
    const km = Math.floor((this.engine?.s.metersWalked ?? 0) / OBSERVATION.everyM);
    if (km <= this.obsKm || !this.engine || !this.env) return;
    this.obsKm = km;
    const c = planObservation(this.env, pos, this.view.profile?.id ?? "p1", tMs, km);
    if (!c) return;
    this.engine.addObservation(c, tMs + OBSERVATION.durationMs);
    const dist = haversineM(pos, c.home);
    this.set({ sightings: [...this.view.sightings.filter((x) => x.untilMs > tMs), { id: c.id, species: c.species, lat: c.home.lat, lon: c.home.lon, untilMs: tMs + OBSERVATION.durationMs }] });
    this.notify("walk.observation", { species: c.species, dir: compassPoint(bearingDeg(pos, c.home)), m: Math.round(dist / 50) * 50 });
    this.log("observation", { id: c.id, species: c.species, distM: Math.round(dist) });
  }

  /**
   * Mammuten (MAMMOTH) flyttar in när spelaren går i ett reservat som är minst SECRET_RESERVE_M2 (500 ha): under promenaden när gränsen nås, eller vid nästa
   * promenad där om reservatet redan var så stort. En per spelare; sparas med övriga inflyttade djur (omstart, export, import). Hittas ingen
   * plats görs ett nytt försök efter MAMMOTH.retryMs. Meddelandet nämner inte arten (walk.movedIn och walk.levelSpecies gör det).
   */
  private secretTryMs = -Infinity;
  /** Kartutsnitt (mitt) där ingen bra plats fanns; efter två nöjer vi oss med naturplatsen längst från hus, eller en park. */
  private secretTriedAt: LatLon[] = [];
  /** "Något enormt är på väg …" är visat (en gång per promenad). */
  private secretOnWay = false;
  private async maybeSecret(pos: LatLon, tMs: number) {
    const p = this.view.profile, env = this.env, engine = this.engine;
    if (!p || !env || !engine || this.residents.some((r) => isSecret(r.species)) || tMs - this.secretTryMs < MAMMOTH.retryMs) return;
    const res = this.view.reserves.filter((r) => r.areaM2 >= SECRET_RESERVE_M2).find((r) => engine.levels.nearReserve(pos, r.id, MAMMOTH.presenceM));
    if (!res) return;
    this.secretTryMs = tMs;
    const rings = res.rings.map((ring) => ring.map(([lon, lat]) => ({ lat, lon })));
    // Bara kartan närmast spelaren är inläst: pröva bara platser inom den, med marginal för stigen och husen runt platsen.
    const c = this.envCenter, covered = (q: LatLon) => !!c && haversineM(q, c) <= ENV_RADIUS_M - MAMMOTH.buildingM;
    const pick = chooseSecretHome(env, rings, pos, hash32(p.id, "secret", Math.floor(tMs / 1000)), covered);
    // Ingen naturplats i den inlästa kartan (eller bara nära hus/i park): vänta och försök igen när spelaren rör sig. Hellre vänta än
    // placera den i bebyggelse; bättre platser prövas tills spelaren har gått en bit (ett nytt kartutsnitt).
    const settle = pick && (pick.tier === 1 || this.secretTriedAt.length >= 2);
    if (!pick || !settle) {
      if (c && !this.secretTriedAt.some((q) => haversineM(q, c) < ENV_RELOAD_M / 2)) this.secretTriedAt.push(c);
      if (!this.secretOnWay) { this.secretOnWay = true; this.notify("walk.secretOnWay", {}); }
      this.log("secret_retry", { reserveId: res.id, tier: pick?.tier ?? null });
      return;
    }
    const home = pick.home;
    const r: Resident = { id: `x${hash32(p.id, "secret").toString(36)}`, species: "mammoth", home, reserveId: res.id, since: tMs, reason: "secret" };
    this.residents = [...this.residents, r];
    this.syncProfileWorld(this.view.reserves);
    this.set({ secretHere: true, residents: this.residentViews() });
    this.notify("walk.secretMovedIn", {});
    this.log("secret_moved_in", { reserveId: res.id, distM: Math.round(haversineM(pos, home)) });
    await this.d.repo?.saveResidents(p.id, this.residents);
  }

  /**
   * Efter att en slinga slutits (spec: Direkt återkoppling och Reservatsnivåer): en individ flyttar in i den nya ytan med ett garanterat möte,
   * och ett reservat som når nivå 2 eller 3 får en sällsynt respektive mycket sällsynt invånare om miljön passar.
   */
  private pendingClosure: { before: Reserve[]; after: Reserve[]; pieces: [number, number][][][] } | null = null;
  private async afterClosure(before: Reserve[], after: Reserve[], pieces: [number, number][][][]) {
    const env = this.env, p = this.view.profile, pos = this.view.pos;
    // Terrängen är inte inläst än: inflyttningen görs när den är det.
    if (!env) { this.pendingClosure = { before, after, pieces: [...(this.pendingClosure?.pieces ?? []), ...pieces] }; return; }
    if (!p || !this.engine) return;
    const t = this.now();
    const levels = new LevelIndex(after);
    const added: Resident[] = [];
    const piece = [...pieces].sort((a, b) => areaOf(b) - areaOf(a))[0];
    if (piece) {
      const rings = piece.map((r) => r.map(([lon, lat]) => ({ lat, lon })));
      const seed = hash32(p.id, "movein", this.closureSeq, Math.floor(t / 1000));
      const probe = rings[0][0];
      const pick = chooseResident(env, rings, seed, t, levels.levelAt(probe), undefined, pos ? { p: pos, m: 30 } : undefined);
      if (pick) {
        const res: Resident = { id: `m${seed.toString(36)}`, species: pick.species, ...(pick.variant ? { variant: pick.variant } : {}), home: pick.home, reserveId: levels.reserveAt(pick.home)?.id ?? "", since: t, reason: "moved_in" };
        added.push(res);
        this.residents = [...this.residents, res];
        this.syncProfileWorld(after);
        const ev = this.engine.forceAppear(residentCandidate(res, windowOf(t)), t, pos, "moved_in");
        this.log("animal_appear", ev as unknown as Record<string, unknown>);
        // En art som inte är fotograferad nämns inte vid namn, bara storleken, som i Mina reservat (Per 2026-12-30).
        if (this.knownSpecies().has(res.species)) this.notify("walk.movedIn", { species: res.species });
        else this.notify("walk.movedInUnknown", { size: sizeOf(res.species) });
      }
    }
    // Nya nivåer: jämför varje reservat med den högsta nivån bland de reservat det består av.
    const oldLevel = (id: string) => Math.max(0, ...before.filter((x) => x.id === id).map((x) => levelForArea(x.areaM2)));
    for (const r of after) {
      const was = oldLevel(r.id), now = levelForArea(r.areaM2);
      if (now <= was) continue;
      this.log("reserve_level", { id: r.id, from: was, to: now, areaM2: Math.round(r.areaM2) });
      if (now < 2) { this.notify("walk.levelUp", { level: now }); continue; }
      // Högsta nivån: bara mammuten flyttar in (maybeSecret, med eget meddelande), inget extra sällsynt djur och inget walk.levelSpecies.
      if (now >= MAX_LEVEL) { if (this.residents.some((x) => isSecret(x.species))) this.notify("walk.levelUp", { level: now }); continue; }
      const rings = r.rings.map((ring) => ring.map(([lon, lat]) => ({ lat, lon })));
      // Nivå 5 och 6 har egna guldarter (Per 2026-12-28): den nivå som nås ger en av sina. Nivå 2–4 ger ett
      // silverdjur (älg, kronhjort, ren eller havsörn); med bara klassen sällsynt var det havsörnen, som kräver stort vatten.
      const only = now >= 5 ? (id: SpeciesId) => SPECIES[id].needs?.minLevel === now : ["uncommon" as const, "rare" as const];
      const pick = chooseResident(env, rings, hash32(p.id, "level", r.id, now), t, now, only);
      if (pick) {
        const res: Resident = { id: `l${hash32(p.id, r.id, now).toString(36)}`, species: pick.species, home: pick.home, reserveId: r.id, since: t, reason: `level${now as 2 | 3 | 4 | 5 | 6}` };
        added.push(res);
        this.residents = [...this.residents, res];
        if (this.knownSpecies().has(res.species)) this.notify("walk.levelSpecies", { species: res.species, level: now });
        else this.notify("walk.levelUnknown", { size: sizeOf(res.species), level: now });
      } else this.notify("walk.levelUp", { level: now });
    }
    if (added.length) {
      this.syncProfileWorld(after);
      this.set({ residents: this.residentViews() });
      await this.d.repo?.saveResidents(p.id, this.residents);
    }
  }

  private reserveBusy = false;
  private async recomputeReserves(force = false) {
    if (this.reserveBusy || (!force && !this.trackDirtySince)) return;
    this.lastReserveMs = this.now();
    this.trackDirtySince = 0;
    if (this.track.length < 3) return;
    this.reserveBusy = true;
    try {
      const t0 = performance.now();
      const r = computeReserves(clipper2Ts, { track: this.track, existing: this.view.reserves, nowMs: this.now(), newId: () => `r${this.id()}`, options: { addedThisWalkM2: this.addedThisWalkM2 } });
      const ms = Math.round(performance.now() - t0);
      if (r.capped.length) this.log("reserve_capped", { areasM2: r.capped.map(Math.round) });
      if (r.addedM2 <= 0) return;
      this.addedThisWalkM2 += r.addedM2;
      const w = this.view.walk;
      if (w) w.addedM2 = this.addedThisWalkM2;
      // Läget uppdateras innan något sparas, så att nästa beräkning alltid utgår från de nya reservaten.
      const before = this.view.reserves;
      this.syncProfileWorld(r.reserves);
      // Fickor och fyllda hål under 0,1 ha läggs till i tysthet: inget ljud, ingen ruta och inget nytt djur (Per 2026-12-30), annars kunde
      // man sicksacka längs gränsen och få ett djur varje gång.
      const loud = r.newPieces.length > 0;
      this.set({ reserves: r.reserves, totalAreaM2: totalAreaM2(r.reserves), ...(loud ? { lastClosure: { id: ++this.closureSeq, ha: r.addedM2 / 10_000, kind: r.grown.length ? "grew" : "new", pieces: r.newPieces, atMs: this.now() } } : {}) });
      if (loud) this.playSound({ kind: "chime", pan: 0, gain: 0.6 });
      this.log("reserve_closed", { addedM2: Math.round(r.addedM2), created: r.created, grown: r.grown, merged: r.merged, ms, breaks: r.breaks.length });
      await this.afterClosure(before, r.reserves, r.newPieces);
      this.saveLog();
      const p = this.view.profile;
      if (p) await this.d.repo?.replaceReserves(p.id, r.reserves);
      if (w) await this.d.repo?.saveWalk(w);
    } finally {
      this.reserveBusy = false;
    }
  }

  private async saveSnapshot() {
    const w = this.view.walk, p = this.view.profile;
    if (!w || !p || !this.engine || !this.d.repo) return;
    this.lastSnapMs = this.now();
    await this.d.repo.saveSnapshot(p.id, { walkId: w.id, savedAt: this.now(), engine: this.engine.s, addedThisWalkM2: this.addedThisWalkM2 });
    await this.d.repo.saveWalk({ ...w, trackPoints: this.track.length });
    if (this.fieldLog) await this.fieldLog.save(this.d.repo.db).catch(() => undefined);
  }

  // ---------- foto ----------
  /** Kameran för ett djur: bäring, avstånd och tillstånd just nu. */
  cameraTarget(animalId: string): { bearingDeg: number; distM: number; headingDeg: number; species: SpeciesId; variant?: string; state: Animal["state"] } | null {
    const a = this.engine?.s.active.find((x) => x.id === animalId), pos = this.view.pos;
    if (!a || !pos) return null;
    return { bearingDeg: bearingDeg(pos, a.pos), distM: haversineM(pos, a.pos), headingDeg: a.headingDeg, species: a.species, ...(a.variant ? { variant: a.variant } : {}), state: a.state };
  }

  /** Kameran öppnas för ett djur (ny kamerasession för lätena i kameran). */
  cameraOpened(): void { this.sound.cameraOpened(); }

  /** Djuret i kameran kan låta (plan fas 3, 1C): anpassat efter art och situation, se SoundDirector.cameraCall. */
  cameraCall(animalId: string, inFrameMs: number, quiet = false): void {
    const a = this.engine?.s.active.find((x) => x.id === animalId);
    if (!a || !this.d.onSound) return;
    const c = this.sound.cameraCall({ tMs: this.now(), id: a.id, species: a.species, state: a.state, inFrameMs, quiet });
    if (c) this.playSound(c);
  }

  /** Djurets namn, om det är ett inflyttat djur som spelaren har namngett. */
  private nameOf(id: string): { name?: string } { const name = cleanPetName(this.residents.find((r) => r.id === id)?.name); return name ? { name } : {}; }

  /** Individen är redan fotograferad av profilen (ett foto där den kom med i bild). */
  private isCaught(a: { id: string; species: SpeciesId }): boolean { const k = individualKey({ species: a.species, animalId: a.id }); return this.observations.some((o) => o.stars > 0 && individualKey(o) === k); }

  /** Ett taget foto: sparat foto och, om djuret kom med i bild, en observation (individen är fotograferad, kanske en ny art). */
  /**
   * `onRated` anropas så fort fotot är bedömt, innan det sparas: fotoögonblicket kan visa artens namn direkt, oberoende av hur lång tid
   * sparandet tar (plan fas 3, komplettering inför fälttest 3).
   */
  async photo(animalId: string, shot: { blob: Blob; width: number; height: number; placement: Placement }, onRated?: (r: PhotoPreview) => void): Promise<PhotoResult | null> {
    const a = this.engine?.s.active.find((x) => x.id === animalId), pos = this.view.pos, w = this.view.walk, p = this.view.profile;
    if (!a || !pos || !w || !p) return null;
    const distM = haversineM(pos, a.pos);
    // Stjärnorna för avståndet räknas mot fotoavståndet; ett foto mellan rangeM och stängningsavståndet får lägst avståndspoäng men räknas.
    const rating = ratePhoto({ distM, photoM: photoRange(a.species).rangeM, placement: shot.placement, state: a.state === "alert" ? "alert" : a.state === "flee" ? "flee" : "calm" });
    {
      const inFrame = rating.stars > 0;
      const newVariant = inFrame && !!a.variant && !this.observations.some((o) => o.stars > 0 && o.species === a.species && o.variant === a.variant);
      onRated?.({ inFrame, newSpecies: inFrame && discoveryFor(this.observations, a.species, a.id) === "species", newVariant, species: a.species });
    }
    const photoId = `ph${this.id()}`;
    await this.d.repo?.savePhoto({ id: photoId, profileId: p.id, createdAt: this.now(), blob: shot.blob, width: shot.width, height: shot.height, meta: { animalId, species: a.species, stars: rating.stars } });
    w.photos++;
    let observation: Observation | null = null;
    const prior = discoveryFor(this.observations, a.species, a.id);
    const inFrame = rating.stars > 0;
    // Första fotot av den här varianten (fotoögonblicket, plan fas 3, 1E).
    const newVariant = inFrame && !!a.variant && !this.observations.some((o) => o.stars > 0 && o.species === a.species && o.variant === a.variant);
    if (inFrame) {
      observation = { id: `o${this.id()}`, profileId: p.id, walkId: w.id, animalId: a.id, species: a.species, ...(a.variant ? { variant: a.variant } : {}), photoId, stars: rating.stars as 1 | 2 | 3, distM: Math.round(distM), tMs: this.now(), lat: a.pos.lat, lon: a.pos.lon };
      this.observations.push(observation);
      await this.d.repo?.addObservation(observation);
    }
    await this.d.repo?.saveWalk(w);
    const collection = collectionFrom(this.observations);
    this.set({ collection, walk: { ...w }, residents: this.residentViews() });
    const discovery: Discovery | null = inFrame ? prior : null;
    const newSpecies = discovery === "species";
    const speciesIndividuals = individualsOf(this.observations, a.species);
    // Fotograferat: djuret går iväg och tonar bort (Per), så att det inte står kvar på samma plats.
    if (inFrame && this.engine?.leave(a.id, pos, this.now())) this.log("animal_leave", { id: a.id });
    this.log("photo_rated", { animalId, species: a.species, inFrame, distM: Math.round(distM), newSpecies, discovery, speciesIndividuals });
    this.saveLog();
    return { inFrame, rating, newSpecies, discovery, speciesIndividuals, species: a.species, ...(a.variant ? { variant: a.variant } : {}), ...(newVariant ? { newVariant } : {}), photoId, observation, ...this.nameOf(a.id) };
  }

  /** Fisken som nappar vid fiskeplatsen (fiske steg 3): efter vattnet och reservatsnivån där spelaren står (regnbågsöringen kräver nivå 5). */
  pickFish(spot: Pick<FishingSpot, "tier" | "water">, rand: () => number = Math.random): SpeciesId {
    const pos = this.view.pos, res = pos ? this.engine?.levels.reserveAt(pos) : null;
    return pickFish(spot, res ? levelForArea(res.areaM2) : 0, rand);
  }

  /**
   * En fångad fisk (fångst och släpp): fångstbilden sparas som ett foto och fisken som en observation, så att den räknas i samlingen som
   * de andra djuren. Varje fångst är en ny individ (fisken släpps tillbaka och känns inte igen).
   */
  /**
   * Sparar en fisk som kommit i land: fångstbilden och en observation med vikten. Anropas en gång per fångst. Svaret säger vad fångsten
   * betydde för samlingen och för artens personbästa (räknat före fångsten, ur de sparade fångsterna).
   */
  async recordCatch(species: SpeciesId, shot: { blob: Blob; width: number; height: number }, distM: number, weightG?: number): Promise<{ discovery: Discovery; speciesIndividuals: number; record?: CatchRecordOutcome } | null> {
    const pos = this.view.pos, w = this.view.walk, p = this.view.profile;
    if (!pos || !w || !p) return null;
    const photoId = `ph${this.id()}`, animalId = `fish${this.id()}`;
    const discovery = discoveryFor(this.observations, species, animalId);
    const g = weightG != null && Number.isFinite(weightG) ? Math.round(weightG) : undefined;
    const record = g != null ? recordOutcome(fishRecords(this.observations)[species], g) : undefined;
    await this.d.repo?.savePhoto({ id: photoId, profileId: p.id, createdAt: this.now(), blob: shot.blob, width: shot.width, height: shot.height, meta: { animalId, species, stars: 3 } });
    w.photos++;
    const observation: Observation = { id: `o${this.id()}`, profileId: p.id, walkId: w.id, animalId, species, photoId, stars: 3, distM: Math.round(distM), tMs: this.now(), lat: pos.lat, lon: pos.lon, ...(g != null ? { weightG: g } : {}) };
    this.observations.push(observation);
    await this.d.repo?.addObservation(observation);
    await this.d.repo?.saveWalk(w);
    this.set({ collection: collectionFrom(this.observations), walk: { ...w } });
    const speciesIndividuals = individualsOf(this.observations, species);
    this.log("fish_caught", { species, discovery, speciesIndividuals, weightG: g ?? null, record: record?.kind ?? null });
    this.saveLog();
    return { discovery, speciesIndividuals, ...(record ? { record } : {}) };
  }

  /** Artens personbästa ur de sparade fångsterna (fiskevyn visar det i håven innan fångsten sparas). */
  fishRecord(species: SpeciesId): FishRecord | undefined { return fishRecords(this.observations)[species]; }

  /** För fältdiagnostik och e2e. */
  debug() { return { engine: this.engine?.s ?? null, track: this.track.length, env: !!this.env, addedThisWalkM2: this.addedThisWalkM2 }; }
}

/** Fotomålet: en individ som inte är fotograferad går före en tidigare fotograferad (individsamlingen), annars den närmaste. */
/**
 * Kameraknappens mål bland djuren inom sitt fotoavstånd: ett ofotat vanligt djur (närmast först), annars mammuten, annars ett redan fotat
 * vanligt djur (närmast först).
 */
export function pickPhotoTarget<T extends { species: SpeciesId; caught?: boolean; distM: number }>(inRange: T[]): T | null {
  const rank = (a: T) => (isSecret(a.species) ? 1 : a.caught ? 2 : 0);
  let best: T | null = null;
  for (const a of inRange) if (!best || rank(a) < rank(best) || (rank(a) === rank(best) && a.distM < best.distM)) best = a;
  return best;
}

export function betterPhotoTarget(a: { caught?: boolean; distM: number }, cur: { caught?: boolean; distM: number }): boolean {
  if (!!a.caught !== !!cur.caught) return !a.caught;
  return a.distM < cur.distM;
}

const ll = (p: TrackPoint): LatLon => ({ lat: p.lat, lon: p.lon });
/** Ungefärlig yta (grader²) för att välja den största nya biten. */
const areaOf = (rings: [number, number][][]) => { const r = rings[0] ?? []; let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(a) / 2; };

/** Miljö innan tiles har lästs in: allt är spärrat, så inga djur kan dyka upp. */
const emptyEnv: Environment = { habitat: () => "open", blocked: () => true, segmentBlocked: () => true, hazard: () => true, walkableDistM: () => Infinity, waterDistM: () => Infinity, watersNear: () => [], forestWithin: () => false, buildingDistM: () => 0, inUrban: () => true, size: 0 };
