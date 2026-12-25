/**
 * Spelets konfigurerbara startvärden för världen, spawn och beteende (spec: "Alla värden ligger i en konfigurationsfil").
 * En ändring här ändrar världen: världens fingeravtryck (src/tests/fixtures/world-fingerprint.txt) uppdateras i samma PR.
 */
export const WORLD = {
  /** Delas av alla telefoner. Byts bara om världen medvetet ska bli en annan. */
  key: "animal-go-world-v1",
  cellM: 250,
  windowMs: 2 * 60 * 60 * 1000,
  /** Möjliga individer per ruta och tidsfönster (taket per ruta och fönster). Höjt från 3 (fälttest 1) och 6 (fälttest 2): områden tog slut på djur. */
  candidatesPerCell: 10,
  /** Extra möjliga individer per ruta och fönster inom profilens reservatszoner (reservatsdjur). */
  reserveCandidatesPerCell: 3,
  /** Försök per individ att hitta en säker plats i rutan. */
  placeTries: 8,
} as const;

/**
 * Det hemliga diamantdjuret, mammuten (2026-12-24). Flyttar in när ETT reservat når nivå 6 (SECRET_RESERVE_M2 i levels.ts; inte summan).
 * Hemmet väljs i reservatet, helst `homeMinM`–`homeMaxM` från spelaren. Finns alltid när spelaren är i reservatet eller inom `presenceM`
 * från dess kant, utan mötesbudget och utanför taket för antalet djur. Hörs på `soundM` (andra djur 100 m). Hittas ingen plats görs ett
 * nytt försök efter `retryMs`.
 */
export const MAMMOTH = {
  homeMinM: 100, homeMaxM: 250, presenceM: 100, soundM: 400, retryMs: 30_000,
  /** Hemmet (2026-12-24): i naturen, minst `buildingM` från närmaste byggnad och högst `pathM` från en gångbar väg eller stig. */
  buildingM: 100, pathM: 80,
  /** Den går bara så här långt från hemmet, och aldrig närmare en byggnad än `houseM`. */
  roamM: 40, houseM: 25,
} as const;

export const SPAWN = {
  /**
   * Meter gångna per möte. Budgeten växer med 1/meter. Fälttest 1 (barn): för få djur, så ungefär dubbelt så tätt som specens startvärden
   * (natur ~3 min, bebyggelse ~6 min vid ~1,3 m/s).
   */
  metersPerEncounter: { nature: 130, mixed: 170, urban: 240 },
  /** Budgeten växer också med tiden (1 per så här många sekunder) när positionen är bra, så att djur kommer även när man smyger eller står still. */
  secondsPerEncounter: 150,
  /** Budget vid promenadens start: de första djuren kommer direkt. */
  startBudget: 2,
  /** Budgeten sparas inte obegränsat (inga skurar efter en lång sträcka utan djur). */
  maxBudget: 3,
  /** Minsta avstånd från spelaren när ett djur dyker upp, och största (så att det går att hitta). */
  minDistM: 60,
  maxDistM: 220,
  /** Gallring av klumpar: inget nytt djur närmare ett annat aktivt än så här. */
  minSpacingM: 40,
  /** Högst så många aktiva djur samtidigt (fälttest 2: flera djur på kartan samtidigt). */
  maxActive: 6,
  /** Djur längre bort än så här från spelaren tas bort (de lever vidare i världen men följs inte). */
  dropDistM: 500,
  /** Djur hålls inom så här långt från en gångbar linje (spec: Nåbarhet). */
  maxFromWalkM: 60,
  /** Sträckan räknas först när spelaren flyttat sig så här långt (m) från förra punkten: GPS-darr ger ingen budget. */
  budgetStepM: 8,
  /** Gräns för fart (m/s) när sträckan räknas: snabbare (cykel, bil) ger ingen budget. */
  maxBudgetSpeedMps: 3.5,
  /** Sträckan räknas också när stegräknaren säger stilla men GPS-farten är minst så här (stegräknaren missar steg när telefonen hålls stilla). */
  minBudgetSpeedMps: 0.5,
} as const;

export const BEHAVIOR = {
  /** Fast tidssteg (s). */
  stepS: 0.5,
  /** Hur fort oron växer (per s) vid närhet 1 och gångtempo, innan artens flyktbenägenhet. Sänkt efter fälttest 1 (lättare för barn). */
  alarmRate: 0.18,
  alarmDecay: 0.12,
  /** Oro över detta = vaksam; 1 = flyr. */
  alertAt: 0.3,
  /** Tempovikt för hur mycket rörelse oroar. Stillastående oroar knappt (spec: Frys!). */
  tempoAlarm: { still: 0.03, sneak: 0.2, walk: 0.7, run: 2 },
  /** Flykt: sträcka (m) som djuret springer (spec: flyende djur springer inte långt). */
  fleeDistM: [40, 80] as [number, number],
  /** Korta stopp på tomgång (s): djuret står still och betar eller spanar en stund, sedan går det vidare (fälttest 2). */
  idlePauseS: [3, 12] as [number, number],
  /** Tomgång: hur långt en sträcka går (m); farten per art står i GAIT (species.ts). */
  wanderM: [8, 35] as [number, number],
  /** Hur långt bort (m) ett djur syns på kartan, i realtid (fälttest 2: alla aktiva djur syns; de dyker upp högst 220 m bort). */
  visibleM: 400,
  /** Spåren syns inom detta avstånd till djuret, också när djuret syns (så att de inte försvinner när man går mot det). */
  trailM: 350,
  /**
   * Skygghet (Per, fälttest 2026-12-04: två rävar stod still hela tiden, även på nära håll). Kommer spelaren närmare än
   * `comfortFrac` × artens upptäcktsradie (minst `comfortMinM`) går djuret lugnt undan, med `retreatFrac` × artens högsta gångfart
   * (minst `retreatMinMps`). Ett stört djur betar inte längre på samma fläck utan strövar i korta etapper (`roamM`, pauser `roamPauseS`).
   */
  comfortFrac: 0.5,
  comfortMinM: 12,
  /**
   * Högst så här långt (m): alltid innanför fotoavståndet, så att djuret går att fotografera innan det börjar gå undan. 20 m igen sedan
   * fotoavståndet blev 30 m igen (2026-12-25; 15 m medan fotoavståndet var 20 m).
   */
  comfortMaxM: 20,
  retreatFrac: 0.55,
  retreatMinMps: 0.5,
  /** Vaksamt men inte för nära: går undan med `alertWalkFrac` × artens lägsta gångfart (långsammare än man smyger). */
  alertWalkFrac: 1.2,
  /** Spelaren står still nära djuret: oron avtar med denna andel av den vanliga takten (2026-12-05, med fotoavståndet 30 m). */
  stillCalmFrac: 0.5,
  roamM: [5, 18] as [number, number],
  roamPauseS: [2, 7] as [number, number],
  /** Efter ett foto går djuret iväg (så här långt, m) och tonar bort (Per). */
  leaveM: [35, 60] as [number, number],
} as const;

/**
 * Fotografering (Per, 2026-12-04; 30 m från 2026-12-05; 20 m 2026-12-24; 30 m igen 2026-12-25): kameraknappen visas inom `rangeM` från
 * djuret, oavsett om spelaren står still. När kameran väl är öppen är den förlåtande: den stängs först när djuret är längre bort än
 * `rangeM + closeExtraM` (35 m), och fram till dess går det att fota djuret. Samma avstånd för alla arter. Stjärnorna för avståndet räknas mot `rangeM`; bildens
 * skärpa i kameran räknas mot stängningsavståndet, så att bilden inte är som suddigast just där kameraknappen dyker upp.
 */
export const PHOTO = {
  // 30 m igen (Per 2026-12-25): med 20 m hann silverdjuren springa iväg innan man fotat dem. Stängningen vid 35 m som före 2026-12-24.
  rangeM: 30,
  closeExtraM: 5,
} as const;

/**
 * Hur lätta djuren är att fånga, per klass (fälttest 2: "lätta djur måste vara lättare, de exklusiva får vara svåra"). Tillämpas på artdatan
 * (`SPECIES`): `photo` multiplicerar fotoavståndet, `detection` upptäcktsradien och `alarm` hur fort oron växer. Smygandet är borttaget
 * (2026-12-24): alla djur, även sällsynta, ska gå att fota i vanlig gångtakt; sällsynta blir därför lika långsamt oroliga som vanliga
 * (förut 1,6 × fortare) och tål en flykt innan de försvinner. Springer man blir de fortfarande rädda. `flees` är hur många gånger ett springande djur kan fly innan det försvinner (de första gångerna stannar det en bit bort).
 */
export const EASE = {
  common: { photo: 1.5, detection: 0.7, alarm: 0.5, flees: 3 },
  uncommon: { photo: 1.25, detection: 0.85, alarm: 0.75, flees: 2 },
  rare: { photo: 1, detection: 0.7, alarm: 0.4, flees: 2 },
  very_rare: { photo: 1, detection: 0.7, alarm: 0.4, flees: 2 },
  // Mammuten blir aldrig orolig (motorn); värdena används inte.
  legendary: { photo: 1, detection: 1, alarm: 0, flees: 99 },
} as const;
