import { VOICE_HELP, type HelpSituation } from "./voice";

/**
 * Situationshjälpens regler (plan fas 3, 1F): rösten är sparsam och dominerar aldrig, men tystnar inte för alltid.
 * - De första gångerna (3 per profil och situation) sägs repliken.
 * - Därefter högst en gång per promenad och situation, och bara när situationen har hänt minst två gånger under promenaden.
 * - Samma tips upprepas inte inom 3 minuter.
 * - Mellan två olika repliker minst 20 s, men en ny händelse i ett pågående djurmöte (vaksam, flykt, kameran, utanför bild, kameran
 *   stängdes, kom inte med) får komma efter 6 s: det är skillnad på att upprepa ett tips och på något nytt som händer.
 * - Inget köas: det som inte kan sägas nu är inaktuellt. Upptaget (rösten talar redan, fotoögonblicket) → tyst.
 * Ren logik; minnet per profil sparas av anroparen (`memory`).
 */
export const NARRATOR = { firstTimes: 3, sameTipMs: 180_000, gapMs: 20_000, encounterGapMs: 6_000 } as const;

const ENCOUNTER: ReadonlySet<HelpSituation> = new Set(["alert", "flee", "camera_ready", "out_of_frame", "camera_lost", "missed"]);

/** Sparas per profil: hur många gånger varje situation har sagts. */
export type NarratorMemory = Partial<Record<HelpSituation, number>>;

export class Narrator {
  private walkSeen = new Map<HelpSituation, number>();
  private walkSpoken = new Set<HelpSituation>();
  private lastSaid = new Map<HelpSituation, number>();
  private lastAnyMs = -Infinity;
  constructor(public memory: NarratorMemory = {}) {}

  /** En ny promenad: promenadens räkning börjar om (profilens minne finns kvar). */
  startWalk(): void { this.walkSeen.clear(); this.walkSpoken.clear(); }

  /** Situationen uppstod vid `tMs`. Returnerar repliken som ska sägas nu, eller null. */
  event(sit: HelpSituation, tMs: number, busy = false): string | null {
    const seen = (this.walkSeen.get(sit) ?? 0) + 1;
    this.walkSeen.set(sit, seen);
    const said = this.memory[sit] ?? 0;
    const allowed = said < NARRATOR.firstTimes || (!this.walkSpoken.has(sit) && seen >= 2);
    if (!allowed || busy) return null;
    if (tMs - (this.lastSaid.get(sit) ?? -Infinity) < NARRATOR.sameTipMs) return null;
    if (tMs - this.lastAnyMs < (ENCOUNTER.has(sit) ? NARRATOR.encounterGapMs : NARRATOR.gapMs)) return null;
    const lines = VOICE_HELP[sit];
    const line = lines[said % lines.length]!;
    this.memory = { ...this.memory, [sit]: said + 1 };
    this.walkSpoken.add(sit);
    this.lastSaid.set(sit, tMs);
    this.lastAnyMs = tMs;
    return line;
  }

  /** Något annat talade (t.ex. introduktionen eller artnamnet): räknas som en replik för avståndet mellan repliker. */
  spoke(tMs: number): void { this.lastAnyMs = tMs; }
}
