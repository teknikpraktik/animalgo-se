// Spelloopen i headless Chromium (steg 5): starta promenad, gå en slinga → reservat, gå fram till ett djur, fotografera, starta om → data
// finns kvar. GPS:en är MOCKAD: fixar matas genom sessionens injektionshake (samma väg som riktig GPS, genom filtret) med en simulerad klocka,
// så att 10 minuters promenad tar några sekunder. Kameran är Chromiums fejkade kamera.
import { destPoint } from "./geo.mjs";
import { openStats, setup, START } from "./lib.mjs";
/** Samlingens vanliga arter (ALL_SPECIES): 18 på land och 8 fiskar. Det hemliga djuret räknas inte. */
const TOTAL = 26;

const OUT = process.env.E2E_OUT ?? "e2e/out/walk";
// Webbläsarens egen platsbevakning stängs av: all GPS kommer via injektionen med den simulerade klockan (annars blandas två klockor).
const { base, ctx, page, check, done } = await setup({ out: OUT, init: () => {
  try { localStorage.setItem("animal-go.debug", "on"); } catch {}
  try { navigator.geolocation.watchPosition = () => 0; navigator.geolocation.clearWatch = () => undefined; } catch {}
} });

// Fast simulerad starttid (dagtid i juni): samma tidsfönster och djur vid varje körning, så att testet är reproducerbart.
const T0 = Date.UTC(2026, 5, 1, 8, 0, 0);
const clock = () => page.evaluate((t) => { window.__simT = t; window.__animalGo.useClock(() => window.__simT); }, T0);
/** Ett steg: flytta simulerad tid `ms` framåt och mata en fix. */
const fix = (p, ms = 1000) => page.evaluate(([p, ms]) => {
  window.__simT += ms;
  window.__animalGo.injectGps({ type: "fix", receivedAtMs: window.__simT, fix: { latitude: p.latitude, longitude: p.longitude, accuracyM: 5, timestampMs: window.__simT, speedMps: null, headingDeg: null } });
}, [p, ms]);
const view = () => page.evaluate(() => { const v = window.__animalGo.getView(); return { stage: v.stage, reserves: v.reserves.length, area: v.totalAreaM2, animals: v.animals, photoTarget: v.photoTarget, species: v.collection.species.length, track: v.track.length, env: v.env, pos: v.pos }; });
async function walkLine(from, bearing, dist, speed = 1.3) {
  let p = from;
  for (let d = 0; d < dist; d += speed) { p = destPoint(p, speed, bearing); await fix(p); }
  return p;
}

try {
  await page.goto(base + "/");
  await page.waitForFunction(() => !!window.__animalGo, null, { timeout: 10000 });
  await page.getByTestId("home-start").click();
  // Webbläsarläge (inte installerad): varningen visas, spela ändå.
  await page.getByTestId("play-anyway").click({ timeout: 5000 });
  await page.waitForURL("**/walk/");
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  check("promenaden startar och kartan visas", (await view()).stage === "walking");
  await clock();

  // Kompass upp: telefonen plant med överkanten mot väster (alpha 90) ⇒ kartan vrids till 270°. Knappen växlar till norr upp och tillbaka.
  const compass = (alpha) => page.evaluate((a) => window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: a, beta: 10, gamma: 0, absolute: true })), alpha);
  const mapBearing = () => page.evaluate(() => Number(document.querySelector('[data-testid="map"]')?.dataset.bearing ?? "NaN"));
  const wrapDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  for (let i = 0; i < 30; i++) { await compass(90); await page.waitForTimeout(50); }
  {
    // Skalstocken, Avsluta och kompassknappen ligger på samma mittlinje (±3 px).
    const mid = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b ? b.y + b.height / 2 : NaN; };
    const [a, c] = [await mid(".maplibregl-ctrl-scale"), await mid('[data-testid="follow"]')];
    check("skalstock och kompassknapp på samma höjd", Math.abs(a - c) <= 3, `${a.toFixed(1)} / ${c.toFixed(1)}`);
    check("ingen Avsluta-knapp på kartan", (await page.locator('.controls [data-testid="end"]').count()) === 0);
    // Underkanten: skalstocken och kamera-/stå still-knappen slutar inom layoutytan (iOS ritar inget under den; Per, iPhone 16e).
    const bottoms = await page.evaluate(() => [".maplibregl-ctrl-scale", ".controls"].map((s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? NaN).concat(innerHeight));
    check("skalstock och kameraknapp syns ovanför underkanten", bottoms[0] <= bottoms[2] && bottoms[1] <= bottoms[2], bottoms.map(Math.round).join(" / "));
    check("ingen nivårad på kartan", (await page.locator('.levelbar').count()) === 0);
  }
  check("kartan vrids efter kompassen (kompass upp)", wrapDiff(await mapBearing(), 270) < 5, `bäring ${await mapBearing()}`);
  const needleDeg = await page.evaluate(() => { const m = /rotate\((-?[\d.]+)deg\)/.exec(document.querySelector(".compassbtn .needle")?.getAttribute("style") ?? ""); return m ? Number(m[1]) : NaN; });
  check("kompassknappens nål pekar mot norr på kartan", wrapDiff(needleDeg, 90) < 5, `${needleDeg}°`);
  // Norr upp finns i menyn (tillsammans med ljudet).
  await page.getByTestId("menu").click();
  await page.getByTestId("orient-north").click();
  check("menyn visar vald kartriktning", (await page.getByTestId("orient-north").getAttribute("aria-checked")) === "true" && (await page.getByTestId("orient-compass").getAttribute("aria-checked")) === "false");
  await page.getByTestId("menu").click();
  await page.waitForTimeout(1200);
  check("norr upp (i menyn) vrider tillbaka kartan", wrapDiff(await mapBearing(), 0) < 3, `bäring ${await mapBearing()}`);
  await page.getByTestId("menu").click();
  await page.getByTestId("orient-compass").click();
  await page.getByTestId("menu").click();
  for (let i = 0; i < 30; i++) { await compass(0); await page.waitForTimeout(30); }

  // En slinga 130 × 130 m (medurs) från START.
  let p = { latitude: START.latitude, longitude: START.longitude };
  await fix(p);
  for (const b of [0, 90, 180, 270]) p = await walkLine(p, b, 130);
  for (let i = 0; i < 12; i++) await fix(p);
  await page.waitForTimeout(500);
  {
    // Spåret där man gått ritas på kartan och slutar vid spelaren.
    const tr = await page.evaluate(() => { const v = window.__animalGo.getView(); return { n: v.track.length, pos: v.pos }; });
    check("spåret bakom spelaren finns (minst 50 punkter)", tr.n >= 50, `${tr.n} punkter`);
  }
  let v = await view();
  check("slingan blir ett reservat", v.reserves === 1, `${(v.area / 10_000).toFixed(2)} ha`);
  check("arealen stämmer (±15 %)", Math.abs(v.area / 16_900 - 1) < 0.15, `${Math.round(v.area)} m²`);
  await page.screenshot({ path: `${OUT}/01-reserve.png` });
  check("terrängen är inläst", v.env === "ok", v.env);

  // Gå tills ett djur dyker upp.
  for (let leg = 0; leg < 30 && !(await view()).animals.length; leg++) p = await walkLine(p, [0, 90, 180, 270][leg % 4], 120);
  v = await view();
  check("ett djur dyker upp på kartan", v.animals.length > 0, v.animals.map((a) => a.species).join(","));
  await page.waitForSelector('[data-testid="animal"]', { timeout: 5000 });
  await page.screenshot({ path: `${OUT}/02-animal.png` });

  // Gå fram i vanlig gångtakt (1,3 m/s; smygandet är borttaget) tills kameran blir aktiv; om djuret flyr, prova nästa.
  let target = null;
  for (let tries = 0; tries < 6 && !target; tries++) {
    v = await view();
    const a = v.animals.find((x) => x.state !== "flee" && x.state !== "gone");
    if (!a) { p = await walkLine(p, 90, 150); continue; }
    for (let i = 0; i < 600; i++) {
      v = await view();
      const cur = v.animals.find((x) => x.id === a.id);
      if (!cur || cur.state === "flee" || cur.state === "gone") break;
      // Kameraknappen gäller fotomålet, som kan vara ett annat djur än det vi går mot (beror på världens tidsfönster).
      if (v.photoTarget?.ready) { target = v.animals.find((x) => x.id === v.photoTarget.id) ?? cur; break; }
      const dLat = cur.lat - p.latitude, dLon = cur.lon - p.longitude;
      const dist = Math.hypot(dLat * 111320, dLon * 111320 * Math.cos((p.latitude * Math.PI) / 180));
      if (dist > 6) { const k = 1.3 / dist; /* gångtakt (GPS-fart 1,3 m/s), sedan stanna */ p = { latitude: p.latitude + dLat * k, longitude: p.longitude + dLon * k }; }
      await fix(p);
    }
  }
  check("gå fram i gångtakt ger aktiv kameraknapp", !!target);
  if (target) { const d = (await view()).animals.find((x) => x.id === target.id)?.distM ?? 0; check("kameraknappen kommer inom 30 m, utan att stå still (Per)", d > 6 && d <= 30.5, `${Math.round(d)} m`); }
  if (target) {
    // Tips första gången ett djur syns, och kortet när man trycker på djuret (arten är okänd tills den fotograferats).
    // Barnläget visar inga tipsrutor; vuxenläget (2026-12-25) en kort förklaring av frågeteckenringen, en gång per telefon.
    const kindWas = await page.evaluate(() => window.__animalGo.getView().profile?.kind);
    await page.evaluate(async () => { localStorage.removeItem("animal-go.hint.animal"); localStorage.removeItem("animal-go.hint.trail"); await window.__animalGo.updateProfile({ kind: "child" }); });
    await page.waitForTimeout(1500);
    check("barnläget: inga tipsrutor på skärmen", (await page.locator(".toast.hint:not(.intro-offer)").count()) === 0);
    await page.evaluate(async () => { localStorage.removeItem("animal-go.hint.animal"); localStorage.removeItem("animal-go.hint.trail"); await window.__animalGo.updateProfile({ kind: "adult" }); });
    // Rösten i barnläget kan ha en replik kvar för skärmläsare i upp till 7 s; förklaringen kommer när den är borta.
    const adultHint = await page.getByTestId("hint").innerText({ timeout: 12000 }).catch(() => "");
    check("vuxenläget: förklaringen av ringen visas som text", /Ringen med frågetecken är ett djur/.test(adultHint), adultHint);
    await page.getByTestId("hint").click().catch(() => {});
    await page.evaluate(async (k) => { await window.__animalGo.updateProfile({ kind: k }); }, kindWas ?? "adult");
    await page.locator(`[data-testid="animal"][data-id="${target.id}"]`).click({ force: true });
    const card = await page.getByTestId("animal-card").innerText({ timeout: 3000 }).catch(() => "");
    check("tryck på djuret visar ett kort (okänt djur, avstånd)", /Okänt/.test(card) && /m bort/.test(card), card.replace(/\n/g, " · "));
    // Närmaste djuret kan vara en besökare eller det som just flyttade in: grön ring och Ge namn finns bara på det som bor här.
    const lives = await page.evaluate((id) => window.__animalGo.getView().residents.some((r) => r.id === id), target.id);
    const ring = await page.locator(`[data-testid="animal"][data-id="${target.id}"]`).getAttribute("data-resident"), nameBtn = await page.getByTestId("card-name").count();
    check("grön ring och Ge namn finns på djur som bor i reservatet, inte på besökare", ring === (lives ? "1" : "0") && nameBtn === (lives ? 1 : 0), `${lives ? "bor här" : "besökare"}, ring ${ring}, knapp ${nameBtn}`);
    check("tryck på djuret stänger inte av följ mig", (await page.getByTestId("follow").getAttribute("aria-pressed")) === "true");
    // Ett tryck på kartan utanför kortet stänger det (Per).
    await page.mouse.click(60, 300);
    await page.waitForTimeout(300);
    check("tryck utanför djurkortet stänger det", (await page.getByTestId("animal-card").count()) === 0);
  }
  if (target) {
    // Kameraknappen är ljusgrön och går att trycka på redan när djuret är nära (Per).
    await page.getByTestId("camera-btn").waitFor({ timeout: 5000 });
    const btn = await page.getByTestId("camera-btn").evaluate((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), svg: !!b.querySelector("svg"), dis: b.disabled, bg: getComputedStyle(b).backgroundColor }; });
    check("kameraknappen är en rund knapp med kamerasymbol, inte ljusgrön, och aktiv (Per)", btn.svg && btn.w === btn.h && btn.bg !== "rgb(169, 236, 116)" && !btn.dis, JSON.stringify(btn));
    await page.screenshot({ path: `${OUT}/02c-camera-button.png` });
    await page.waitForSelector('[data-testid="camera-btn"][data-why="ready"]', { timeout: 5000 });
    check("kameraknappen avslöjar inte arten (Per)", (await page.getByTestId("camera-btn").getAttribute("aria-label")) === "Kamera" && (await page.getByTestId("camera-btn").innerText()).trim() === "", await page.getByTestId("camera-btn").getAttribute("aria-label"));
    // Telefonen riktas mot djuret (kompass = bäringen).
    const bearing = (Math.atan2((target.lon - p.longitude) * Math.cos((p.latitude * Math.PI) / 180), target.lat - p.latitude) * 180) / Math.PI;
    const aim = () => page.evaluate((yaw) => {
      const a = ((360 - yaw) % 360 + 360) % 360;
      window.dispatchEvent(new DeviceOrientationEvent("deviceorientationabsolute", { alpha: a, beta: 90, gamma: 0, absolute: true }));
      window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", { alpha: a, beta: 90, gamma: 0, absolute: false }));
    }, bearing);
    await page.getByTestId("camera-btn").click({ timeout: 10000 });
    // Ett tryck öppnar kameran direkt (ingen uppräkning längre, Per 2026-12-04).
    await page.getByTestId("camera").waitFor({ timeout: 2000 });
    check("ett tryck öppnar kameran direkt", true);
    await page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0, null, { timeout: 10000 });
    for (let i = 0; i < 60; i++) { await aim(); await fix(p, 100); await page.waitForTimeout(50); }
    check("kameravyn öppnas på samma sida", page.url().endsWith("/walk/"));
    await page.screenshot({ path: `${OUT}/03-camera.png` });
    // Fotoögonblicket (plan fas 3, 1E): frågetecknet tonas över i artens namn med en ljusring (ny art), sedan resultatrutan.
    // Bevakas i sidan (varje bildruta), eftersom namnet kan visas kort om sparandet dröjer.
    const seen = page.evaluate(() => new Promise((ok) => {
      const t0 = performance.now();
      const look = () => {
        const n = document.querySelector(".pm-label.named.ring .pm-name");
        if (n) return ok({ named: n.textContent, early: !!document.querySelector('[data-testid="result-ok"]') });
        if (performance.now() - t0 > 5000) return ok({ named: "", early: !!document.querySelector('[data-testid="result-ok"]') });
        requestAnimationFrame(look);
      };
      look();
    }));
    await page.getByTestId("shutter").click();
    const { named, early } = await seen;
    check("fotoögonblicket visar artens namn med ljusring före resultatrutan", named.length > 1 && !early, `${named} early=${early}`);
    await page.getByTestId("result-ok").waitFor({ timeout: 10000 });
    check("fotoögonblicket är borta när resultatrutan visas", !(await page.getByTestId("photo-moment").isVisible()));
    const res = await page.locator(".modal").innerText().catch(() => "");
    check("första fotot: Ny art! och \"Din/Ditt första fotograferade …\", utan betyg och poäng", /Ny art!/.test(res) && /(Din|Ditt) första fotograferade \S+\./.test(res) && !/★|poäng/.test(res), res.replace(/\n/g, " "));
    await page.screenshot({ path: `${OUT}/04-result.png` });
    await page.getByTestId("result-ok").click();
    // Tidigare fotograferad: djuret visas med en bild i en ring och går att fotografera igen, utan att räknas igen.
    await fix(p, 100);
    const caught = await page.locator('[data-testid="animal"][data-caught="1"] .caught img').first().getAttribute("src", { timeout: 5000 }).catch(() => null);
    check("ett fotograferat djur visas som fångat (bild i en ring)", !!caught && caught.startsWith("/animals/"), caught ?? "");
    // Bocken är liten och sitter nere till höger, innanför ringen, så att den inte skymmer djuret (Per 2026-12-30; förut mitt i).
    const tick = await page.evaluate(() => { const r = document.querySelector('[data-testid="animal"][data-caught="1"] .caught'); const i = r?.querySelector("i"); if (!r || !i) return null; const a = r.getBoundingClientRect(), b = i.getBoundingClientRect(); const cx = a.x + a.width / 2, cy = a.y + a.height / 2; return { dx: b.x + b.width / 2 - cx, dy: b.y + b.height / 2 - cy, r: a.width / 2, t: b.width / 2 }; });
    check("bocken sitter i ringens nedre högra kant och skymmer inte djuret", !!tick && tick.dx - tick.t > 0 && tick.dy - tick.t > 0 && Math.hypot(tick.dx, tick.dy) + tick.t <= tick.r + 2, JSON.stringify(tick));
    await page.screenshot({ path: `${OUT}/04b-caught.png` });
    // Efter fotot går djuret iväg och tonar bort (Per): det kan inte fotograferas igen, och kameraknappen försvinner för det.
    const after = await view();
    const me = after.animals.find((x) => x.id === target.id);
    check("efter fotot går djuret iväg", !me || me.state === "leave" || me.state === "gone", me?.state ?? "borta");
    check("kameraknappen gäller inte längre det fotograferade djuret", after.photoTarget?.id !== target.id);
    // Att djuret sedan försvinner prövas i enhetstestet (world.test.ts); här blandas simulerad och verklig tid.
    // Arten är en hemlighet (Per): också när arten är fotograferad visas andra djur som frågetecken på kartan.
    const marks = await page.evaluate(() => [...document.querySelectorAll('[data-testid="animal"]')].filter((m) => m.dataset.caught !== "1").map((m) => m.dataset.known + (m.querySelector(".qring") ? "?" : "")));
    check("alla djur som inte är fotograferade visas som frågetecken", marks.every((x) => x === "0?"), marks.join(","));
    const col = await page.evaluate(() => window.__animalGo.getView().collection);
    check("samlingen: 1 art, 1 individ, 1 foto", col.species.length === 1 && col.individuals === 1 && col.photos === 1, JSON.stringify(col));
  }
  const sounds = await page.evaluate(() => (window.__animalGo.currentLog()?.data.entries ?? []).filter((e) => e.k === "sound").map((e) => e.d.kind));
  check("ljudregin ger ljud (närhet, belöning)", sounds.length > 0 && sounds.includes("chime"), sounds.slice(0, 8).join(","));
  await page.getByTestId("menu").click();
  const menuTxt = await page.getByTestId("menu-panel").innerText();
  check("rullgardinsmenyn har Mina djur, inställningar, huvudmeny och avsluta", ["Mina djur", "Mina reservat", "Inställningar", "Huvudmeny"].every((x) => menuTxt.includes(x)) && !/Fältdagbok/.test(menuTxt) && (await page.getByTestId("end").isVisible()));
  check("ljud av/på finns i menyn som brytare", await page.getByTestId("sound").isVisible() && (await page.getByTestId("sound").getAttribute("role")) === "switch");
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/07-menu.png` });
  // Karta och fältdagbok är de två huvudlägena (Per): från menyn till fältdagboken, och tillbaka leder till kartan, inte startsidan.
  await page.getByRole("menuitem", { name: "Mina djur" }).click();
  await page.waitForURL("**/fieldbook/");
  check("sidrubriken heter Mina djur", (await page.locator("h1").first().innerText()).trim() === "Mina djur");
  check("tillbaka från fältdagboken heter \"Tillbaka till kartan\" under en promenad", (await page.getByTestId("page-back").getAttribute("aria-label")) === "Tillbaka till kartan");
  await page.getByTestId("page-back").click();
  await page.waitForURL("**/walk/", { timeout: 5000 }).catch(() => undefined);
  check("tillbaka från fältdagboken leder till kartan", page.url().endsWith("/walk/") && (await view()).stage === "walking", page.url());
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  // Mina reservat (Per): ytan på kartan visar reservatets egen storlek och leder till Mina reservat med nivåstegen.
  const chipTxt = await page.getByTestId("area").innerText();
  check("kartans yta visar reservatets storlek", /^1,\d ha$/.test(chipTxt.trim()), chipTxt);
  await page.getByTestId("area").click();
  await page.waitForURL(/\/reserves\/#r=/, { timeout: 5000 }).catch(() => undefined);
  await page.getByTestId("level-ladder").waitFor({ timeout: 5000 });
  const resHead = await page.getByTestId("reserves-head").innerText();
  check("ett tryck på ytan öppnar Mina reservat med reservatets storlek och nivåstegen", (await page.locator("h1").first().innerText()).trim() === "Mina reservat" && resHead.includes(chipTxt.trim()) && (await page.locator('[data-testid^="ladder-step-"]').count()) === 7, resHead.replace(/\n/g, " "));
  check("under 2 ha: ingen nivå än, och det som saknas till nivå 1 visas", /Ingen nivå än/.test(resHead) && /0,\d ha kvar till nivå 1/.test(resHead), resHead.replace(/\n/g, " "));
  check("storlekarna i skala med ditt reservat och en fotbollsplan", (await page.getByTestId("size-me").count()) === 1 && /fotbollsplan/.test(await page.getByTestId("size-squares").innerText()));
  await page.locator('[data-testid="reserves-map"] [data-testid="map"][data-loaded="true"]').waitFor({ timeout: 10000 });
  check("Mina reservat visar reservaten på en karta och i en lista", (await page.getByTestId("reserve-row").count()) === 1);
  // Namn på djuren som har flyttat in (Per 2026-12-30).
  const pet = page.getByTestId("resident").first();
  check("Mina reservat visar djuret som har flyttat in, med Ge namn", (await page.getByTestId("resident").count()) >= 1 && /Ge namn/.test(await pet.innerText()));
  await pet.click();
  check("namnrutan: Spara är avstängd tills namnet är ändrat", await page.getByTestId("pet-save").isDisabled());
  await page.getByTestId("pet-input").fill("Kurre");
  // Tangentbordet på en iPhone lämnar cirka 365 px under statusfältet: djuret, fältet och knapparna ska rymmas där (Per 2026-12-30).
  const nameBox = await page.locator(".modal").boundingBox(), saveBox = await page.getByTestId("pet-save").boundingBox();
  check("namnrutan ligger överst och ryms ovanför tangentbordet", nameBox.y < 40 && nameBox.height <= 365 && saveBox.y + saveBox.height <= nameBox.y + nameBox.height, `y ${Math.round(nameBox.y)}, höjd ${Math.round(nameBox.height)}`);
  await page.screenshot({ path: `${OUT}/06c-name.png` });
  await page.getByTestId("pet-save").click();
  await page.getByTestId("pet-input").waitFor({ state: "detached", timeout: 3000 });
  check("djuret visas med sitt namn och går att byta namn på", /Kurre/.test(await pet.innerText()) && /Byt namn/.test((await pet.getAttribute("aria-label")) ?? ""), (await pet.innerText()).replace(/\n/g, " · "));
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/06b-reserves.png`, fullPage: true });
  await page.getByTestId("page-back").click();
  await page.waitForURL("**/walk/", { timeout: 5000 }).catch(() => undefined);
  check("tillbaka från Mina reservat leder till kartan", page.url().endsWith("/walk/"), page.url());
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  const before = await view();

  // Omstart: appen öppnas igen på startsidan. En promenad som är igång öppnas direkt (ingen paus), med reservat, spår och arter kvar.
  // Testets simulerade klocka ligger i juni, så promenaden räknas som gammal (> 3 h): först frågas Fortsätt/Avsluta.
  await page.goto(base + "/");
  await page.getByTestId("stale-continue").waitFor({ timeout: 10000 }).catch(() => undefined);
  check("efter långt uppehåll: frågan Fortsätt/Avsluta visas", (await page.getByTestId("stale-continue").count()) === 1 && (await page.getByTestId("stale-end").count()) === 1);
  await page.getByTestId("stale-continue").click().catch(() => undefined);
  await page.waitForURL("**/walk/", { timeout: 10000 }).catch(() => undefined);
  await page.waitForFunction(() => window.__animalGo?.getView().stage === "walking", null, { timeout: 10000 }).catch(() => undefined);
  const after = await view();
  check("Fortsätt öppnar promenaden och den är igång direkt (ingen paus)", page.url().endsWith("/walk/") && after.stage === "walking", `${page.url()} ${after.stage}`);
  check("efter omstart: djurets namn finns kvar", await page.evaluate(() => window.__animalGo.getView().residents.some((r) => r.name === "Kurre")));
  check("efter omstart: reservat, spår och arter finns kvar", after.reserves === before.reserves && after.track === before.track && after.species === before.species, `reservat ${after.reserves}, spår ${after.track}, arter ${after.species}`);
  await clock();
  await page.getByTestId("menu").click();
  await page.getByTestId("end").click();
  await page.getByTestId("end-confirm").click();
  await page.getByTestId("summary").waitFor({ timeout: 5000 }).catch(() => undefined);
  check("promenaden avslutas med en sammanfattning", (await view()).stage === "idle" && /km/.test(await page.getByTestId("summary").innerText().catch(() => "")), (await page.getByTestId("summary").innerText().catch(() => "")).replace(/\n/g, " "));
  await page.screenshot({ path: `${OUT}/08-summary.png` });
  await page.goto(base + "/");
  await openStats(page);
  const stats = await page.getByTestId("stats").innerText({ timeout: 5000 });
  check("startsidan visar fotograferade arter och reservatsyta, inga poäng", new RegExp(`1/${TOTAL}\\s+Fotograferade arter\\s+1 individ\\b`).test(stats) && /ha\s+Största reservatet/.test(stats) && !/poäng/.test(stats), stats.replace(/\n/g, " "));
  await page.keyboard.press("Escape");
  // Fältdagboken: arten är funnen, fotot går att öppna i stort format.
  await page.getByTestId("home-fieldbook").click();
  await page.waitForURL("**/fieldbook/");
  await page.waitForFunction((n) => new RegExp(`1/${n}|1 av ${n}`).test(document.querySelector('[data-testid="fieldbook-head"]')?.textContent ?? ""), TOTAL, { timeout: 5000 }).catch(() => undefined);
  const head = await page.getByTestId("fieldbook-head").innerText({ timeout: 5000 });
  check("fältdagboken räknar upptäckta arter, utan titel och poäng", new RegExp(`1 av ${TOTAL} arter fotograferade`).test(head) && !/Nykomling|poäng| p\b/.test(head), head.replace(/\n/g, " "));
  const found = page.locator(".fbcell.found");
  // De vanliga arterna (alla utom en är silhuetter) och sist det hemliga djuret: en diamantruta med bara ett frågetecken, ingen bild och inget namn.
  check("den fotograferade arten är funnen, resten silhuetter", (await found.count()) === 1 && (await page.locator(".fbcell.missing:not(.secret)").count()) === TOTAL - 1);
  const secret = page.getByTestId("fb-secret");
  const secretHtml = await secret.evaluate((el) => el.outerHTML);
  check("sist en diamantruta: frågetecken och \"Hemligt djur\", ingen bild, inget namn", (await page.locator(".fbgrid > *").last().getAttribute("data-testid")) === "fb-secret" && /Hemligt djur/.test(await secret.innerText()) && (await secret.locator("img").count()) === 0 && !/mammut|mammoth|noshörning|rhino/i.test(secretHtml), secretHtml.slice(0, 200));
  check(`räknaren är av ${TOTAL}, utan "+1"`, new RegExp(`1 av ${TOTAL}|1/${TOTAL}`).test(await page.getByTestId("fieldbook-head").innerText()) && (await page.getByTestId("fb-plus").count()) === 0);
  const cellTxt = await found.first().innerText();
  const missTxt = await page.locator(".fbcell.missing").first().innerText();
  check("fältdagbokens rutor: \"1 individ\" för funnen art, \"Ej upptäckt\" för saknad", /1 individ\b/.test(cellTxt) && /Ej upptäckt/.test(missTxt), `${cellTxt.replace(/\n/g, " ")} | ${missTxt.replace(/\n/g, " ")}`);
  await found.first().click();
  const det = await page.getByTestId("fb-detail").innerText({ timeout: 5000 }).catch(() => "");
  check("artens detaljvy: individer, foton och första fyndet (senaste bara en annan dag)", /Fotograferade individer\s+1\b/.test(det) && /Foton\s+1\b/.test(det) && /Första fyndet/.test(det), det.replace(/\n/g, " "));
  await page.screenshot({ path: `${OUT}/06a-fieldbook-detail.png` });
  // Om arten (2026-12-25): hopfälld, öppnas med ett tryck, två fakta, livsmiljö, aktiv tid, lyssna och läs upp.
  const about = page.getByTestId("fb-about");
  check("Om arten är hopfälld från början", (await about.getAttribute("open")) === null);
  await about.locator("summary").click();
  const aboutTxt = await about.innerText();
  check("Om arten: två fakta, livsmiljö och aktiv tid", (await about.locator(".fbabout-facts p").count()) === 2 && /Lever i/.test(aboutTxt) && /Aktiv/.test(aboutTxt), aboutTxt.replace(/\n/g, " ").slice(0, 300));
  check("högtalaren på bilden (lätet) och Läs upp i Om arten, med etiketter för skärmläsare", (await page.getByTestId("fb-listen").getAttribute("aria-label")) === "Lyssna på lätet" && (await page.getByTestId("fb-read").getAttribute("aria-label")) === "Läs upp");
  await page.screenshot({ path: `${OUT}/06d-fieldbook-about.png` });
  await about.locator("summary").click();
  await page.locator(".thumb img").first().waitFor({ timeout: 5000 });
  await page.locator(".thumb").first().click();
  await page.locator(".modal .photo").waitFor({ timeout: 5000 });
  check("fotot öppnas i stort format", true);
  await page.screenshot({ path: `${OUT}/06-fieldbook.png` });
  // Gamla länkar till fältdagbokens reservatsflik leder till Mina reservat.
  await page.keyboard.press("Escape").catch(() => undefined);
  // Ledtråd för en art man inte hittat: silhuett, klass och var och när den syns, men inget namn.
  await page.goto(base + "/fieldbook/");
  const miss = page.locator(".fbcell.missing:not(.secret)").first();
  await miss.waitFor({ timeout: 10000 });
  const missId = (await miss.getAttribute("data-testid")).replace("fb-", "");
  await miss.click();
  const clueTxt = await page.getByTestId("fb-clue").innerText({ timeout: 5000 }).catch(() => "");
  const clueModal = await page.locator(".modal").last().innerText();
  const missName = { squirrel: "Ekorre", hare: "Skogshare", roe_deer: "Rådjur", red_fox: "Rödräv", hedgehog: "Igelkott", badger: "Grävling", beaver: "Bäver", wild_boar: "Vildsvin", moose: "Älg", capercaillie: "Tjäder", otter: "Utter", lynx: "Lodjur", wolf: "Varg", brown_bear: "Brunbjörn", white_tailed_eagle: "Havsörn", reindeer: "Ren" }[missId];
  check("saknad art: ledtråd med livsmiljö och tid, silhuett och inget namn", /Ledtråd/.test(clueTxt) && /Syns mest/.test(clueTxt) && (await page.locator(".modal .fbclue-img").count()) === 1 && !!missName && !new RegExp(`(^|[^\\p{L}])${missName}([^\\p{L}]|$)`, "iu").test(clueModal), `${missId}: ${clueModal.replace(/\n/g, " ")}`);
  await page.screenshot({ path: `${OUT}/06e-fieldbook-clue.png` });
  await page.keyboard.press("Escape").catch(() => undefined);
  await page.goto(base + "/");
  await page.goto(base + "/fieldbook/#reserves");
  await page.waitForURL("**/reserves/", { timeout: 5000 }).catch(() => undefined);
  check("/fieldbook#reserves leder till Mina reservat", page.url().endsWith("/reserves/"), page.url());
  // Fälttestsidan: diagnostik och promenadens logg.
  await page.goto(base + "/field/");
  await page.getByTestId("log").first().waitFor({ timeout: 5000 });
  const logLine = await page.getByTestId("log").first().innerText();
  check("fältloggen finns med möten, foto och reservat", /[1-9]\d* möten/.test(logLine) && /[1-9]\d* foton/.test(logLine) && /[1-9]\d* reservat/.test(logLine), logLine.split("\n")[0]);
  const envText = await page.getByTestId("field-env").innerText();
  check("diagnostiken visar lagring, beständighet och wake lock", /Lagring/.test(envText) && /Beständig lagring/.test(envText) && /Skärmlås/.test(envText));
  await page.screenshot({ path: `${OUT}/05-field.png`, fullPage: true });

  // Export → rensa → import (spec fas 2: återställer en profil med foton exakt).
  const snapshot = () => page.evaluate(async () => {
    const db = await new Promise((ok, fail) => { const r = indexedDB.open("animal-go"); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
    const all = (store) => new Promise((ok) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); });
    const keys = (store) => new Promise((ok) => { const r = db.transaction(store).objectStore(store).getAllKeys(); r.onsuccess = () => ok(r.result); });
    const photos = await all("photos");
    const hashes = [];
    for (const p of photos) { const d = await crypto.subtle.digest("SHA-256", await p.blob.arrayBuffer()); hashes.push(Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("")); }
    const out = { photos: hashes.sort(), observations: (await all("observations")).map((o) => `${o.animalId}:${o.species}:${o.stars}:${o.points}`).sort(), reserves: (await all("reserves")).map((r) => `${r.id}:${Math.round(r.areaM2)}`).sort(), walks: (await keys("walks")).length, residents: JSON.stringify(await all("world")).length > 2 };
    db.close();
    return out;
  });
  const beforeExport = await snapshot();
  page.on("dialog", (d) => void d.accept());
  await page.goto(base + "/settings/");
  await page.getByTestId("export").waitFor();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByTestId("export").click()]);
  const zipPath = `${OUT}/export.zip`;
  await dl.saveAs(zipPath);
  check("exporten laddas ner som zip-fil", (await dl.suggestedFilename()).endsWith(".zip"), await dl.suggestedFilename());
  await page.waitForFunction(() => !/aldrig/.test(document.querySelector('[data-testid="last-export"]')?.textContent ?? "aldrig"), null, { timeout: 5000 }).catch(() => undefined);
  check("senaste export visas", !/aldrig/.test(await page.getByTestId("last-export").innerText()));
  // Rensa: hela databasen bort (som att rensa webbläsardata).
  // Från en sida utan appen (samma origin), så att appens omladdning när databasen försvinner inte stör testet.
  await page.goto(base + "/version.json");
  await page.evaluate(() => new Promise((ok) => { const r = indexedDB.deleteDatabase("animal-go"); r.onsuccess = r.onerror = r.onblocked = () => ok(null); }));
  await page.goto(base + "/");
  await openStats(page);
  check("efter rensning är allt borta", new RegExp(`0/${TOTAL}\\s+Fotograferade arter\\s+0 individer\\s+0 ha`).test(await page.getByTestId("stats").innerText()), (await page.getByTestId("stats").innerText()).replace(/\n/g, " "));
  await page.goto(base + "/settings/");
  await page.getByTestId("import-file").setInputFiles(zipPath);
  await page.getByTestId("import-summary").waitFor({ timeout: 10000 });
  check("importen visar innehållet först", /1 foton, 1 observationer/.test(await page.getByTestId("import-summary").innerText()), await page.getByTestId("import-summary").innerText());
  await page.getByTestId("import-replace").click();
  await page.getByTestId("backup-msg").waitFor({ timeout: 10000 });
  const afterImport = await snapshot();
  check("import återställer foton exakt (SHA-256), observationer, reservat och promenader", JSON.stringify(afterImport) === JSON.stringify(beforeExport), `${afterImport.photos.length} foton, ${afterImport.observations.length} obs, ${afterImport.reserves.length} reservat`);
  await page.goto(base + "/");
  await openStats(page);
  const statsAfter = await page.getByTestId("stats").innerText();
  check("startsidan visar samma arter, individer och areal igen", statsAfter === stats, `${statsAfter} (före: ${stats})`);
  void ctx;
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
