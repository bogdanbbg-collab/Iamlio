// În browser: secțiunea „Conturi și abonament” din panoul de administrare și activitățile gratuite cu fișierele filtrate.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont-panou.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { ADMIN, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, sql, startPhp, writeSecrets } from "./conturi-fals.mjs";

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

async function login(base, options) {
  const page = await browser.newPage(options);
  await page.goto(`${base}/admin.html`);
  await page.fill("#password", ADMIN);
  await page.click("#login button");
  return page;
}

test("panoul: la „oprit” secțiunea nu se vede", async () => {
  const { base } = await start("oprit");
  const page = await login(base);
  await page.locator("#usage-title").waitFor();
  assert.equal(await page.locator("#accounts-card").isVisible(), false);
  await page.close();
});

test("panoul: proba, „Pregătește Stripe”, mailul de probă și cererile de retragere, pe telefon și fără greșeli de accesibilitate", async () => {
  const { base, site } = await start("proba");
  const page = await login(base, { viewport: { width: 390, height: 800 } });
  const card = page.locator("#accounts-card"), message = page.locator("#accounts-message");
  await card.getByText("Stripe nu e încă pregătit").waitFor();
  await card.getByRole("button", { name: "Pregătește Stripe" }).click();
  await message.filter({ hasText: "Stripe" }).waitFor();
  await card.getByText("Stripe nu e încă pregătit").waitFor({ state: "detached" });
  await card.getByRole("button", { name: "Intră în proba abonamentului" }).click();
  await card.getByRole("button", { name: "Ieși din proba abonamentului" }).waitFor();
  assert.ok((await page.context().cookies()).some((c) => c.name === "iamlio_proba" && c.httpOnly));
  page.once("dialog", (d) => d.accept("proprietar@exemplu.ro"));
  await card.getByRole("button", { name: "Trimite un mail de probă" }).click();
  await smtp.wait("proprietar@exemplu.ro", /Mail de probă/);
  sql(site, "INSERT INTO retrageri (id, nume, email, live, abonamente, din_cont, creat, stare) VALUES ('AB12CD34', '<b>X</b>', 'client@exemplu.ro', 0, NULL, 0, ?, 'noua')", [Math.floor(Date.now() / 1000)]);
  sql(site, "INSERT INTO setari (cheie, valoare) VALUES ('mail_limita_resetare', ?)", [String(Math.floor(Date.now() / 1000))]);
  sql(site, "INSERT INTO contestatii (id, live, client, creat, verificat) VALUES ('dp_x', 0, 'cus_contestat', ?, 0)", [Math.floor(Date.now() / 1000)]);
  await page.reload();
  await card.getByText("AB12CD34").waitFor();
  await card.getByText("limita de mailuri (resetare)").waitFor();
  await card.getByText("cus_contestat").waitFor();
  assert.ok(!(await card.innerText()).includes("client@exemplu.ro"));
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(width <= 0, `pagina iese din ecran cu ${width}px`);
  await page.evaluate(readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8"));
  const { violations } = await page.evaluate(() => window.axe.run("#accounts-card"));
  assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes[0].html}`), []);
  if (process.env.CAPTURI) await card.screenshot({ path: `${process.env.CAPTURI}/panou.png` });
  page.once("dialog", (d) => d.accept());
  await card.getByRole("button", { name: "Închide cererea" }).click();
  await card.getByRole("cell", { name: "închisă", exact: true }).waitFor();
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
