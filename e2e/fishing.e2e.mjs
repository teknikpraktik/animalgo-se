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
  const res2 = await page.getByTestId("fish-result").getAttribute("data-result").catch(() => null);
  check("barnläget: jämn vevning tar upp fisken", res2 === "landed", `resultat ${res2}`);
  check("fisken i land visar arten och bilden", (await page.getByTestId("fish-species").getAttribute("data-species")) === "perch" && await page.locator(".fish-caught").isVisible());
  await page.screenshot({ path: `${OUT}/landed.png` });

  // Den hemliga diamantfisken: fångstrutan får diamantram och "En magisk fångst!".
  await page.goto(base + "/field/fishing/?r=0.1&sp=rainbow_trout");
  await page.getByTestId("fish-child").click();
  await page.getByTestId("fish-open").click();
  await tapWater();
  await waitPhase("bite", 8000);
  await tapWater(0.3, 0.5);
  for (let i = 0; i < 16 && (await phase()) === "fight"; i++) await crank(1.4, 3000);
  const res3 = await page.getByTestId("fish-result").getAttribute("data-result").catch(() => null);
  const diamond = await page.getByTestId("fish-result").evaluate((el) => el.classList.contains("diamond")).catch(() => false);
  check("den hemliga fisken: diamantruta och magisk text", res3 === "landed" && diamond && /magisk fångst/.test(await page.getByTestId("fish-result").innerText()) && (await page.getByTestId("fish-species").innerText()) === "Regnbågsöring", `resultat ${res3}, diamant ${diamond}`);
  await page.screenshot({ path: `${OUT}/landed-secret.png` });
} catch (e) {
  check("oväntat fel", false, String(e));
} finally {
  await done();
}
