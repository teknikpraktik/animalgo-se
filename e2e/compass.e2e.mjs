// Kartans kompass med iOS-behörighet (Per: kartan ska vridas efter telefonens kompass). DeviceOrientationEvent.requestPermission simuleras som
// på iOS: den lyckas bara i en användargest, och sensorn ger inga händelser innan behörigheten getts. Ersätter INTE ett test på riktig iPhone.
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/compass";
const { base, page, check, done } = await setup({ out: OUT, init: () => {
  try { localStorage.setItem("animal-go.debug", "on"); } catch {}
  window.__granted = false;
  window.DeviceOrientationEvent.requestPermission = async () => {
    if (!navigator.userActivation?.isActive) throw new DOMException("Requires a user gesture", "NotAllowedError");
    window.__granted = true;
    return "granted";
  };
} });

/** Kompassen (bara när behörigheten finns, som på iOS): telefonen plant med överkanten mot `heading`. */
const sensor = (heading) => page.evaluate((h) => {
  if (!window.__granted) return;
  window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: (360 - h) % 360, beta: 10, gamma: 0, absolute: true }));
}, heading);
const bearing = () => page.evaluate(() => Number(document.querySelector('[data-testid="map"]')?.dataset.bearing ?? "NaN"));
const wrap = (d) => Math.abs((((d % 360) + 540) % 360) - 180);

try {
  // Promenaden startas med ett tryck: behörigheten ges, och kartan vrids efter kompassen.
  await page.goto(base + "/");
  await page.waitForFunction(() => !!window.__animalGo, null, { timeout: 10000 });
  await page.getByTestId("home-start").click();
  await page.getByTestId("play-anyway").click({ timeout: 5000 });
  await page.waitForURL("**/walk/");
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  for (let i = 0; i < 40; i++) { await sensor(90); await page.waitForTimeout(50); }
  check("start med tryck: behörigheten ges och kartan vrids efter kompassen", (await page.evaluate(() => window.__granted)) && wrap((await bearing()) - 90) < 5, `bäring ${await bearing()}`);

  // Appen öppnas igen med promenaden igång (ingen gest): kompassen är tyst, och efter några sekunder visas knappen för att slå på den.
  await page.reload();
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  await page.waitForTimeout(500);
  check("efter omstart: ingen behörighet utan tryck", !(await page.evaluate(() => window.__granted)));
  await page.getByTestId("compass-hint").waitFor({ timeout: 6000 }).then(() => check("knappen Slå på kompassen visas", true), () => check("knappen Slå på kompassen visas", false));
  await page.screenshot({ path: `${OUT}/01-compass-hint.png` });
  await page.getByTestId("compass-hint").click();
  for (let i = 0; i < 40; i++) { await sensor(200); await page.waitForTimeout(50); }
  check("ett tryck slår på kompassen och kartan vrids efter telefonen", (await page.evaluate(() => window.__granted)) && wrap((await bearing()) - 200) < 5, `bäring ${await bearing()}`);
  await page.waitForTimeout(1200);
  check("knappen försvinner när kompassen ger en kurs", (await page.getByTestId("compass-hint").count()) === 0);
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
