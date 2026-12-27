// Profiler och språk (fas 2.7) i headless Chromium.
import { setup } from "./lib.mjs";

const OUT = process.env.E2E_OUT ?? "e2e/out/settings";
const { base, page, check, done } = await setup({ out: OUT });
try {
  await page.goto(base + "/");
  await page.getByTestId("profile-chip").waitFor({ timeout: 10000 });
  check("startsidan visar aktiv profil", /Profil: Ranger/.test(await page.getByTestId("profile-chip").getAttribute("aria-label")));
  await page.getByTestId("home-settings").click();
  await page.waitForURL("**/settings/");
  check("en sektion för spelarna", (await page.locator("section h3", { hasText: /^Spelare$/ }).count()) === 1);
  // Hantera spelare (Per): skapa är fristående från att välja vem som spelar.
  await page.getByTestId("add-profile").click();
  await page.getByTestId("new-name").fill("Alva");
  check("en ny spelare kan inte skapas utan att barn eller vuxen är valt", await page.getByTestId("create-profile").isDisabled());
  await page.getByTestId("new-kind-child").click();
  await page.getByTestId("create-profile").click();
  await page.getByTestId("player-Alva").waitFor({ timeout: 5000 });
  check("ny spelare skapas och listas, men Ranger spelar fortfarande", (await page.getByTestId("player-Ranger").innerText()).includes("Spelar nu") && !(await page.getByTestId("player-Alva").innerText()).includes("Spelar nu"));
  check("bekräftelsen säger var man väljer spelare", /startsidan/.test(await page.getByTestId("player-created").innerText()));
  await page.screenshot({ path: `${OUT}/00-players.png`, fullPage: true });
  // Ändra en annan spelare än den aktiva.
  await page.getByTestId("player-Alva").click();
  await page.getByTestId("player-editor").getByRole("button", { name: "Vuxen" }).click();
  await page.waitForFunction(() => /Vuxen/.test(document.querySelector('[data-testid="player-Alva"]')?.textContent ?? ""), null, { timeout: 5000 });
  check("en annan spelare går att ändra utan att byta spelare", (await page.getByTestId("player-Ranger").innerText()).includes("Spelar nu"));
  await page.screenshot({ path: `${OUT}/00-player-edit.png`, fullPage: true });
  await page.getByTestId("player-done").click();
  // Välj Alva på startsidan (profilväljaren), tillbaka till inställningarna för språket.
  await page.goto(base + "/");
  await page.getByTestId("profile-chip").click();
  await page.getByRole("button", { name: "Alva", exact: true }).click();
  await page.waitForFunction(() => /Profil: Alva/.test(document.querySelector('[data-testid="profile-chip"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 5000 });
  check("spelaren väljs på startsidan", true);
  await page.getByTestId("home-settings").click();
  await page.waitForURL("**/settings/");
  await page.getByTestId("player-Alva").click();
  check("fälttestet finns under inställningar", await page.getByTestId("field-test").isVisible());
  check("hemområdet är borttaget", (await page.getByTestId("settings-home").count()) === 0);
  await page.getByTestId("lang-en").click();
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Settings", null, { timeout: 5000 });
  check("språket byts till engelska för profilen", true);
  await page.screenshot({ path: `${OUT}/01-settings-en.png`, fullPage: true });
  await page.goto(base + "/");
  await page.getByTestId("profile-chip").waitFor();
  check("startsidan på engelska med Alva", /Profile: Alva/.test(await page.getByTestId("profile-chip").getAttribute("aria-label")));
  check("engelska: produktnamnet är Animal Go och knapparna Explore och My Animals (med tassikon)", (await page.locator("h1.title").innerText()).trim().replace(/\s+/g, " ") === "Animal Go" && (await page.getByTestId("home-start").innerText()).includes("Explore") && (await page.getByTestId("home-fieldbook").innerText()).includes("My Animals") && (await page.getByTestId("home-fieldbook").locator("svg ellipse").count()) > 0);
  await page.getByTestId("home-fieldbook").click();
  await page.waitForURL("**/fieldbook/");
  check("engelska: sidrubriken heter My Animals", (await page.locator("h1").first().innerText()).trim() === "My Animals");
  await page.goto(base + "/");
  await page.getByTestId("profile-chip").waitFor();
  await page.screenshot({ path: `${OUT}/start-en.png` });
  // Byt tillbaka till Ranger via profilväljaren: språket följer profilen (svenska).
  await page.getByTestId("profile-chip").click();
  await page.getByRole("button", { name: "Ranger", exact: true }).click();
  await page.waitForFunction(() => /Profil: Ranger/.test(document.querySelector('[data-testid="profile-chip"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 5000 });
  check("profilväljaren byter profil och språket följer med", true);
  await page.reload();
  await page.getByTestId("profile-chip").waitFor();
  await page.waitForFunction(() => /Ranger/.test(document.querySelector('[data-testid="profile-chip"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 5000 }).catch(() => undefined);
  check("valet överlever omladdning", /Profil: Ranger/.test(await page.getByTestId("profile-chip").getAttribute("aria-label")));
  // Byte under en pågående promenad: tidigare var knapparna låsta. Nu pausas promenaden (efter bekräftelse) och bytet går igenom.
  page.on("dialog", (d) => void d.accept());
  await page.getByTestId("home-start").click();
  await page.getByTestId("play-anyway").click({ timeout: 5000 }).catch(() => undefined);
  await page.waitForURL("**/walk/");
  await page.waitForSelector('[data-testid="map"][data-loaded="true"]', { timeout: 20000 });
  await page.getByTestId("menu").click();
  await page.getByRole("menuitem", { name: "Inställningar" }).click();
  await page.getByTestId("player-Ranger").waitFor();
  check("inställningarna byter inte spelare mitt i en promenad", (await page.getByTestId("player-Ranger").innerText()).includes("Spelar nu"));
  await page.screenshot({ path: `${OUT}/02-settings.png`, fullPage: true });
  // Under en promenad leder tillbakapilen till kartan (Per); därifrån till startsidan via menyn.
  await page.locator(".pageback").click();
  await page.waitForURL("**/walk/");
  check("tillbaka från inställningarna leder till kartan under en promenad", true);
  await page.getByTestId("menu").click();
  await page.getByTestId("menu-home").click();
  await page.getByTestId("profile-chip").click();
  await page.getByRole("button", { name: "Alva", exact: true }).click();
  await page.waitForFunction(() => /(Profil|Profile): Alva/.test(document.querySelector('[data-testid="profile-chip"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 5000 }).catch(() => undefined);
  check("spelarbyte mitt i en promenad fungerar (startsidan)", /(Profil|Profile): Alva/.test(await page.getByTestId("profile-chip").getAttribute("aria-label")));
  // Profilväljaren på startsidan går att använda flera gånger i rad, även när en profil har en pausad promenad (förr bara en gång).
  await page.goto(base + "/");
  await page.getByTestId("profile-chip").waitFor();
  let ok = true;
  for (const name of ["Ranger", "Alva", "Ranger", "Alva"]) {
    await page.getByTestId("profile-chip").click();
    await page.getByRole("button", { name, exact: true }).click({ timeout: 3000 }).catch(() => { ok = false; });
    await page.waitForFunction((n) => (document.querySelector('[data-testid="profile-chip"]')?.getAttribute("aria-label") ?? "").includes(n), name, { timeout: 3000 }).catch(() => { ok = false; });
  }
  check("profilväljaren byter profil flera gånger i rad", ok);
  // Ett tryck utanför dialogrutan stänger den (Per).
  await page.getByTestId("profile-chip").click();
  await page.getByTestId("modal-backdrop").waitFor();
  await page.mouse.click(195, 60);
  await page.waitForTimeout(300);
  check("tryck utanför dialogrutan stänger den", (await page.getByTestId("modal-backdrop").count()) === 0);
} catch (e) {
  check("oväntat fel", false, String(e).split("\n").slice(0, 6).join(" ")); await page.screenshot({ path: `${OUT}/err.png` }).catch(() => undefined);
} finally {
  await done();
}
