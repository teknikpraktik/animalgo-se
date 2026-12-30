// Fiskevyn (fiske steg 2) på testsidan /field/fishing i headless Chromium: fejkad kamera, fast slump (?r=0.1: napp efter ca 3 s, inga nafs).
// Kast → flöte → napp → mothugg → drillning med veven, där för hård vevning får linan att gå av. Barnläget: längre tid att hugga.
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/fishing";
const { base, page, check, done } = await setup({ out: OUT });
const phase = () => page.getByTestId("fishing").getAttribute("data-phase");
const waitPhase = (p, timeout = 12000) => page.waitForFunction((p) => document.querySelector('[data-testid="fishing"]')?.getAttribute("data-phase") === p, p, { timeout, polling: 50 });
/** Vevar medurs med `tps` varv per sekund i `ms` millisekunder. Stannar om fasen inte längre är drillning eller flöte. */
const crank = async (tps, ms) => {
  const r = await page.getByTestId("fish-crank").boundingBox();
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2, R = 50;
  await page.mouse.move(cx + R, cy);
  await page.mouse.down();
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const a = (((Date.now() - t0) / 1000) * tps) * 2 * Math.PI;
    await page.mouse.move(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    await page.waitForTimeout(16);
    if (!["fight", "float"].includes(await phase())) break;
  }
  await page.mouse.up();
};
const tapWater = async (fx = 0.5, fy = 0.35) => {
  const r = await page.getByTestId("fish-stage").boundingBox();
  await page.mouse.click(r.x + r.width * fx, r.y + r.height * fy);
};

try {
  await page.goto(base + "/field/fishing/?r=0.1");
  await page.getByTestId("fish-open").click();
  await page.getByTestId("fishing").waitFor({ timeout: 5000 });
  check("fiskevyn öppnas och väntar på ett kast", (await phase()) === "aim");
  check("vuxenläget visar en kort förklaring", await page.getByTestId("fish-aim").isVisible());
  await tapWater();
  check("ett tryck på vattnet kastar", (await phase()) === "flight");
  await waitPhase("float", 3000);
  check("flötet ligger på vattnet", await page.getByTestId("fish-float").isVisible());
  check("veven syns när flötet ligger", await page.getByTestId("fish-crank").isVisible());
  check("pilen visar vevriktningen", await page.getByTestId("fish-crank-arrow").isVisible());
  // Handtaget hamnar under fingret (fälttestet: förut mitt emot), i alla fyra riktningar.
  {
    const r = await page.getByTestId("fish-crank").boundingBox(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const miss = [];
    for (const [dx, dy] of [[0, -55], [55, 0], [0, 55], [-55, 0]]) {
      await page.mouse.move(cx + dx, cy + dy); await page.mouse.down();
      const k = await page.getByTestId("fish-knob").boundingBox();
      miss.push(Math.round(Math.hypot(k.x + k.width / 2 - (cx + dx), k.y + k.height / 2 - (cy + dy))));
      await page.mouse.up();
    }
    // Träffytan är större än rullen (Per, fälttest 2026-12-30): 35 px utanför kanten tar man ändå tag i veven, men inte 60 px utanför.
    const grabs = (dx, dy) => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".fish-reel"), [cx + dx, cy + dy]);
    const R = r.width / 2, k = Math.SQRT1_2;
    check("veven går att ta i 35 px utanför rullen", (await grabs(-(R + 35), 0)) && (await grabs(0, -(R + 35))) && (await grabs(-(R + 35) * k, -(R + 35) * k)));
    check("vattnet längre bort är fritt", !(await grabs(-(R + 60), 0)) && !(await grabs(0, -(R + 60))));
    check("handtaget hamnar under fingret", miss.every((d) => d < 22), `avstånd ${miss.join(", ")} px`);
  }
  await waitPhase("bite", 8000);
  await tapWater(0.3, 0.5);
  check("ett tryck vid nappet hugger", (await phase()) === "fight");
  check("spänningsmätaren syns under drillningen", await page.getByTestId("fish-tension").isVisible());
  const line0 = Number((await page.getByTestId("fish-line").innerText()).match(/\d+/)[0]);
  await crank(1, 1000);
  await page.screenshot({ path: `${OUT}/fight.png` });
  const line1 = Number((await page.getByTestId("fish-line").innerText()).match(/\d+/)[0]);
  check("vevning drar in lina", line1 < line0, `${line0} → ${line1} m`);
  await crank(4, 12000);
  const res = await page.getByTestId("fish-result").getAttribute("data-result").catch(() => null);
  check("för hård vevning genom rusningarna: linan går av", res === "snapped", `resultat ${res}`);
  await page.screenshot({ path: `${OUT}/snapped.png` });
  await page.getByTestId("fish-again").click();
  check("kasta igen börjar om", (await phase()) === "aim");
  await page.getByTestId("fish-close").click();
  check("krysset stänger fiskevyn", (await page.getByTestId("fishing").count()) === 0);

  // Barnläget: ingen text, och nappet väntar längre än vuxnas 1,2 s.
  await page.getByTestId("fish-child").click();
  await page.getByTestId("fish-open").click();
  check("barnläget visar ingen förklaring som text", (await page.getByTestId("fish-aim").count()) === 0);
  await tapWater();
  await waitPhase("bite", 8000);
  await page.waitForTimeout(1600);
  check("barnläget: nappet väntar längre", (await phase()) === "bite");
  await page.screenshot({ path: `${OUT}/bite.png` });
  await tapWater(0.3, 0.5);
  // Lugn vevning landar fisken i barnläget.
  for (let i = 0; i < 12 && (await phase()) === "fight"; i++) await crank(1.4, 3000);
  const res2 = await phase();
  check("barnläget: jämn vevning tar upp fisken", res2 === "landed", `resultat ${res2}`);
  await page.getByTestId("fish-net").waitFor({ timeout: 3000 }).catch(() => {});
  check("fisken i land: håven med arten, ingen resultatruta", (await page.getByTestId("fish-species").getAttribute("data-species")) === "perch" && (await page.getByTestId("fish-result").count()) === 0);
  await page.screenshot({ path: `${OUT}/landed.png` });

  // Regnbågsöringen är en vanlig guldfångst sedan 2026-12-27 (förut hemlig diamant): ingen diamantram och ingen "magisk fångst".
  await page.goto(base + "/field/fishing/?r=0.1&sp=rainbow_trout");
  await page.getByTestId("fish-child").click();
  await page.getByTestId("fish-open").click();
  await tapWater();
  await waitPhase("bite", 8000);
  await tapWater(0.3, 0.5);
  for (let i = 0; i < 16 && (await phase()) === "fight"; i++) await crank(1.4, 3000);
  const res3 = await phase();
  await page.getByTestId("fish-net").waitFor({ timeout: 3000 }).catch(() => {});
  check("regnbågsöringen: vanlig fångst i håven, utan magisk text", res3 === "landed" && !/magisk fångst/i.test(await page.getByTestId("fish-net").innerText()) && (await page.getByTestId("fish-species").innerText()) === "Regnbågsöring", `resultat ${res3}`);
  await page.screenshot({ path: `${OUT}/landed-rainbow.png` });

  // Fiskeuppgraderingen (2026-12-27): långtryck, rullen, testlägena, råd, sensorstyrning som nekas, ljud av, flera kast och återöppning.
  await page.goto(base + "/field/fishing/?r=0.1");
  await page.getByTestId("fish-open").click();
  const lineAfter = async () => { await waitPhase("float", 3000); return Number((await page.getByTestId("fish-line").innerText()).match(/\d+/)[0]); };
  await tapWater(0.5, 0.6);
  const shortM = await lineAfter();
  check("rullen är minst lika stor som förut och syns medan man väntar", (await page.getByTestId("fish-crank").boundingBox()).width >= 150);
  // Vevar man in före nappet går flötet in (rullen är tillgänglig medan man väntar).
  await crank(1.4, 6000);
  check("vevning före nappet tar in flötet", ["empty", "bite", "fight"].includes(await phase()), await phase());
  if (await page.getByTestId("fish-again").count()) await page.getByTestId("fish-again").click();
  else { await page.getByTestId("fish-close").click(); await page.getByTestId("fish-open").click(); }
  {
    const r = await page.getByTestId("fish-stage").boundingBox();
    await page.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.6); await page.mouse.down(); await page.waitForTimeout(1200); await page.mouse.up();
  }
  const longM = await lineAfter();
  check("ett långtryck kastar längre än ett kort tryck på samma ställe", longM > shortM + 3, `${shortM} → ${longM} m`);
  // Markören får sin plats i nästa bildruta efter att den ritats: vänta på den, så att testet inte läser utgångsläget (0, 0).
  await page.waitForFunction(() => (document.querySelector('[data-testid="fish-float"]')?.getBoundingClientRect().x ?? 0) > 0, null, { timeout: 2000 }).catch(() => undefined);
  const fp = await page.getByTestId("fish-float").boundingBox();
  check("flötet landar inom bilden", fp && fp.y > 60 && fp.y < 844 * 0.9 && fp.x > 0 && fp.x < 390, fp ? `${Math.round(fp.x)}, ${Math.round(fp.y)}` : "inget flöte");
  await page.getByTestId("fish-close").click();
  // Återöppna: vyn börjar om från siktet, utan rester.
  await page.getByTestId("fish-open").click();
  check("återöppnad vy börjar om", (await phase()) === "aim");
  for (let i = 0; i < 3; i++) { await tapWater(0.4 + i * 0.1, 0.4); await waitPhase("float", 3000); await page.getByTestId("fish-close").click(); await page.getByTestId("fish-open").click(); }
  check("flera nya kast efter varandra fungerar", (await phase()) === "aim");
  await page.getByTestId("fish-close").click();

  for (const [scen, want] of [["snap", "snapped"], ["lost", "missed"]]) {
    await page.goto(base + `/field/fishing/?r=0.1&scen=${scen}`);
    await page.getByTestId("fish-result").waitFor({ timeout: 6000 });
    const res = await page.getByTestId("fish-result").getAttribute("data-result");
    check(`testläget ${scen} slutar en gång med orsaken som bild`, res === want && (await page.locator(".fish-cause").getAttribute("data-cause")) === want && (await page.getByTestId("fish-result").count()) === 1, res);
    await page.screenshot({ path: `${OUT}/scen-${scen}.png` });
    await page.getByTestId("fish-again").click();
    check(`efter ${scen} kan man kasta igen`, (await phase()) === "aim");
  }
  await page.goto(base + "/field/fishing/?r=0.1&scen=slack");
  await page.getByTestId("fish-advice").waitFor({ timeout: 4000 }).catch(() => null);
  check("råd vid slak lina (vuxenläget)", (await page.getByTestId("fish-advice").getAttribute("data-advice").catch(() => null)) === "slack");
  await page.goto(base + "/field/fishing/?r=0.1&scen=slack&child=1");
  await page.waitForTimeout(1500);
  check("barnläget visar inga råd som text", (await page.getByTestId("fish-advice").count()) === 0);
  await page.goto(base + "/field/fishing/?r=0.1&scen=landed");
  await page.getByTestId("fish-species").waitFor({ timeout: 4000 });
  check("testläget landed visar fångsten i håven", (await page.getByTestId("fish-net").count()) === 1);

  // Fiskvikten och personbästat (2026-12-27): tre fångster med fasta vikter (?w=) i barnläget. Vikten syns inte under kampen; i land visas
  // vikten och första fångsten, sedan artens personbästa, sedan ett nytt rekord med tidigare rekord och förbättringen.
  {
    await page.goto(base + "/field/fishing/?r=0.1&w=1500,800,2300");
    await page.getByTestId("fish-child").click();
    await page.getByTestId("fish-open").click();
    const got = [];
    for (let k = 0; k < 3; k++) {
      await tapWater();
      await waitPhase("bite", 8000);
      await tapWater(0.3, 0.5);
      if (k === 0) {
        const txt = await page.getByTestId("fishing").innerText();
        check("vikten syns inte under kampen", (await page.getByTestId("fish-weight").count()) === 0 && !/\d\s?(kg|g)\b/.test(txt.replace(/\d+ m lina/g, "")), txt.replace(/\n/g, " ").slice(0, 200));
      }
      for (let i = 0; i < 12 && (await phase()) === "fight"; i++) await crank(1.4, 3000);
      await page.getByTestId("fish-pb").waitFor({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(900);
      got.push({ w: await page.getByTestId("fish-weight").innerText().catch(() => ""), pb: await page.getByTestId("fish-pb").getAttribute("data-pb").catch(() => null), txt: (await page.getByTestId("fish-pb").innerText().catch(() => "")).replace(/\n/g, " "), gold: await page.getByTestId("fish-net").evaluate((el) => el.classList.contains("pb")).catch(() => false) });
      await page.screenshot({ path: `${OUT}/weight-${k + 1}.png` });
      if (k < 2) { await page.getByTestId("fish-release").click(); await waitPhase("aim", 4000); }
    }
    check("första fångsten: vikten och Första fångsten av arten", got[0].w === "1,50 kg" && got[0].pb === "first" && /Första fångsten av arten/.test(got[0].txt), JSON.stringify(got[0]));
    check("vanlig fångst: gram under 1 kg och artens personbästa", got[1].w === "800 g" && got[1].pb === "normal" && /Personbästa: 1,50 kg/.test(got[1].txt) && !got[1].gold, JSON.stringify(got[1]));
    check("nytt rekord: tidigare rekord, förbättringen och guldkant", got[2].w === "2,30 kg" && got[2].pb === "record" && /Nytt personbästa/.test(got[2].txt) && /Tidigare rekord: 1,50 kg/.test(got[2].txt) && /Förbättring: \+800 g/.test(got[2].txt) && got[2].gold, JSON.stringify(got[2]));
    await page.getByTestId("fish-close").click();
  }

  // AR-fångsten (2026-12-27): alla åtta fiskarna i håven (testsidan), fiskens bild läses in, och fångsten sparas exakt en gång: vid
  // fotot, vid släppet utan foto (bild tagen automatiskt) eller när vyn stängs med fisken i håven.
  {
    const saved = async () => Number(await page.getByTestId("fish-test").getAttribute("data-saved"));
    const fishReq = [];
    page.on("response", (r) => { if (r.url().includes("/fishing/fish/")) fishReq.push(`${r.status()} ${r.url().split("/").pop()}`); });
    const all = ["perch", "pike", "roach", "bream", "zander", "brown_trout", "salmon", "rainbow_trout"];
    const ok = [];
    for (const sp of all) {
      await page.goto(base + `/field/fishing/?r=0.1&scen=landed&sp=${sp}`);
      await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
      await page.waitForTimeout(900);
      if ((await page.getByTestId("fish-species").getAttribute("data-species")) === sp) ok.push(sp);
      await page.screenshot({ path: `${OUT}/net-${sp}.png` });
    }
    check("alla åtta fiskarna i håven", ok.length === 8, ok.join(", "));
    check("fiskarnas bilder för fisket läses in", all.every((sp) => fishReq.includes(`200 ${sp}.webp`)), fishReq.join(", "));
    // Foto först, sedan släpp: en sparning, bilden har skärmens format.
    await page.goto(base + "/field/fishing/?r=0.1&scen=landed&sp=pike&w=6200");
    await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
    await page.waitForTimeout(900);
    check("i håven: art, vikt och knapparna foto och Släpp tillbaka", (await page.getByTestId("fish-weight").innerText()) === "6,20 kg" && await page.getByTestId("fish-photo").isVisible() && await page.getByTestId("fish-release").isVisible());
    check("inget sparas förrän man fotar eller släpper", (await saved()) === 0);
    await page.getByTestId("fish-photo").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="fish-test"]')?.getAttribute("data-saved") === "1", null, { timeout: 4000 }).catch(() => {});
    check("fotot sparar fångsten", (await saved()) === 1);
    check("fotoknappen tar en bild per fångst", await page.getByTestId("fish-photo").isDisabled());
    await page.getByTestId("fish-release").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/net-release.png` });
    await waitPhase("aim", 4000);
    check("släppet efter fotot: tillbaka till kastet, ingen andra sparning", (await phase()) === "aim" && (await saved()) === 1, `${await phase()} ${await saved()}`);
    const dim = await page.getByTestId("fish-last-photo").evaluate((el) => ({ w: Number(el.dataset.w), h: Number(el.dataset.h) }));
    check("bilden har skärmens komposition (samma format)", Math.abs(dim.w / dim.h - 390 / 844) < 0.01, `${dim.w}×${dim.h}`);
    // Bilden själv (inte skärmen): sparas som fil för ögat.
    const b64 = await page.getByTestId("fish-last-photo").evaluate(async (el) => { const b = await (await fetch(el.src)).blob(); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(b); }); });
    (await import("node:fs")).writeFileSync(`${OUT}/net-photo.jpg`, Buffer.from(b64, "base64"));
    // Släpp direkt utan foto: sparas med en automatisk bild.
    await page.goto(base + "/field/fishing/?r=0.1&scen=landed&sp=perch&w=300");
    await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
    await page.getByTestId("fish-release").click();
    await waitPhase("aim", 4000);
    await page.waitForFunction(() => document.querySelector('[data-testid="fish-test"]')?.getAttribute("data-saved") === "1", null, { timeout: 3000 }).catch(() => {});
    check("släpp utan foto: sparas en gång, med bild", (await saved()) === 1 && (await page.getByTestId("fish-last-photo").count()) === 1);
    // Stängs vyn med fisken i håven släpps den och sparas.
    await page.goto(base + "/field/fishing/?r=0.1&scen=landed&sp=roach&w=150");
    await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
    await page.getByTestId("fish-close").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="fish-test"]')?.getAttribute("data-saved") === "1", null, { timeout: 3000 }).catch(() => {});
    check("krysset med fisken i håven: vyn stängs och fångsten sparas en gång", (await page.getByTestId("fishing").count()) === 0 && (await saved()) === 1);
    // Reducerad rörelse: håven syns direkt, släppet är kort.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(base + "/field/fishing/?r=0.1&scen=landed&sp=zander");
    await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/net-reduced.png` });
    const t0 = Date.now();
    await page.getByTestId("fish-release").click();
    await waitPhase("aim", 4000);
    check("reducerad rörelse: släppet går fort", Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Sent i kampen syns fisken under ytan (skärmbild för ögat).
    await page.goto(base + "/field/fishing/?r=0.1&sp=salmon&w=14000");
    await page.getByTestId("fish-child").click();
    await page.getByTestId("fish-open").click();
    await tapWater();
    await waitPhase("bite", 8000);
    await tapWater(0.3, 0.5);
    for (let i = 0; i < 20 && (await phase()) === "fight"; i++) {
      await crank(1.4, 1500);
      const m = Number(((await page.getByTestId("fish-line").innerText().catch(() => "99")).match(/\d+/) ?? ["99"])[0]);
      if (m <= 5) { await page.screenshot({ path: `${OUT}/fight-under-surface.png` }); break; }
    }
    await page.getByTestId("fish-close").click();
  }

  // Sensorstyrningen frågar först när man slår på den; nekas den fungerar fisket som vanligt.
  await page.addInitScript(() => { window.DeviceOrientationEvent.requestPermission = async () => "denied"; localStorage.setItem("animal-go.sound", "off"); });
  await page.goto(base + "/field/fishing/?r=0.1");
  await page.getByTestId("fish-open").click();
  await page.getByTestId("fish-anchor").click();
  check("nekad sensor: styrningen förblir av", (await page.getByTestId("fish-anchor").getAttribute("aria-pressed")) === "false");
  await tapWater();
  await waitPhase("bite", 8000);
  await tapWater(0.3, 0.5);
  check("nekad sensor och ljud av: fisket fungerar ändå", (await phase()) === "fight");
  await page.getByTestId("fish-close").click();
  // Utan kamera (nekad): håven och fotot fungerar ändå, med vattenytan som bakgrund.
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("nej", "NotAllowedError"); }; });
  await page.goto(base + "/field/fishing/?r=0.1&scen=landed&sp=brown_trout&w=1800");
  await page.getByTestId("fish-net").waitFor({ timeout: 5000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/net-nocamera.png` });
  await page.getByTestId("fish-photo").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="fish-test"]')?.getAttribute("data-saved") === "1", null, { timeout: 4000 }).catch(() => {});
  check("utan kamera: håven visas och fotot sparar fångsten", (await page.getByTestId("fish-test").getAttribute("data-saved")) === "1");
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
