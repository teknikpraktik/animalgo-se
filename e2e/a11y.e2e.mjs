// Tillgänglighet (plan fas 3, 1B) i headless Chromium: tryckytor minst 44 × 44, text minst 14 px (utom kartans källhänvisning, som
// licensen kräver) och inga pågående animationer med reducerad rörelse. Mäter startsidan, inställningarna, Mina djur, Mina reservat och
// promenadens karta med menyn öppen.
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/a11y";
const { base, ctx, page, check, done } = await setup({ out: OUT, init: () => { try { localStorage.setItem("animal-go.debug", "on"); } catch {} } });

/** Synliga tryckbara element som är mindre än 44 × 44 (räknat med en osynlig marginal från ::after) och text under 14 px. */
const audit = () => page.evaluate(() => {
  const small = [], tiny = [];
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  for (const el of document.querySelectorAll("button, a[href], [role=button], [role=radio], [role=switch], input, select")) {
    if (!visible(el) || el.closest(".sr-only, .attrib, .maplibregl-ctrl")) continue;
    const r = el.getBoundingClientRect(), a = getComputedStyle(el, "::after");
    let w = r.width, h = r.height;
    if (a.content && a.content !== "none" && a.position === "absolute") {
      const px = (v) => (v.endsWith("px") ? -parseFloat(v) : 0);
      w += px(a.left) + px(a.right); h += px(a.top) + px(a.bottom);
    }
    if (el.type === "range") continue; // reglaget mäts på sitt grepp, som är större
    if (w < 43.5 || h < 43.5) small.push(`${el.tagName.toLowerCase()}.${el.className || el.dataset.testid || ""} ${Math.round(w)}×${Math.round(h)}`);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || !n.textContent.trim() || !visible(el) || el.closest(".attrib, .sr-only, .maplibregl-ctrl, [aria-hidden=true]")) continue;
    // SVG-text skalas med figuren: mät den renderade höjden (cirka 1,2 × teckenstorleken) i stället för den angivna storleken.
    const fs = el instanceof SVGElement ? el.getBoundingClientRect().height / 1.2 : parseFloat(getComputedStyle(el).fontSize);
    if (fs < 13.5) tiny.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""} ${Math.round(fs * 10) / 10}px "${n.textContent.trim().slice(0, 20)}"`);
  }
  return { small: [...new Set(small)], tiny: [...new Set(tiny)] };
});

try {
  for (const [name, path] of [["startsidan", "/"], ["inställningarna", "/settings/"], ["Mina djur", "/fieldbook/"], ["Mina reservat", "/reserves/"]]) {
    await page.goto(base + path);
    await page.waitForTimeout(800);
    const a = await audit();
    check(`${name}: tryckytor minst 44 × 44`, a.small.length === 0, a.small.slice(0, 4).join(", "));
    check(`${name}: text minst 14 px`, a.tiny.length === 0, a.tiny.slice(0, 4).join(", "));
    await page.screenshot({ path: `${OUT}/${path.replace(/\//g, "") || "home"}.png` });
  }
  await page.goto(base + "/walk/");
  await page.getByTestId("start").click();
  await page.getByTestId("menu").click();
  await page.getByTestId("menu-panel").waitFor({ timeout: 5000 });
  // Vänta ut menyns öppningsanimation (ddin skalar från 0,96): annars mäts knapparna mitt i den.
  await page.getByTestId("menu-panel").evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const a = await audit();
  check("promenaden med menyn: tryckytor minst 44 × 44", a.small.length === 0, a.small.slice(0, 4).join(", "));
  check("promenaden med menyn: text minst 14 px", a.tiny.length === 0, a.tiny.slice(0, 4).join(", "));
  await page.screenshot({ path: `${OUT}/walk-menu.png` });

  // Reducerad rörelse: inga oändliga animationer kvar på sidan.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(base + "/");
  await page.waitForTimeout(500);
  const running = await page.evaluate(() => document.getAnimations().filter((x) => x.effect?.getComputedTiming().iterations === Infinity).length);
  check("reducerad rörelse: inga pågående upprepade animationer", running === 0, `${running}`);
} finally {
  await ctx.close().catch(() => undefined);
  await done();
}
