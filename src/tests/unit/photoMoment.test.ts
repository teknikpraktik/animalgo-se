import { describe, expect, it } from "vitest";
import { MODES } from "@/config/modes";
import { PHOTO_MOMENT, momentEndsMs, photoMoment } from "@/play/photoMoment";

const hit = { inFrame: true, newSpecies: false };
describe("fotoögonblicket (fas 3, 1E)", () => {
  it("missat foto: ingen avslöjning, inget ljud, ingen vibration", () => {
    for (const m of [MODES.child, MODES.adult]) {
      expect(photoMoment(null, m, true)).toEqual({ reveal: false, ring: false, sound: null, vibrate: false });
      expect(photoMoment({ inFrame: false, newSpecies: false }, m, true).sound).toBeNull();
    }
  });
  it("barnläget: artnamnet vid varje lyckat foto (när språket har röst), aldrig signaturen", () => {
    expect(photoMoment(hit, MODES.child, true).sound).toBe("name");
    expect(photoMoment({ ...hit, newSpecies: true }, MODES.child, true).sound).toBe("name");
    expect(photoMoment({ ...hit, newSpecies: true }, MODES.child, false).sound).toBeNull(); // utan röst: som i dag
  });
  it("vuxenläget: signaturen bara vid ny art eller variant", () => {
    expect(photoMoment(hit, MODES.adult, true).sound).toBeNull();
    expect(photoMoment({ ...hit, newSpecies: true }, MODES.adult, false).sound).toBe("signature");
    expect(photoMoment({ ...hit, newVariant: true }, MODES.adult, true).sound).toBe("signature");
  });
  it("samma animation i båda lägena: avslöjning, ring och vibration beror bara på fyndet", () => {
    for (const r of [hit, { ...hit, newSpecies: true }, { ...hit, newVariant: true }]) {
      const c = photoMoment(r, MODES.child, true), a = photoMoment(r, MODES.adult, true);
      expect({ ...c, sound: null }).toEqual({ ...a, sound: null });
    }
    expect(photoMoment({ ...hit, newSpecies: true }, MODES.adult, true)).toMatchObject({ reveal: true, ring: true, vibrate: true });
    expect(photoMoment(hit, MODES.adult, true)).toMatchObject({ reveal: true, ring: false, vibrate: false });
  });
  it("namnet visas minst 0,6 s och är helt synligt minst 0,35 s innan resultatrutan", () => {
    expect(momentEndsMs(true) - PHOTO_MOMENT.nameAtMs).toBeGreaterThanOrEqual(600);
    expect(momentEndsMs(true) - PHOTO_MOMENT.nameAtMs - PHOTO_MOMENT.nameFadeMs).toBeGreaterThanOrEqual(350);
    expect(momentEndsMs(false)).toBe(PHOTO_MOMENT.totalMs);
  });
  it("animationen är högst 0,8 s", () => {
    expect(PHOTO_MOMENT.totalMs).toBeLessThanOrEqual(800);
    expect(PHOTO_MOMENT.nameAtMs + PHOTO_MOMENT.nameFadeMs).toBeLessThanOrEqual(PHOTO_MOMENT.totalMs);
  });
});
