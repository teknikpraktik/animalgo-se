import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANGS } from "@/i18n";
import { allVoiceLines, VOICE_LANGS } from "@/audio/voice";
import { MODES, modeOf } from "@/config/modes";

describe("röstens filer", () => {
  it("varje replik har en fil för varje språk med röst, och inga filer är överblivna", () => {
    const lines = allVoiceLines();
    expect(new Set(lines).size).toBe(lines.length);
    for (const lang of VOICE_LANGS) {
      const dir = `public/voice/${lang}`;
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".mp3")).map((f) => f.slice(0, -4)).sort() : [];
      expect(files, lang).toEqual([...lines].sort());
    }
  });
  it("ett språk utan godkända filer har ingen röst", () => {
    for (const lang of LANGS) if (!VOICE_LANGS.includes(lang)) expect(existsSync(`public/voice/${lang}`) && readdirSync(`public/voice/${lang}`).some((f) => f.endsWith(".mp3")), lang).toBe(false);
  });
});

describe("barn- och vuxenläge", () => {
  it("skiljer sig bara i röst och ljud efter avtryckaren", () => {
    expect(Object.keys(MODES.child).sort()).toEqual(["discoverySignature", "speakSpeciesName", "voiceHelp"]);
    expect(MODES.child).toEqual({ voiceHelp: true, speakSpeciesName: true, discoverySignature: false });
    expect(MODES.adult).toEqual({ voiceHelp: false, speakSpeciesName: false, discoverySignature: true });
  });
  it("högst ett ljud efter avtryckaren: artnamnet eller signaturen, aldrig båda", () => {
    for (const m of Object.values(MODES)) expect(m.speakSpeciesName && m.discoverySignature).toBe(false);
  });
  it("utan profil: vuxenläget", () => {
    expect(modeOf(null)).toBe(MODES.adult);
    expect(modeOf({ kind: "child" })).toBe(MODES.child);
  });
});

describe("röstens manus", () => {
  it("varje introduktions- och hjälpreplik har text (textning) på alla språk; artnamnen är artens namn", async () => {
    const { VOICE_HELP, VOICE_INTRO } = await import("@/audio/voice");
    const { sv } = await import("@/i18n/sv");
    const { en } = await import("@/i18n/en");
    for (const id of [...VOICE_INTRO, ...Object.values(VOICE_HELP).flat()]) for (const dict of [sv, en] as Record<string, string>[]) {
      expect(dict[`voice.${id}`], id).toBeTruthy();
      expect(dict[`voice.${id}`]!.length, id).toBeLessThan(110); // korta repliker
    }
  });
});
