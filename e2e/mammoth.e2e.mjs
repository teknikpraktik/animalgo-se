// Det hemliga diamantdjuret (2026-12-24) i headless Chromium: testprofilen med ett reservat på nivå 7, inget namn före första fotot
// (startsidan, hjälpen, Mina reservat, kartan, Mina djur), inflyttningen, kameran på 100, 50, 20 och 10 m, fotot och räknaren alla av alla + 1.
// GPS:en är mockad som i walk.e2e.mjs (injektion med simulerad klocka). Skärmbilder till PR:en i e2e/out/mammoth.
import { destPoint } from "./geo.mjs";
import { openStats, setup, START } from "./lib.mjs";
/** Samlingens vanliga arter (ALL_SPECIES): 18 på land och 8 fiskar. */
const TOTAL = 26;

const OUT = process.env.E2E_OUT ?? "e2e/out/mammoth";
const { base, page, check, done } = await setup({ out: OUT, init: () => {
  try { localStorage.setItem("animal-go.debug", "on"); } catch {}
  try { navigator.geolocation.watchPosition = () => 0; navigator.geolocation.clearWatch = () => undefined; } catch {}
} });

const T0 = Date.UTC(2026, 5, 1, 8, 0, 0);
// Den ullhåriga noshörningen (2026-12-27) har kvar id:t mammoth: varken namnet, id:t eller bildernas sökväg får synas före fotot.
const NAME = /mammut|mammoth|noshörning|rhino/i;
/** Allt som visas eller läses upp: synlig text, och alt, aria-label, title och data-attribut. Skript räknas inte (koden innehåller arten). */
const shown = () => page.evaluate(() => {
  const out = [document.body.innerText];
  for (const el of document.body.querySelectorAll("*")) {
    if (el.closest("script, style")) continue;
    for (const a of el.attributes) if (a.name === "alt" || a.name === "title" || a.name.startsWith("aria-") || a.name.startsWith("data-") || a.name === "src") out.push(a.value);
  }
  return out.join("\n");
});
const noName = async (what) => { const s = await shown(); const m = NAME.exec(s); check(`${what}: inget namn före första fotot`, !m, m ? s.slice(Math.max(0, m.index - 60), m.index + 20) : ""); };
const clock = () => page.evaluate((t) => { window.__simT ??= t; window.__animalGo.useClock(() => window.__simT); }, T0);
const fix = (p, ms = 1000) => page.evaluate(([p, ms]) => {
  window.__simT += ms;
  window.__animalGo.injectGps({ type: "fix", receivedAtMs: window.__simT, fix: { latitude: p.latitude, longitude: p.longitude, accuracyM: 5, timestampMs: window.__simT, speedMps: null, headingDeg: null } });
}, [p, ms]);
const view = () => page.evaluate(() => { const v = window.__animalGo.getView(); return { stage: v.stage, secretHere: v.secretHere, animals: v.animals, photoTarget: v.photoTarget, notice: v.notice?.key ?? null, pos: v.pos }; });
const mammoth = async () => (await view()).animals.find((a) => a.species === "mammoth") ?? null;
const distTo = (p, a) => Math.hypot((a.lat - p.latitude) * 111320, (a.lon - p.longitude) * 111320 * Math.cos((p.latitude * Math.PI) / 180));
const bearingTo = (p, a) => (Math.atan2((a.lon - p.longitude) * Math.cos((p.latitude * Math.PI) / 180), a.lat - p.latitude) * 180) / Math.PI;
const aim = (yaw) => page.evaluate((yaw) => {
  const a = ((360 - yaw) % 360 + 360) % 360;
  window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: a, beta: 90, gamma: 0, absolute: true }));
  window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a, beta: 90, gamma: 0, absolute: false }));
}, yaw);

try {
  await page.goto(base + "/");
  await page.waitForFunction(() => !!window.__animalGo, null, { timeout: 10000 });
  // Testläget: en egen profil med ett reservat på nivå 7 runt START (samma som knappen på fältsidan).
  await page.evaluate((c) => window.__animalGo.createTopLevelTestProfile("Test nivå 7", c), { lat: START.latitude, lon: START.longitude });
  await page.reload();
  await page.waitForFunction(() => !!window.__animalGo?.getView().profile, null, { timeout: 10000 });
  check("testprofilen är vald och har ett reservat på nivå 7", await page.evaluate(() => { const v = window.__animalGo.getView(); return v.profile?.name === "Test nivå 7" && v.reserves.length === 1 && v.reserves[0].areaM2 >= 5_000_000; }));

  // Före inflyttningen: startsidan, hjälpen, Mina reservat och Mina djur.
  await noName("startsidan");
  await page.getByTestId("howto").click();
  await page.getByTestId("howto-steps").waitFor();
  const help = await page.locator(".modal").innerText();
  check("hjälpen visar nivå 7 med \"något okänt kan vakna\"", /Nivå 7 · från 500 ha/.test(help) && /något okänt kan vakna/.test(help), help.slice(-300).replace(/\n/g, " "));
  await noName("hjälpen");
  await page.keyboard.press("Escape");
  await page.goto(base + "/reserves");
  await page.getByTestId("level-ladder").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => /Nivå 7/.test(document.querySelector('[data-testid="reserves-head"]')?.textContent ?? ""), null, { timeout: 10000 }).catch(() => undefined);
  const head = await page.getByTestId("reserves-head").innerText();
  check("Mina reservat: nivå 7 och \"Något stort bor här\"", /Nivå 7/.test(head) && /Högsta nivån! Något stort bor här\./.test(head), head.replace(/\n/g, " "));
  check("nivåstegen har sju steg", (await page.locator('[data-testid^="ladder-step-"]').count()) === 7);
  await noName("Mina reservat");
  // Nivåstegen på en smal mobil (360 px): allt ryms, inget sticker ut.
  await page.setViewportSize({ width: 360, height: 780 });
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => [...document.querySelectorAll('[data-testid="level-ladder"] *, [data-testid="size-squares"]')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length);
  const tops = await page.locator('[data-testid^="ladder-step-"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  check("nivåstegen: alla sju steg på en rad på 360 px", new Set(tops).size === 1, tops.join(","));
  const overlap = await page.locator('[data-testid^="ladder-step-"] span').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).some((r, i, a) => i > 0 && r.left < a[i - 1].right - 0.5));
  check("nivåstegen: hektaren överlappar inte varandra", !overlap);
  check("nivåstegen ryms på 360 px", over === 0 && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), `${over} utanför`);
  await page.getByTestId("level-ladder").screenshot({ path: `${OUT}/01-ladder-360.png` });
  await page.screenshot({ path: `${OUT}/01b-reserves-360.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/fieldbook");
  await page.getByTestId("fb-secret").waitFor({ timeout: 10000 });
  check("Mina djur före: \"Hemligt djur\" och frågetecken", /Hemligt djur/.test(await page.getByTestId("fb-secret").innerText()));
  const gem = await page.getByTestId("fb-secret").evaluate((el) => ({ gem: !!el.querySelector(".gem .fbsecret-q"), diamond: el.classList.contains("diamondcard") && getComputedStyle(el).borderTopColor === "rgb(200, 240, 255)", img: el.querySelectorAll("img").length }));
  check("diamantrutan: slipad diamant med frågetecken, isblå kant, ingen bild", gem.gem && gem.diamond && gem.img === 0, JSON.stringify(gem));
  await noName("Mina djur");
  await page.screenshot({ path: `${OUT}/02-list-before.png`, fullPage: true });

  // Promenaden: mammuten flyttar in när spelaren är i reservatet.
  await page.goto(base + "/");
  await page.getByTestId("home-start").click();
  await page.getByTestId("play-anyway").click({ timeout: 5000 });
  await page.waitForURL("**/walk/");
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  await clock();
  let p = { latitude: START.latitude, longitude: START.longitude };
  let toast = "";
  // Söker naturmark: står still en stund, går annars en bit åt öster och tillbaka (ett nytt kartutsnitt läses in).
  for (let leg = 0; leg < 8 && !(await view()).secretHere; leg++) {
    for (let i = 0; i < 40 && !(await view()).secretHere; i++) { await fix(p); if (i % 5 === 0) await page.waitForTimeout(30); }
    if (!(await view()).secretHere) for (let i = 0; i < 60; i++) { p = destPoint(p, 1.3, leg % 2 ? 270 : 90); await fix(p); }
  }
  for (let i = 0; i < 20 && !toast; i++) { toast = await page.getByTestId("reserve-toast").innerText().catch(() => ""); if (!/Marken skakar/.test(toast)) toast = ""; await fix(p); await page.waitForTimeout(50); }
  check("mammuten flyttar in, med \"Marken skakar …\"", (await view()).secretHere && /Marken skakar … Något enormt har flyttat in i ditt reservat\./.test(toast), toast);
  let m = null;
  for (let i = 0; i < 20 && !m; i++) { await fix(p); m = await mammoth(); }
  check("mammuten finns på kartan", !!m, m ? `${Math.round(m.distM)} m bort` : "");
  const marker = page.locator('[data-testid="animal"][data-rarity="legendary"]');
  await marker.waitFor({ timeout: 5000 }).catch(() => undefined);
  check("på kartan: en stor diamantring med frågetecken", (await marker.count()) === 1 && (await marker.getAttribute("data-known")) === "0" && ((await marker.boundingBox())?.width ?? 0) >= 56);
  await noName("kartan");
  await page.screenshot({ path: `${OUT}/03-map-moved-in.png` });
  await marker.dispatchEvent("click"); // kan ligga utanför bilden (hemmet beror på profilens id)
  const card = await page.getByTestId("animal-card").innerText({ timeout: 3000 }).catch(() => "");
  check("kortet: \"Okänt jättedjur\"", /Okänt jättedjur/.test(card), card.replace(/\n/g, " · "));
  const cardBox = await page.getByTestId("animal-card").boundingBox();
  check("kortet på kartan har diamanttema och ligger i bild nertill", ((await page.getByTestId("animal-card").getAttribute("class"))?.includes("diamond") ?? false) && !!cardBox && cardBox.y > 400 && cardBox.width > 300, JSON.stringify(cardBox));
  await page.getByTestId("animal-card").screenshot({ path: `${OUT}/03b-map-card.png` }).catch((e) => check("skärmbild av kortet", false, String(e)));
  await noName("djurkortet");
  await page.mouse.click(60, 300);

  // Mina djur efter inflyttningen (före fotot): fortfarande frågetecken, med "Finns i ditt reservat". Sidan läses om: promenaden pausas
  // och återupptas, och den simulerade klockan förs vidare.
  const simT = await page.evaluate(() => window.__simT);
  await page.goto(base + "/fieldbook");
  await page.getByTestId("fb-secret").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => /Finns i ditt reservat/.test(document.querySelector('[data-testid="fb-secret"]')?.textContent ?? ""), null, { timeout: 5000 }).catch(() => undefined);
  const movedIn = await page.getByTestId("fb-secret").innerText();
  check("Mina djur efter inflyttning: frågetecken och \"Finns i ditt reservat\", ingen bild", /Finns i ditt reservat/.test(movedIn) && (await page.getByTestId("fb-secret").locator("img").count()) === 0, movedIn.replace(/\n/g, " "));
  await noName("Mina djur efter inflyttning");
  // Mina reservat: det hemliga djuret är okänt och går inte att namnge före fotot. Ett namn från tiden före den regeln visas ändå (Per 2026-12-30).
  await page.goto(base + "/reserves");
  const pet = page.getByTestId("resident-unknown").filter({ hasText: "Okänt jättedjur" });
  await pet.waitFor({ timeout: 10000 });
  check("Mina reservat: ett okänt jättedjur utan bild", (await pet.count()) === 1 && (await pet.locator("img").count()) === 0);
  await noName("Mina reservat efter inflyttning");
  check("Mina reservat: okända djur säger Inte fotat än, utan Ge namn", /Inte fotat än/.test(await pet.innerText()) && (await page.getByTestId("reserves-unknown").count()) === 1);
  await page.screenshot({ path: `${OUT}/02d-reserves-unknown.png`, fullPage: true });
  await page.evaluate(async () => { const s = window.__animalGo; await s.nameResident(s.getView().residents.find((r) => r.size === "giant").id, "Bamse"); });
  await page.getByTestId("resident-unknown").filter({ hasText: "Bamse" }).waitFor({ timeout: 3000 });
  await noName("Mina reservat med namn");
  await page.screenshot({ path: `${OUT}/02c-reserves-named.png`, fullPage: true });
  await page.goto(base + "/fieldbook");
  await page.screenshot({ path: `${OUT}/02b-list-moved-in.png`, fullPage: true });
  await page.goto(base + "/");
  await noName("startsidan efter inflyttning");
  await page.goto(base + "/walk"); // en pausad promenad återupptas av sig själv
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  await page.evaluate((t) => { window.__simT = t; window.__animalGo.useClock(() => window.__simT); }, simT);
  for (let i = 0; i < 120 && !(await mammoth()); i++) { await fix(p); if (i % 5 === 0) await page.waitForTimeout(100); }
  check("promenaden fortsätter efter omläsningen, mammuten finns kvar", (await view()).stage === "walking" && !!(await mammoth()), (await view()).stage);
  await page.locator('[data-testid="animal"][data-rarity="legendary"]').dispatchEvent("click");
  const namedCard = await page.getByTestId("animal-card").innerText({ timeout: 3000 }).catch(() => "");
  check("kortet på kartan visar djurets namn", /^Bamse/.test(namedCard) && /Okänt jättedjur/.test(namedCard), namedCard.replace(/\n/g, " · "));
  await noName("djurkortet med namn");
  await page.screenshot({ path: `${OUT}/03c-map-named.png` });
  // Djuret bor i reservatet: grön ring, namnet på kartan, och inget Ge namn före fotot (Per 2026-12-30).
  const homeMark = page.locator('[data-testid="animal"][data-rarity="legendary"]');
  check("på kartan: märkt som boende, med namnet bredvid", (await homeMark.getAttribute("data-resident")) === "1" && (await homeMark.locator(".aname").textContent()) === "Bamse" && /Bor i ditt reservat/.test(namedCard));
  check("på kartan: inget Ge namn före fotot", (await page.getByTestId("card-name").count()) === 0 && !/Fota det/.test(namedCard));

  // Kameran: gå mot mammuten och ta skärmbilder på 100, 50, 20 och 10 m; fota på 10 m.
  const walkTo = async (dM) => {
    for (let i = 0; i < 1500; i++) {
      m = await mammoth();
      // Avståndet som sessionen ser (filtrerad GPS), inte den råa punkten.
      const d = m.distM;
      if (d <= dM - 1) return d;
      p = destPoint(p, Math.min(1.3, Math.max(0.3, d - dM + 1.5)), bearingTo(p, m));
      await fix(p);
    }
    return (await mammoth()).distM;
  };
  // Vanliga djur inom fotoavståndet (30 m) går före mammuten (regeln i pickPhotoTarget, testas i mammoth.test.ts). Här ska bara mammuten
  // fotograferas, så de andra djuren i närheten tas bort ur testvärlden.
  const onlyMammoth = () => page.evaluate(() => { const e = window.__animalGo.engine; if (e) e.s.active = e.s.active.filter((a) => a.species === "mammoth"); });
  const shoot = async (dM, file) => {
    const d = await walkTo(dM);
    await onlyMammoth();
    for (let i = 0; i < 5; i++) await fix(p, 300);
    const v = await view();
    check(`kameraknappen gäller mammuten på ${dM} m`, v.photoTarget?.id === m.id && v.photoTarget.ready, `${Math.round(d)} m, mål ${v.photoTarget?.id ?? "inget"}`);
    await page.getByTestId("camera-btn").click({ timeout: 5000 });
    await page.getByTestId("camera").waitFor({ timeout: 3000 });
    await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0, null, { timeout: 10000 });
    for (let i = 0; i < 40; i++) { await aim(bearingTo(p, await mammoth())); await fix(p, 100); await page.waitForTimeout(40); }
    await page.screenshot({ path: `${OUT}/${file}` });
    return d;
  };
  const closeCam = async () => { await page.getByRole("button", { name: "Stäng kameran" }).click().catch(() => page.locator(".cam-bottom .xbtn").click()); await page.getByTestId("camera").waitFor({ state: "detached", timeout: 3000 }); };
  await shoot(100, "04-camera-100m.png");
  const hint100 = await page.getByTestId("cam-hint").innerText().catch(() => "");
  check("på 100 m: inga 20 m-texter", !/20 m/.test(hint100), hint100);
  await closeCam();
  await shoot(50, "05-camera-50m.png"); await closeCam();
  await shoot(20, "06-camera-20m.png"); await closeCam();
  await shoot(10, "07-camera-10m.png");
  const seen = page.evaluate(() => new Promise((ok) => {
    const t0 = performance.now();
    const look = () => { const n = document.querySelector(".pm-label.named.diamond .pm-name"); if (n) return ok(n.textContent); if (performance.now() - t0 > 5000) return ok(""); requestAnimationFrame(look); };
    look();
  }));
  await page.getByTestId("shutter").click();
  const named = await seen;
  check("fotoögonblicket visar namnet med diamantring", named === "Ullhårig noshörning", named);
  await page.getByTestId("result-ok").waitFor({ timeout: 10000 });
  await page.screenshot({ path: `${OUT}/08-result.png` });
  await page.getByTestId("result-ok").click();
  for (let i = 0; i < 30; i++) await fix(p);
  check("mammuten stannar kvar efter fotot", !!(await mammoth()) && (await mammoth()).state !== "gone");
  // Efter fotot går djuret att namnge, från kortet på kartan och i Mina reservat.
  await homeMark.dispatchEvent("click");
  await page.getByTestId("card-name").click({ timeout: 5000 });
  check("namnrutan: Spara är avstängd tills namnet är ändrat", await page.getByTestId("pet-save").isDisabled());
  await page.getByTestId("pet-input").fill("Bruno");
  // Tangentbordet på en iPhone lämnar cirka 365 px under statusfältet: djuret, fältet och knapparna ska rymmas där.
  const box = await page.locator(".modal").boundingBox(), saveBox = await page.getByTestId("pet-save").boundingBox();
  check("namnrutan ligger överst och ryms ovanför tangentbordet", box.y < 40 && box.height <= 365 && saveBox.y + saveBox.height <= box.y + box.height, `y ${Math.round(box.y)}, höjd ${Math.round(box.height)}`);
  await page.screenshot({ path: `${OUT}/08b-name.png` });
  await page.getByTestId("pet-save").click();
  await page.getByTestId("pet-input").waitFor({ state: "detached", timeout: 3000 });
  check("namnet byts direkt på kartan", (await homeMark.locator(".aname").textContent()) === "Bruno");
  await page.evaluate(() => window.__animalGo.onPageHide?.());
  await page.goto(base + "/reserves");
  const bruno = page.getByTestId("resident").filter({ hasText: "Bruno" });
  await bruno.waitFor({ timeout: 10000 });
  check("Mina reservat efter fotot: namnet finns kvar efter omladdning, med bild och Byt namn", (await bruno.locator("img").count()) === 1 && /Byt namn/.test((await bruno.getAttribute("aria-label")) ?? ""));

  // Efter fotot: Mina djur med bild och namn, räknaren 1 av alla + 1.
  await page.goto(base + "/fieldbook");
  await page.getByTestId("fb-plus").waitFor({ timeout: 10000 }).catch(() => undefined);
  const after = await page.getByTestId("fb-secret").innerText();
  check("Mina djur efter fotot: bild och namn", /Ullhårig noshörning/.test(after) && (await page.getByTestId("fb-secret").locator("img").count()) === 1, after.replace(/\n/g, " "));
  const fbHead = await page.getByTestId("fieldbook-head").innerText();
  check(`räknaren: av ${TOTAL} och "+1" i diamant`, new RegExp(`av ${TOTAL} arter`).test(fbHead) && !new RegExp(String(TOTAL + 1)).test(fbHead) && (await page.getByTestId("fb-plus").innerText()) === "+1", fbHead.replace(/\n/g, " "));
  await page.screenshot({ path: `${OUT}/09-list-after-photo.png`, fullPage: true });

  // Alla vanliga arter och det hemliga djuret: TOTAL/TOTAL + 1, aldrig fler än TOTAL.
  await page.evaluate(async () => {
    const s = window.__animalGo, pid = s.getView().profile.id, repo = s.d.repo;
    const ids = ["squirrel", "hare", "roe_deer", "red_fox", "hedgehog", "badger", "beaver", "wild_boar", "moose", "capercaillie", "otter", "lynx", "wolf", "brown_bear", "reindeer", "white_tailed_eagle", "cat", "red_deer", "perch", "pike", "roach", "bream", "zander", "brown_trout", "salmon", "rainbow_trout"];
    let k = 0;
    for (const sp of ids) await repo.addObservation({ id: `t${k}`, profileId: pid, walkId: "w", animalId: `a${k}`, species: sp, photoId: `ph${k}`, stars: 1, distM: 10, tMs: Date.UTC(2026, 5, 2) + k++ * 1000, lat: 59.4, lon: 13.4 });
  });
  await page.goto(base + "/");
  // Promenaden är gammal enligt den simulerade klockan: appen frågar först om den ska fortsätta eller avslutas.
  await page.getByTestId("stale-end").click({ timeout: 10000 });
  await openStats(page);
  const stat = await page.getByTestId("stat-species").innerText();
  check(`startsidan: ${TOTAL}/${TOTAL} + 1`, new RegExp(`^${TOTAL}/${TOTAL}\\s*\\+1`).test(stat.trim()), stat.replace(/\n/g, " "));
  await page.screenshot({ path: `${OUT}/10-home-all.png` });
  await page.goto(base + "/fieldbook");
  await page.getByTestId("fb-plus").waitFor({ timeout: 10000 }).catch(() => undefined);
  check(`Mina djur: ${TOTAL} av ${TOTAL} och +1`, new RegExp(`${TOTAL} av ${TOTAL} arter`).test(await page.getByTestId("fieldbook-head").innerText()) && (await page.getByTestId("fb-plus").count()) === 1);
} catch (e) {
  check("inga undantag", false, String(e?.stack ?? e));
}
await done();
