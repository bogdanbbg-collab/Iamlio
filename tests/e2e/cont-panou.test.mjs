// În browser: secțiunea „Conturi și abonament” din panoul de administrare și activitățile gratuite cu fișierele filtrate.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont-panou.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ADMIN, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, sql, startPhp, writeSecrets } from "./conturi-fals.mjs";
import { freshCode } from "./panou-fals.mjs";

const require = createRequire(import.meta.url);
const ENGINE = process.env.BROWSER || "chromium";
const open = [];
let browser, stripe, smtp;

before(async () => {
  [stripe, smtp] = await Promise.all([fakeStripe(), fakeSmtp()]);
  browser = await require("playwright")[ENGINE].launch();
});
after(async () => {
  await browser.close();
  open.forEach((close) => close());
  stripe.close();
  smtp.close();
});

async function start(mode) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const site = prepareSite(mode, base, { images: true });
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_test_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara" });
  const php = await startPhp(site, port);
  open.push(() => { php.stop(); cleanup(site); });
  return { base, site };
}

async function login({ base, site }, options) {
  const page = await browser.newPage(options);
  await page.goto(`${base}/admin/`);
  await page.fill("[name=parola]", ADMIN);
  await page.fill("[name=cod]", freshCode(site));
  await page.keyboard.press("Enter");
  await page.waitForSelector('#continut[data-pagina="azi"]');
  await page.evaluate(() => { location.hash = "useri"; });
  await page.waitForSelector('#continut[data-pagina="useri"]');
  return page;
}
const card = (page, text) => page.locator(".card", { hasText: text });

test("panoul: la „oprit” secțiunea spune doar că sunt oprite", async () => {
  const page = await login(await start("oprit"));
  await page.getByText("Conturile sunt oprite").waitFor();
  assert.equal(await page.locator("#continut .card").count(), 1);
  await page.close();
});

test("panoul: proba, „Pregătește Stripe”, mailul de probă și cererile de retragere, pe telefon și fără greșeli de accesibilitate", async () => {
  const where = await start("proba"), { site } = where;
  const page = await login(where, { viewport: { width: 390, height: 800 } });
  const state = card(page, "Conturi și plăți: starea"), message = page.locator("#anunt"), dialog = page.locator("#dialog");
  await state.getByText("încă nu").waitFor();
  await state.getByRole("button", { name: "Pregătește Stripe" }).click();
  await message.filter({ hasText: "Stripe" }).waitFor();
  await state.getByText("încă nu").waitFor({ state: "detached" });
  await state.getByRole("button", { name: "Intră în probă" }).click();
  await state.getByRole("button", { name: "Ieși din probă" }).waitFor();
  assert.ok((await page.context().cookies()).some((c) => c.name === "iamlio_proba" && c.httpOnly));
  await state.getByRole("button", { name: "Trimite un mail de probă" }).click();
  await dialog.getByLabel("Către ce adresă?").fill("proprietar@exemplu.ro");
  await dialog.getByRole("button", { name: "Trimite" }).click();
  await smtp.wait("proprietar@exemplu.ro", /Mail de probă/);
  await dialog.waitFor({ state: "hidden" });
  sql(site, "INSERT INTO retrageri (id, nume, email, live, abonamente, din_cont, creat, stare) VALUES ('AB12CD34', '<b>X</b>', 'client@exemplu.ro', 0, NULL, 0, ?, 'noua')", [Math.floor(Date.now() / 1000)]);
  sql(site, "INSERT INTO setari (cheie, valoare) VALUES ('mail_limita_resetare', ?)", [String(Math.floor(Date.now() / 1000))]);
  sql(site, "INSERT INTO contestatii (id, live, client, creat, verificat) VALUES ('dp_x', 0, 'cus_contestat', ?, 0)", [Math.floor(Date.now() / 1000)]);
  await page.reload();
  const requests = card(page, "Cereri de retragere");
  await requests.getByText("AB12CD34").waitFor();
  await state.getByText("Limita de mailuri atinsă").waitFor();
  await page.getByText("cus_contestat").waitFor();
  assert.ok(!(await page.innerText("#continut")).includes("client@exemplu.ro"));
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(width <= 0, `pagina iese din ecran cu ${width}px`);
  await page.evaluate(readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8"));
  const { violations } = await page.evaluate(() => window.axe.run("#panou"));
  assert.deepEqual(violations.filter((v) => v.id !== "region").map((v) => `${v.id}: ${v.nodes[0].html}`), []);
  if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/useri-proba-390.png`, fullPage: true });
  await page.evaluate(() => { location.hash = "azi"; });
  await page.getByRole("link", { name: /cerere de retragere așteaptă/ }).click();
  await requests.getByText(/mai ai (14|13) /).waitFor();
  await requests.getByRole("button", { name: "Arată adresa și numele" }).click();
  await dialog.getByText("Clientul: <b>X</b>, client@exemplu.ro.").waitFor();
  await dialog.getByRole("button", { name: "Închide" }).click();
  await requests.getByRole("button", { name: "Închide cererea" }).click();
  await page.fill("#dialog [name=parola]", ADMIN);
  await page.fill("#dialog [name=cod]", freshCode(site));
  await dialog.getByRole("button", { name: "Închide cererea" }).click();
  await requests.getByText("închisă", { exact: true }).waitFor();
  await page.close();
});

test("panoul: un cont căutat după adresă se vede fără parolă sau progres și se poate șterge doar cu adresa scrisă, parola și un cod", async () => {
  const where = await start("pornit"), { site } = where, now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 40; i++) {
    sql(site, "INSERT INTO utilizatori (id, email, parola, email_confirmat, creat, acord_versiune, acord_timp, stare) VALUES (?, ?, 'x', ?, ?, '1', 1, 'activ')", [`utilizator-de-test-${i}`.padEnd(32, "x"), `parinte${i}@exemplu.ro`, i % 5 ? now : null, now - i * i * 1800]);
  }
  const page = await login(where, { viewport: { width: 1440, height: 900 } });
  assert.match(await page.locator(".cifra", { hasText: "Conturi confirmate" }).innerText(), /32/);
  await page.evaluate(() => { location.hash = "azi"; });
  const fresh = page.locator(".cifra", { hasText: "Conturi noi azi" });
  await fresh.waitFor();
  assert.ok(parseInt(await fresh.locator(".valoare").innerText(), 10) >= 1);
  await page.locator(".cifra", { hasText: "Încasări azi, estimat" }).getByText("0,00 lei").waitFor();
  if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/azi-conturi-1440.png`, fullPage: true });
  await page.evaluate(() => { location.hash = "useri"; });
  await page.getByLabel("Adresa de mail a contului, întreagă").fill("parinte3@exemplu.ro");
  await page.getByRole("button", { name: "Caută" }).click();
  await page.locator(".fisa").getByText("parinte3@exemplu.ro").waitFor();
  if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/useri-pornit-1440.png`, fullPage: true });
  sql(site, "INSERT INTO sesiuni (amprenta, utilizator, creat, expira, vazut, dispozitiv) VALUES (?, ?, ?, ?, ?, 'telefon')", ["a".repeat(64), "utilizator-de-test-3".padEnd(32, "x"), now, now + 9999, now]);
  await page.getByRole("button", { name: "Caută" }).click();
  await page.getByRole("button", { name: "Scoate-l de pe toate dispozitivele" }).click();
  await page.getByText("va trebui să intre din nou").waitFor();
  assert.equal(sql(site, "SELECT COUNT(*) AS n FROM sesiuni")[0].n, 1, "întâi întreabă");
  await page.locator("#dialog button[type=submit]").click();
  await page.locator("#anunt").getByText("A ieșit de pe toate dispozitivele").waitFor();
  await page.getByRole("button", { name: "Scoate-l de pe toate dispozitivele" }).waitFor({ state: "detached" });
  assert.equal(readFileSync(`${site}/api/data/admin-jurnal.log`, "utf-8").split("user-cauta").length - 1, 2, "fișa se reface fără o căutare nouă");
  await page.getByRole("button", { name: "Șterge contul…" }).click();
  await page.getByLabel(/Scrie adresa contului/).fill("parinte3@exemplu.ro");
  await page.fill("#dialog [name=parola]", ADMIN);
  await page.fill("#dialog [name=cod]", freshCode(site));
  await page.locator("#dialog button[type=submit]").click();
  await page.getByText("Contul s-a șters").waitFor();
  assert.equal(sql(site, "SELECT COUNT(*) AS n FROM utilizatori WHERE email = 'parinte3@exemplu.ro'")[0].n, 0);
  await page.close();
});

test("activitățile gratuite pornesc la „pornit” fără cont, cu fișierele filtrate", async () => {
  const { base } = await start("pornit");
  for (const path of ["invata/?lectie=silabe-doua", "invata/?lectie=citesc-mama", "invata/?lectie=ceas-fix",
    "jocuri/?joc=hraneste", "jocuri/?joc=strada", "jocuri/?joc=piata", "poveste.html?id=lio-si-steluta-cazatoare"]) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(base)) errors.push(`${r.status()} ${r.url()}`); });
    await page.goto(`${base}/${path}`, { waitUntil: "networkidle" });
    assert.deepEqual(errors, [], path);
    assert.ok((await page.locator("body").innerText()).length > 20, path);
    if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/${path.replace(/\W+/g, "-")}.png` });
    await page.close();
  }
});
