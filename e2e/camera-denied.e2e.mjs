// Nekad kamera (Per): felrutan ska gå att trycka på och då fråga om kameran igen. Första anropet nekas, nästa godkänns (simulerat).
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/camera-denied";
const init = () => {
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__gum = 0;
  navigator.mediaDevices.getUserMedia = (c) => { window.__gum++; return window.__gum <= 2 ? Promise.reject(new DOMException("Permission denied", "NotAllowedError")) : real(c); };
};
const { base, page, check, done } = await setup({ out: OUT, init });

try {
  await page.goto(base + "/field/camera/");
  await page.getByTestId("open-camera").click();
  const box = page.getByTestId("cam-retry");
  await box.waitFor({ timeout: 5000 });
  check("nekad kamera: felrutan visar 'tryck för att fråga igen'", /fråga om kameran igen/.test(await box.innerText()), await box.innerText());
  await page.screenshot({ path: `${OUT}/01-denied.png` });
  const n0 = await page.evaluate(() => window.__gum);
  await box.click();
  await page.waitForTimeout(500);
  const n1 = await page.evaluate(() => window.__gum);
  check("tryck på rutan frågar om kameran igen", n1 > n0, `${n0}→${n1}`);
  check("nekad igen: hjälptext om inställningarna visas", /Inställningar/.test(await box.innerText()));
  await box.click();
  await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0, null, { timeout: 10000 });
  check("godkänd vid nästa fråga: kameran startar och felrutan försvinner", (await page.getByTestId("cam-retry").count()) === 0);
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
