// Kameratestet (/field/camera, från spik 1) i headless Chromium: fejkad kamera (--use-fake-device-for-media-stream) och syntetiska orienteringshändelser.
// Bevisar kedjan överlägg → förankring → sammanslagning → IndexedDB. Ersätter INTE testet på riktig iPhone (se docs/SPIKE-1-KAMERA.md).
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/camera";
const { base, page, check, done } = await setup({ out: OUT });

/** Telefonen upprätt med kameran mot `yaw` (kompass), gyrot relativt med förskjutningen `gyroOff`. */
const orient = (yaw, gyroOff = 40) => page.evaluate(([yaw, off]) => {
  // alpha räknas moturs: kurs = 360 − alpha för upprätt telefon (se src/sensors/orientation.ts).
  const a = (v) => ((360 - v) % 360 + 360) % 360;
  window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: a(yaw), beta: 90, gamma: 0, absolute: true }));
  window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a(yaw - off), beta: 90, gamma: 0, absolute: false }));
}, [yaw, gyroOff]);
const pump = async (yaw, ms = 600) => { for (let t = 0; t < ms; t += 50) { await orient(yaw); await page.waitForTimeout(50); } };
const animalX = () => page.evaluate(() => { const el = document.querySelector('[data-testid="cam-animal"]'); if (!el || el.style.display === "none") return null; const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; });

try {
  await page.goto(base + "/field/camera/");
  await page.getByTestId("open-camera").waitFor();
  // Kompassen läses när vyn öppnas: skicka händelser medan knappen trycks.
  const feeding = (async () => { for (let i = 0; i < 30; i++) { await orient(120); await page.waitForTimeout(50); } })();
  await page.getByTestId("open-camera").click();
  await feeding;
  await page.getByTestId("camera").waitFor({ timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0, null, { timeout: 10000 });
  check("kameravyn öppnas som överlägg utan navigering", page.url().endsWith("/field/camera/"));
  await pump(120, 800);
  const x0 = await animalX();
  check("djuret syns rakt fram", x0 !== null && Math.abs(x0 - 195) < 40, `x=${x0}`);
  check("djuret i bild: ingen pil", (await page.getByTestId("cam-arrow").count()) === 0);
  await page.screenshot({ path: `${OUT}/01-camera-2d.png` });
  await pump(130, 1500);
  const xr = await animalX();
  check("vrid 10° höger: djuret flyttar sig åt vänster i bilden", xr !== null && xr < x0 - 20, `x=${xr}`);
  await pump(120 + 45, 1500);
  check("vrid 45°: djuret är utanför bild", (await animalX()) === null || (await animalX()) < 0);
  // Pilen vid bildkanten visar åt vilket håll telefonen ska vridas (Per), i stället för texten "utanför bild".
  const arrowAt = () => page.evaluate(() => { const el = document.querySelector('[data-testid="cam-arrow"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { dir: el.getAttribute("data-dir"), cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 }; });
  const al = await arrowAt();
  check("vrid 45° höger: pil åt vänster vid vänsterkanten", al?.dir === "left" && al.cx < 100, JSON.stringify(al));
  check("ingen text om att djuret är utanför bild när pilen visas", !(await page.getByTestId("cam-hint").count()) || !/utanför bild|out of frame/i.test(await page.getByTestId("cam-hint").innerText()));
  await page.screenshot({ path: `${OUT}/01b-camera-arrow-left.png` });
  await pump(120 - 45, 1500);
  check("vrid −45°: djuret är utanför bild åt andra hållet", (await animalX()) === null || (await animalX()) > 390);
  const ar = await arrowAt();
  check("vrid 45° vänster: pil åt höger vid högerkanten", ar?.dir === "right" && ar.cx > 250, JSON.stringify(ar));
  await pump(120, 2500);
  const xb = await animalX();
  check("tillbaka: djuret ligger kvar på samma plats (±10 px)", xb !== null && Math.abs(xb - x0) < 10, `x=${xb} (först ${x0})`);
  // Kompassen släpar eller fastnar (iOS, upprätt telefon): kameran vrids 10° höger men kompassen säger kvar 120°. Djuret ska stå kvar på sin
  // plats i världen (flyttas åt vänster som vid vridningen ovan) och inte glida tillbaka och följa med kameran (Per).
  const lag = (gyroYaw, compassYaw) => page.evaluate(([g, c]) => {
    const a = (v) => ((360 - v) % 360 + 360) % 360;
    window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: a(c), beta: 90, gamma: 0, absolute: true }));
    window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a(g - 40), beta: 90, gamma: 0, absolute: false }));
  }, [gyroYaw, compassYaw]);
  for (let t = 0; t < 4000; t += 50) { await lag(130, 120); await page.waitForTimeout(50); }
  const xl = await animalX();
  check("kompassen fastnar: djuret står kvar i världen och följer inte med kameran", xl !== null && Math.abs(xl - xr) < 10, `x=${xl} (vid vridningen ${xr}, rakt fram ${x0})`);
  for (let t = 0; t < 600; t += 50) { await lag(120, 120); await page.waitForTimeout(50); }
  // Zoomreglaget (Per): ändrar kamerabildens förstoring och djurets storlek.
  const look = () => page.evaluate(() => ({ h: document.querySelector('[data-testid="cam-animal"]').getBoundingClientRect().height, v: document.querySelector("video").style.transform, z: Number(document.querySelector('[data-testid="cam-zoom"]').value) }));
  const before = await look();
  await page.getByTestId("cam-zoom").fill(String(Math.min(5, before.z + 1.5)));
  await pump(120, 600);
  const after = await look();
  check("zoomreglaget zoomar in: kamerabilden och djuret blir större", after.z > before.z && after.v !== before.v && after.h > before.h * 1.2, `${before.z}→${after.z}, ${before.v}→${after.v}, ${Math.round(before.h)}→${Math.round(after.h)} px`);
  await page.getByTestId("cam-zoom").fill("1");
  await pump(120, 600);
  const out = await look();
  check("zoomreglaget zoomar ut till 1×", out.v === "scale(1)" && out.h < before.h, `${out.v}, ${Math.round(out.h)} px`);
  await page.getByTestId("cam-zoom").fill(String(before.z));
  await pump(120, 600);
  await page.getByTestId("shutter").click();
  await page.getByTestId("photo").waitFor({ timeout: 10000 });
  check("fotot sammanslås och visas", true);
  const saved = await page.getByText(/Sparade foton: 1/).count();
  check("fotot sparas i IndexedDB", saved === 1);
  const kb = await page.locator(".result .muted").innerText();
  check("fotostorlek rimlig", /\d+×\d+, \d+ kB/.test(kb), kb);
  await page.locator('[data-testid="photo"]').screenshot({ path: `${OUT}/02-photo-2d.png` });

  const m = JSON.parse(await page.getByTestId("metrics").textContent());
  console.log("metrics", JSON.stringify(m));
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
