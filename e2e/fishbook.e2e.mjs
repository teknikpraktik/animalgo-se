// Fiskarnas personbästa i Mina djur (fiskvikten 2026-12-27) i headless Chromium på en mobil (375 × 812): fångster sparas via sessionens
// felsökningshak (som mammoth.e2e.mjs), med och utan vikt. Artkortet visar personbästa, antal, rekorddatum och plats, och "–" där det saknas.
import { setup, START } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/fishbook";
const { base, page, check, done } = await setup({ out: OUT, init: () => {
  try { localStorage.setItem("animal-go.debug", "on"); } catch {}
  try { navigator.geolocation.watchPosition = () => 0; navigator.geolocation.clearWatch = () => undefined; } catch {}
} });

const T0 = Date.UTC(2026, 5, 1, 8, 0, 0);
try {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base + "/");
  await page.waitForFunction(() => !!window.__animalGo?.getView().profile, null, { timeout: 10000 });
  const res = await page.evaluate(async ({ t0, p }) => {
    const s = window.__animalGo;
    let t = t0;
    s.useClock(() => t);
    await s.start();
    s.injectGps({ type: "fix", receivedAtMs: t, fix: { latitude: p.latitude, longitude: p.longitude, accuracyM: 5, timestampMs: t, speedMps: null, headingDeg: null } });
    const c = document.createElement("canvas"); c.width = 8; c.height = 8;
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg"));
    const shot = { blob, width: 8, height: 8 };
    const out = [];
    for (const [sp, g] of [["pike", 3200], ["pike", 1800], ["pike", 6450], ["pike", 6450], ["roach", undefined]]) { t += 60_000; out.push((await s.recordCatch(sp, shot, 20, g))?.record ?? null); }
    return out;
  }, { t0: T0, p: START });
  check("fångsterna sparas med rätt rekordutfall", JSON.stringify(res.map((r) => r?.kind ?? null)) === JSON.stringify(["first", "normal", "record", "normal", null]), JSON.stringify(res));
  await page.goto(base + "/fieldbook");
  await page.getByTestId("fb-pike").click();
  await page.getByTestId("fb-detail").waitFor({ timeout: 5000 });
  const d = await page.getByTestId("fb-detail").innerText();
  const pb = await page.getByTestId("fb-pb").innerText(), n = await page.getByTestId("fb-detail-individuals").innerText();
  const date = await page.getByTestId("fb-pb-date").innerText(), place = await page.getByTestId("fb-pb-place").innerText();
  check("gäddan: personbästa 6,45 kg (lika vikt efteråt slår inte rekordet), 4 fångade", pb === "6,45 kg" && n === "4" && /Fångade/.test(d) && !/Fotograferade individer/.test(d), d.replace(/\n/g, " "));
  check("gäddan: rekorddatum och plats", /2026/.test(date) && /° N, .*° Ö/.test(place), `${date} | ${place}`);
  await page.screenshot({ path: `${OUT}/pike.png` });
  await page.keyboard.press("Escape");
  await page.locator(".modal").waitFor({ state: "detached", timeout: 3000 }).catch(() => {});
  await page.getByTestId("fb-roach").click();
  await page.getByTestId("fb-detail").waitFor({ timeout: 5000 });
  check("mörten utan vikt: inget påhittat personbästa, bara antalet", (await page.getByTestId("fb-pb").innerText()) === "–" && (await page.getByTestId("fb-detail-individuals").innerText()) === "1" && (await page.getByTestId("fb-pb-place").innerText()) === "–");
  await page.screenshot({ path: `${OUT}/roach.png` });
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
