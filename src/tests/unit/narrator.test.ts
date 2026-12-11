import { describe, expect, it } from "vitest";
import { NARRATOR, Narrator } from "@/audio/narrator";
import { VOICE_HELP } from "@/audio/voice";

const MIN = 60_000;
describe("situationshjälpens regler (fas 3, 1F)", () => {
  it("de första tre gångerna per profil sägs repliken, med växlande varianter", () => {
    const n = new Narrator();
    const said = [0, 4, 8].map((m) => n.event("animal", m * MIN));
    expect(said).toEqual(["help_animal_1", "help_animal_2", "help_animal_1"]);
    expect(n.memory.animal).toBe(3);
  });
  it("därefter högst en gång per promenad, och bara när situationen hänt minst två gånger under promenaden", () => {
    const n = new Narrator({ animal: 3 });
    n.startWalk();
    expect(n.event("animal", 0)).toBeNull(); // första gången under promenaden
    expect(n.event("animal", 10 * MIN)).not.toBeNull(); // andra gången
    expect(n.event("animal", 20 * MIN)).toBeNull(); // redan sagd under promenaden
    n.startWalk();
    expect(n.event("animal", 30 * MIN)).toBeNull();
    expect(n.event("animal", 31 * MIN)).not.toBeNull(); // ny promenad: hjälpen tystnar inte för alltid
  });
  it("samma tips upprepas inte inom 3 minuter", () => {
    const n = new Narrator();
    expect(n.event("alert", 0)).not.toBeNull();
    expect(n.event("alert", NARRATOR.sameTipMs - 1)).toBeNull();
    expect(n.event("alert", NARRATOR.sameTipMs)).not.toBeNull();
  });
  it("mellan olika repliker 20 s, men nya händelser i ett djurmöte får komma efter 6 s", () => {
    const n = new Narrator();
    expect(n.event("animal", 0)).not.toBeNull();
    expect(n.event("trail", 10_000)).toBeNull(); // inte en mötesändelse: 20 s
    expect(n.event("alert", 5_000)).toBeNull(); // för tätt även i ett möte
    expect(n.event("alert", 6_000)).not.toBeNull(); // ny händelse i mötet
    expect(n.event("flee", 12_000)).not.toBeNull();
    expect(n.event("camera_lost", 18_000)).not.toBeNull();
  });
  it("inget köas: det som inte kan sägas nu sägs inte senare; upptaget → tyst", () => {
    const n = new Narrator();
    expect(n.event("missed", 0, true)).toBeNull();
    expect(n.memory.missed).toBeUndefined();
    expect(n.event("trail", 100_000)).toBe("help_trail_1"); // nästa replik är en ny händelse, inte den som väntade
  });
  it("introduktion eller artnamn räknas för avståndet", () => {
    const n = new Narrator();
    n.spoke(0);
    expect(n.event("trail", 5_000)).toBeNull();
    expect(n.event("alert", 6_000)).not.toBeNull();
  });
  it("varje situation har minst en replik", () => {
    for (const lines of Object.values(VOICE_HELP)) expect(lines.length).toBeGreaterThan(0);
  });
});
