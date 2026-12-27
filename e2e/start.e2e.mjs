// Startsida → kartsida med spelarens position (steg 1).
import { setup, START } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/start";
const { base, ctx, page, check, done } = await setup({ out: OUT });
try {
  await page.goto(base + "/");
  await page.getByTestId("home-start").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="home-start"]')?.hasAttribute("disabled"), null, { timeout: 10000 });
  check("startsidan visar Nu kör vi!", (await page.getByTestId("home-start").innerText()).includes("Nu kör vi!"));
  check("startsidan har ingen tagline (Per)", (await page.locator(".homehead .tagline").count()) === 0);
  check("uppmaning att installera före första promenaden", await page.getByTestId("install").isVisible());
  // Varumärket Animal Go: logotyp (versaler), webbläsartitel, iOS-titel, manifest; logotypen klipps inte.
  check("logotypen heter ANIMAL GO", (await page.locator("h1.title").innerText()).trim() === "ANIMAL GO");
  check("webbläsarens titel", (await page.title()) === "Animal Go – Wildlife Adventure", await page.title());
  check("iOS-appens namn (apple-mobile-web-app-title)", (await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content")) === "Animal Go");
  check("Open Graph-titel", (await page.locator('meta[property="og:title"]').getAttribute("content")) === "Animal Go – Wildlife Adventure");
  const man = await page.evaluate(async () => (await fetch("/manifest.webmanifest")).json());
  check("manifestet: name och short_name Animal Go", man.name === "Animal Go" && man.short_name === "Animal Go", `${man.name}/${man.short_name}`);
  const clip = await page.evaluate(() => { const h = document.querySelector("h1.title"); const r = document.createRange(); r.selectNodeContents(h); const t = r.getBoundingClientRect(), b = h.getBoundingClientRect(); return { textTop: t.top, boxTop: b.top, overflow: h.scrollHeight - h.clientHeight, left: Math.round(t.left), right: Math.round(t.right), w: innerWidth, lines: Math.round(t.height / parseFloat(getComputedStyle(h).fontSize)) }; });
  check("logotypen klipps inte och ryms på en rad", clip.textTop >= clip.boxTop - 0.5 && clip.overflow <= 1 && clip.left >= 0 && clip.right <= clip.w && clip.lines <= 1, JSON.stringify(clip));
  await page.screenshot({ path: `${OUT}/01-start.png` });
  // Hjälp: en diskret ikon uppe till höger; sex steg i ett ark.
  await page.getByTestId("howto").click();
  check("Hur funkar det? visar stegen", (await page.locator('[data-testid="howto-steps"] li').count()) === 6);
  { const steps = await page.getByTestId("howto-steps").innerText(); check("hjälpen anger fotoavståndet 30 m, utan platshållare", /inom 30 m/.test(steps) && !/\{m\}/.test(steps)); }
  await page.screenshot({ path: `${OUT}/01-howto.png` });
  const prog = await page.getByTestId("howto-progress").innerText().catch(() => "");
  check("Hjälpen förklarar samlingen och reservaten, utan poäng och titlar", /26 arter/.test(prog) && /100 ha/.test(prog) && /250 ha/.test(prog) && /500 ha/.test(prog) && /50 ha/.test(prog) && !/poäng|Mästerranger|Nykomling/i.test(prog), prog.split("\n").slice(0, 3).join(" · "));
  await page.getByTestId("howto-progress").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/01b-howto-progress.png` });
  await page.getByText("Okej!", { exact: true }).click();
  check("startsidan har knapparna Nu kör vi!, Mina djur och Mina reservat, hjälp och inställningar uppe till höger, ingen fälttestknapp", (await page.locator(".homebottom > .btn").count()) === 1 && (await page.locator(".homerow > .btn").count()) === 2 && (await page.locator(".hometop-icons .iconlink").count()) === 2 && (await page.getByText("Fälttest").count()) === 0);
  check("startsidan visar inga poäng eller titlar", !/poäng|Nykomling|Spårare/i.test(await page.locator("main").innerText()));
  await page.waitForFunction(() => !document.querySelector('[data-testid="home-start"]')?.hasAttribute("disabled"), null, { timeout: 10000 });
  await page.getByTestId("home-start").click();
  // Webbläsarläge (inte installerad): varningen visas, spela ändå.
  await page.getByTestId("play-anyway").click({ timeout: 5000 });
  await page.waitForURL("**/walk/");
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  check("kartan laddas", true);
  for (let i = 0; i < 3; i++) { await ctx.setGeolocation(START); await page.waitForTimeout(400); }
  await page.waitForSelector('[data-testid="player"]', { timeout: 5000 });
  check("spelarens markör visas", true);
  const status = await page.getByTestId("status").innerText();
  check("topraden är ren: ingen GPS-, tempo- eller ljudruta när GPS:en är bra", !/GPS|Stilla|Ljud/.test(status), status);
  const attrib = await page.locator(".attrib").innerText();
  check("attribution visas alltid", attrib.includes("OpenStreetMap") && attrib.includes("OpenFreeMap"));
  const [ab, mb] = await Promise.all([page.locator(".attrib").boundingBox(), page.getByTestId("map").boundingBox()]);
  check("attributionen ligger under kartan, inte över den", !!ab && !!mb && ab.y >= mb.y + mb.height - 1, JSON.stringify({ ab, mb }));
  check("kompassknappen (följ mig) finns och är på", (await page.getByTestId("follow").getAttribute("aria-pressed")) === "true");
  await page.screenshot({ path: `${OUT}/02-walk.png` });
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
