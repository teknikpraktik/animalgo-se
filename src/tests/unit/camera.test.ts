import { describe, expect, it } from "vitest";
import { AnchoredYaw, cameraYawPitch, PitchFilter } from "@/sensors/orientation";
import { headingFromOrientation } from "@/sensors/compass";
import { DEFAULT_CAMERA, distanceQuality, EYE_HEIGHT_M, FIT_FEET_Y, MAX_TELE_ZOOM, placeAnimal, TELE_FILL, teleZoom, turnDirection, viewFor } from "@/camera/projection";
import { wrap180 } from "@/sensors/heading";

describe("kamerans riktning ur orienteringen", () => {
  it("upprätt telefon: höjdvinkel 0, kursen som kompassformeln", () => {
    for (const alpha of [0, 45, 90, 200, 300]) {
      const r = cameraYawPitch({ alpha, beta: 90, gamma: 0 });
      expect(r.pitchDeg).toBeCloseTo(0, 5);
      const c = headingFromOrientation({ alpha, beta: 90, gamma: 0, absolute: true }).headingDeg!;
      expect(Math.abs(wrap180(r.yawDeg! - c))).toBeLessThan(1e-6);
    }
  });
  it("lutad bakåt pekar kameran uppåt, framåt nedåt", () => {
    expect(cameraYawPitch({ alpha: 0, beta: 110, gamma: 0 }).pitchDeg).toBeCloseTo(20, 5);
    expect(cameraYawPitch({ alpha: 0, beta: 70, gamma: 0 }).pitchDeg).toBeCloseTo(-20, 5);
  });
  it("platt telefon: kameran pekar rakt ner och har ingen kurs", () => {
    const r = cameraYawPitch({ alpha: 10, beta: 0, gamma: 0 });
    expect(r.pitchDeg).toBeCloseTo(-90, 5);
    expect(r.yawDeg).toBeNull();
  });
});

describe("gyroförankring", () => {
  it("mäter kompassen när telefonen hålls stilla, låser sedan: djuret följer inte med kameran", () => {
    const a = new AnchoredYaw(600);
    let t = 0;
    // Stilla i 0,6 s: gyro 10, kompass 100 (med darr) ⇒ förskjutning 90.
    for (; t <= 700; t += 50) a.push(10, 100 + (t % 100 === 0 ? 2 : -2), t);
    expect(a.isLocked).toBe(true);
    expect(a.push(10, 100, t)).toBeCloseTo(100, 0);
    // Telefonen vrids 30° men kompassen släpar och säger fortfarande 100: kursen följer gyrot exakt.
    t += 50; expect(a.push(40, 100, t)).toBeCloseTo(130, 0);
    // Kompassen hoppar 40° eller ligger kvar fel i flera sekunder: kursen rör sig inte.
    for (let i = 0; i < 200; i++) { t += 50; expect(a.push(40, 170, t)).toBeCloseTo(130, 0); }
  });
  it("vrids telefonen när kameran öppnas mäts förskjutningen först när den hålls stilla", () => {
    const a = new AnchoredYaw(600);
    let t = 0;
    // Vrids snabbt (60°/s) med en släpande kompass: ingen låsning.
    for (let g = 0; g <= 60; g += 3, t += 50) a.push(g, 50, t);
    expect(a.isLocked).toBe(false);
    // Stilla vid gyro 60, kompassen ikapp på 150 ⇒ förskjutning 90.
    for (let i = 0; i <= 14; i++, t += 50) a.push(60, 150, t);
    expect(a.isLocked).toBe(true);
    expect(a.push(60, 150, t)).toBeCloseTo(150, 0);
  });
  it("utan kompass: förankras vid öppning och står kvar", () => {
    const a = new AnchoredYaw();
    expect(a.push(5, null, 0)).toBeNull();
    a.anchor(5, 270);
    expect(a.push(5, null, 100)).toBeCloseTo(270, 6);
    expect(a.push(-40, null, 200)).toBeCloseTo(225, 6);
  });
  it("runt norr: medelvärdet blir norr, inte söder", () => {
    const a = new AnchoredYaw(600);
    for (let t = 0; t <= 700; t += 50) a.push(0, t % 100 === 0 ? 355 : 5, t);
    expect(Math.abs(wrap180(a.push(0, 5, 750)!))).toBeLessThan(1);
  });
});

describe("placering i bilden", () => {
  const base = { distM: 25, cameraPitchDeg: 0, animalHeightM: 0.8, zoom: 1 };
  it("djur rakt fram hamnar i mitten (horisontellt) och under horisonten", () => {
    const p = placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 90 });
    expect(p.x).toBeCloseTo(0.5, 6);
    expect(p.y).toBeGreaterThan(0.5);
    expect(p.inFrame).toBe(true);
  });
  it("panorering ±45° (synfält 50°): djuret lämnar bilden åt rätt håll och kommer tillbaka", () => {
    const left = placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 135 });
    const right = placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 45 });
    expect(left.x).toBeLessThan(0);
    expect(right.x).toBeGreaterThan(1);
    expect(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 100 }).x).toBeLessThan(0.5);
    expect(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 80 }).x).toBeGreaterThan(0.5);
  });
  it("djur bakom spelaren ritas aldrig i bild", () => {
    expect(placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 180 }).inFrame).toBe(false);
  });
  it("zoom förstorar djuret och snävar synfältet", () => {
    const a = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 5 });
    const b = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 5, zoom: 3 });
    expect(b.heightFrac).toBeCloseTo(a.heightFrac * 3, 1);
    expect(Math.abs(b.x - 0.5)).toBeGreaterThan(Math.abs(a.x - 0.5) * 2.5);
  });
  it("kamerans höjdvinkel och spelarens justering flyttar djuret vertikalt", () => {
    const flat = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0 });
    const up = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, cameraPitchDeg: 10 });
    expect(up.y).toBeGreaterThan(flat.y);
    expect(placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, verticalNudge: -0.1 }).y).toBeCloseTo(flat.y - 0.1, 6);
  });
  it("fötterna står på marken vid alla zoomnivåer (ingen dämpning i tele)", () => {
    for (const z of [1, 2, 3.5, 5]) for (const d of [8, 15, 30]) {
      const p = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, distM: d, zoom: z });
      const tanV = Math.tan(((DEFAULT_CAMERA.vfovDeg / z / 2) * Math.PI) / 180);
      expect(p.y, `${z}× ${d} m`).toBeCloseTo(0.5 + EYE_HEIGHT_M / d / (2 * tanV), 6);
    }
  });
  it("teleobjektivets zoom låter fötterna synas när telefonen hålls vågrätt", () => {
    for (const h of [0.2, 0.25, 0.45, 0.9, 1.9]) for (let d = 3; d <= 60; d += 1) {
      const p = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, distM: d, animalHeightM: h, zoom: teleZoom(d, h) });
      if (teleZoom(d, h) > 1) expect(p.y, `${h} m ${d} m`).toBeLessThanOrEqual(FIT_FEET_Y + 1e-9);
    }
  });
  it("zoom och kvalitet ur avståndet", () => {
    expect(teleZoom(2, 1)).toBe(1);
    expect(teleZoom(200, 1)).toBe(MAX_TELE_ZOOM);
    // Djuret fyller ungefär TELE_FILL av bildhöjden när zoomen inte slår i något tak (största zoom, eller att fötterna ska synas).
    for (const [d, h] of [[20, 1.9], [12, 1.9]] as const) {
      const pl = placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, distM: d, animalHeightM: h, zoom: teleZoom(d, h) });
      expect(pl.heightFrac).toBeGreaterThan(TELE_FILL * 0.85);
      expect(pl.heightFrac).toBeLessThan(TELE_FILL * 1.15);
    }
    // Ett litet djur får mer zoom än ett stort på samma avstånd, och zoomen växer med avståndet.
    expect(teleZoom(12, 0.25)).toBeGreaterThan(teleZoom(12, 1.9));
    expect(teleZoom(30, 1.9)).toBeGreaterThan(teleZoom(15, 1.9));
    // Siktstöd: en ekorre 4–15 m bort syns hel när telefonen hålls vågrätt och riktas mot den.
    for (const d of [4, 8, 15]) expect(placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, distM: d, animalHeightM: 0.25, zoom: teleZoom(d, 0.25) }).inFrame, String(d)).toBe(true);
    expect(distanceQuality(10, 30)).toBe(1);
    expect(distanceQuality(30, 30)).toBe(0);
    expect(distanceQuality(22.5, 30)).toBeCloseTo(0.5, 6);
  });
  it("utklippets vinkel ur djurets kurs", () => {
    expect(viewFor(0, 0)).toBe("back");
    expect(viewFor(180, 0)).toBe("front");
    expect(viewFor(90, 0)).toBe("right");
    expect(viewFor(270, 0)).toBe("left");
    expect(viewFor(135, 0)).toBe("quarter_right");
    expect(viewFor(225, 0)).toBe("quarter_left");
  });
});

describe("utjämning av höjdvinkeln", () => {
  // Deterministiskt brus ±1°.
  const noise = (i: number) => Math.sin(i * 12.9898) * 1;
  it("stilla telefon: darret dämpas kraftigt", () => {
    const f = new PitchFilter();
    let maxDev = 0;
    for (let i = 0; i < 300; i++) { const y = f.push(-5 + noise(i), i * 16); if (i > 60) maxDev = Math.max(maxDev, Math.abs(y + 5)); }
    expect(maxDev).toBeLessThan(0.33);
  });
  it("lutas telefonen följer djuret med utan att släpa märkbart", () => {
    const f = new PitchFilter();
    for (let i = 0; i < 30; i++) f.push(0, i * 16);
    // 60°/s nedåt i 0,4 s, sedan stilla.
    let y = 0;
    for (let i = 0; i <= 25; i++) y = f.push(-60 * (i * 0.016), 480 + i * 16);
    expect(Math.abs(y + 24)).toBeLessThan(1.5);
    for (let i = 1; i <= 20; i++) y = f.push(-24, 880 + i * 16);
    expect(Math.abs(y + 24)).toBeLessThan(0.5);
  });
  it("samma mätvärde två gånger (ingen ny sensorhändelse) ändrar ingenting", () => {
    const f = new PitchFilter();
    f.push(3, 100);
    expect(f.push(9, 100)).toBe(3);
  });
});

describe("pilen mot djuret utanför bild", () => {
  const base = { distM: 25, cameraPitchDeg: 0, animalHeightM: 0.8, zoom: 1 };
  it("djuret i bild: ingen pil", () => {
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 90 }))).toBeNull();
  });
  it("djuret åt sidan: pilen pekar åt det hållet, även när det står bakom spelaren", () => {
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 135 }))).toBe("left");
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 45 }))).toBe("right");
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 90 + 150 }))).toBe("left");
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 90, cameraYawDeg: 90 - 150 }))).toBe("right");
  });
  it("djuret rakt fram men telefonen lutad: upp eller ner", () => {
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, cameraPitchDeg: 40 }))).toBe("down");
    expect(turnDirection(placeAnimal({ ...base, bearingDeg: 0, cameraYawDeg: 0, cameraPitchDeg: -45 }))).toBe("up");
  });
  it("djuret delvis utanför en sidokant: pilen pekar mot den kanten", () => {
    expect(turnDirection({ x: 0.02, y: 0.6, heightFrac: 0.2, offAxisDeg: -20, inFrame: false })).toBe("left");
    expect(turnDirection({ x: 0.97, y: 0.6, heightFrac: 0.2, offAxisDeg: 20, inFrame: false })).toBe("right");
  });
});
