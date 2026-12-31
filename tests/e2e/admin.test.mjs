// Panoul de administrare în browser (/admin/): intrarea, cele opt secțiuni cu date și fără, telefonul, culorile, accesibilitatea, textele ostile.
// Serverul lui: panou-api.test.mjs. Rulare: python3 scripts/stories.py stage && BROWSER=webkit node --test tests/e2e/admin.test.mjs
// CAPTURI=<folder> salvează imaginile secțiunilor la 390, 820 și 1440 px, în ambele moduri de culoare.
import { after, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "./cadere.mjs";
import { ROOT, cleanup, freePort, prepareSite, startPhp } from "./conturi-fals.mjs";
import { ACTIVATION, ADMIN, adminAccess, dayBack, freshCode, sampleData, totp } from "./panou-fals.mjs";

const require = createRequire(import.meta.url);
const ENGINE = process.env.BROWSER || "chromium";
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf-8");
const VIEWS = ["azi", "trafic", "povesti", "activitati", "useri", "performanta", "continut", "setari"];
const STORY = JSON.parse(readFileSync(join(ROOT, "build/site/stories/index.json"), "utf-8")).stories[0];
const full = {}, bare = {};
let browser;

async function start(target, fill) {
  const port = await freePort();
  target.base = `http://127.0.0.1:${port}`;
  target.site = prepareSite("oprit", target.base, { images: true });
  if (fill) fill(target.site);
  target.php = await startPhp(target.site, port);
}
before(async () => {
  await Promise.all([start(full, sampleData), start(bare)]);
  browser = await require("playwright")[ENGINE].launch();
});
after(async () => {
  await browser?.close();
  for (const s of [full, bare]) { s.php?.stop(); cleanup(s.site); }
});

async function open(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  // „ResizeObserver loop…” ajunge în pageerror doar în Safari; aici se prinde în orice browser
  await page.exposeFunction("eroareDePagina", (text) => { if (!page.errors.includes(text)) page.errors.push(text); });
  await page.addInitScript(() => addEventListener("error", (e) => { if (e.message) window.eroareDePagina(e.message); }));
  page.on("console", (m) => { if (/Content[ -]Security[ -]Policy/i.test(m.text())) page.errors.push(m.text()); });
  page.on("request", (r) => { if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("data:")) page.errors.push(`cerere în afară: ${r.url()}`); });
  return page;
}
async function login(where, options) {
  const page = await open(options);
  await page.goto(`${where.base}/admin/`);
  await page.fill("[name=parola]", ADMIN);
  await page.fill("[name=cod]", freshCode(where.site));
  await page.keyboard.press("Enter");
  await ready(page, "azi");
  return page;
}
const ready = (page, view) => page.waitForSelector(`#continut[data-pagina="${view}"]:not([aria-busy])`);
const go = async (page, view) => { await page.evaluate((v) => { location.hash = v; }, view); await ready(page, view); };
const close = async (page) => { assert.deepEqual(page.errors, []); await page.context().close(); };
async function axe(page, name) {
  await page.evaluate(AXE);
  const { violations } = await page.evaluate(() => window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }));
  assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join(" | ")}`), [], name);
}

test("panou: fără secrete, o pagină care explică ce lipsește; prima intrare leagă telefonul și arată codurile o singură dată", async () => {
  adminAccess(bare.site, { activation: "" });
  const page = await open();
  await page.goto(`${bare.base}/admin/`);
  await page.getByRole("heading", { name: "Panoul nu e încă pornit" }).waitFor();
  assert.match(await page.innerText("#intrare"), /ADMIN_ACTIVARE/);
  await axe(page, "neconfigurat");
  await page.setViewportSize({ width: 390, height: 700 });
  adminAccess(bare.site);
  await page.reload();
  await page.getByText("Am pierdut telefonul").click();
  assert.match(await page.innerText("#intrare"), /codurile de rezervă[\s\S]*text nou în secretul ADMIN_ACTIVARE/);
  await page.fill("[name=parola]", ADMIN);
  await page.fill("[name=cod]", "alt text");
  await page.click("#intrare button[type=submit]");
  await page.getByText("Parola sau codul nu se potrivesc.").waitFor();
  await page.fill("[name=parola]", ADMIN);
  await page.fill("[name=cod]", ACTIVATION);
  await page.click("#intrare button[type=submit]");
  await page.waitForSelector(".qr");
  assert.equal(await page.evaluate(() => scrollY), 0);
  await axe(page, "legarea telefonului");
  const key = (await page.innerText(".cheie-scrisa code")).replace(/\s/g, "");
  if (process.env.CAPTURI) await page.locator(".qr").screenshot({ path: `${process.env.CAPTURI}/qr.png` });
  await page.fill("[name=cod]", totp(key));
  await page.click("#intrare button[type=submit]");
  await page.getByRole("heading", { name: "Păstrează codurile de rezervă" }).waitFor();
  assert.equal(await page.locator(".coduri li").count(), 10);
  await axe(page, "codurile de rezervă");
  assert.ok(await page.getByRole("button", { name: "Deschide panoul" }).isDisabled());
  await page.getByLabel("Le-am păstrat").check();
  await page.getByRole("button", { name: "Deschide panoul" }).click();
  await ready(page, "azi");
  assert.equal(await page.locator(".coduri").count(), 0);
  rmSync(join(bare.site, "api/data/admin-pas2.php")); // celelalte teste folosesc telefonul lor
  await close(page);
});

test("codul QR conține exact cheia arătată", async () => {
  const page = await open();
  await page.goto(`${full.base}/admin/`);
  await page.waitForSelector("[name=parola]");
  // citit înapoi după standard (masca 0, blocurile împletite), nu cu același cod care l-a făcut
  const text = "otpauth://totp/Iamlio:panou?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Iamlio";
  const cells = await page.evaluate((t) => window.PanouQR.matrix(t), text);
  const size = 41, bits = [];
  const fixed = (r, c) => (r < 9 && c < 9) || (r < 9 && c > size - 9) || (r > size - 9 && c < 9) || r === 6 || c === 6 || (r > 31 && r < 37 && c > 31 && c < 37);
  for (let col = size - 1, up = true; col > 0; col -= 2, up = !up) {
    if (col === 6) col--;
    for (let n = 0; n < size; n++) for (const c of [col, col - 1]) { const r = up ? size - 1 - n : n; if (!fixed(r, c)) bits.push(cells[r][c] !== ((r + c) % 2 === 0) ? 1 : 0); }
  }
  const words = Array.from({ length: 172 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(""), 2));
  const data = [0, 1, 2, 3].flatMap((block) => Array.from({ length: 27 }, (_, i) => words[i * 4 + block]));
  const stream = data.map((b) => b.toString(2).padStart(8, "0")).join("");
  assert.equal(stream.slice(0, 4), "0100");
  const length = parseInt(stream.slice(4, 12), 2);
  assert.equal(Buffer.from(Array.from({ length }, (_, i) => parseInt(stream.slice(12 + i * 8, 20 + i * 8), 2))).toString(), text);
  await close(page);
});

test("panou: toate secțiunile cu date, în ambele moduri de culoare: accesibile, fără derulare laterală, fără nimic rulat din textele vizitatorilor", { timeout: 240000 }, async () => {
  for (const colorScheme of ["light", "dark"]) {
    for (const width of [390, 820, 1440]) {
      const page = await login(full, { colorScheme, viewport: { width, height: width < 800 ? 844 : 900 } });
      for (const view of VIEWS) {
        await go(page, view);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${view}, ${width} px: iese din ecran`);
        if (width !== 820) await axe(page, `${view}, ${colorScheme}, ${width}`);
        if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/${view}-${width}-${colorScheme}.png`, fullPage: true });
      }
      assert.equal(await page.evaluate(() => window.spart), undefined);
      await close(page);
    }
  }
});

test("panou: fără nicio dată, fiecare secțiune spune asta și nu se strică", async () => {
  const page = await login(bare);
  for (const view of VIEWS) {
    await go(page, view);
    const text = await page.innerText("#continut");
    assert.ok(text.length > 40 && !/undefined|NaN|\[object|null/.test(text), `${view}: ${text}`);
    if (process.env.CAPTURI) await page.screenshot({ path: `${process.env.CAPTURI}/gol-${view}.png`, fullPage: true });
  }
  await close(page);
});

test("„Azi” și „De rezolvat”: cifrele zilei și fiecare lucru duce la secțiunea lui", async () => {
  const page = await login(full);
  const tile = await page.locator(".cifra", { hasText: "Vizitatori azi" }).innerText();
  const visits = JSON.parse(readFileSync(join(full.site, "api/data/vizite.json"), "utf-8")).zile;
  assert.ok(tile.includes(String(visits[dayBack(0)].vizitatori)), tile);
  const jobs = await page.innerText(".treburi");
  for (const part of [/2 erori apărute/, /o?\d* ?poveste așteaptă verificarea/, /personalizată așteaptă aprobarea/, /Banii pentru imagini \(OpenAI\): 95% din limită \(95 din 100 lei\)/, /La limită nu se mai cumpără imagini/, /par(e)? prea gre/, /se mișcă greu: Jocuri, pe/]) assert.match(jobs, part);
  assert.ok(!/cloudflare/.test(jobs), "o cotă care s-a resetat între timp nu mai e o problemă");
  // cele mai citite și cele mai jucate azi, cu numele lor
  assert.ok(await page.locator(".card", { hasText: "Cele mai citite azi" }).locator(".bare li").count() > 0);
  assert.match(await page.locator(".card", { hasText: "Cele mai jucate azi" }).innerText(), /nivelul \d/);
  // fiecare lucru duce chiar la cardul unde se rezolvă
  for (const [name, view, id] of [[/erori apărute/, "performanta", "erori"], [/verificarea imaginilor/, "continut", "asteapta-verificarea-imaginilor"], [/personalizată/, "continut", "povesti-personalizate-asteapta-aprobarea"],
    [/Banii pentru imagini/, "performanta", "consum-si-cote"], [/prea gre/, "activitati", "prea-grele"], [/se mișcă greu/, "performanta", "pe-pagini-si-dispozitive"]]) {
    await go(page, "azi");
    await page.locator(".treburi").getByRole("link", { name }).click();
    await ready(page, view);
    await page.waitForFunction((x) => document.activeElement.id === x, id);
  }
  await close(page);
});

test("perioada: cifrele se schimbă, comparația se vede, valorile apar la atingere și în tabel", async () => {
  const page = await login(full);
  await go(page, "trafic");
  const total = () => page.locator(".cifra", { hasText: "Vizitatori" }).first().locator(".valoare").innerText();
  const month = await total();
  assert.match(await page.locator(".cifra .tendinta").first().innerText(), /[↑↓] \d+% \(de la [\d.]+ la [\d.]+\)/);
  await page.getByText("7 zile", { exact: true }).click();
  await page.waitForFunction((old) => document.querySelector(".cifra .valoare").textContent !== old, month);
  await ready(page, "trafic");
  const chart = page.locator(".grafic-desen svg").first();
  const box = await chart.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  const tip = await page.locator(".grafic-tip").innerText();
  assert.match(tip, /Perioada aleasă: \d+/);
  assert.match(tip, /Perioada dinainte \(\d+ [a-z]+\.?\): \d+/);
  assert.equal(await page.locator(".g-neterminat").count(), 1, "ziua de azi nu s-a încheiat");
  await page.mouse.move(box.x + box.width - 2, box.y + 60);
  assert.match(await page.locator(".grafic-tip").innerText(), /azi, până acum/);
  await page.reload();
  await ready(page, "trafic");
  assert.ok(await page.getByRole("radio", { name: "7 zile" }).isChecked(), "perioada aleasă rămâne după reîncărcare");
  await page.locator(".grafic-tabel summary").first().click();
  assert.equal(await page.locator(".grafic-tabel").first().locator("tbody tr").count(), 7);
  assert.match(await page.innerText("#continut"), /sub 5/);
  await close(page);
});

test("tabelele: sortare, căutare fără diacritice, foile unei povești", async () => {
  const page = await login(full);
  await go(page, "povesti");
  const values = async (n) => (await page.locator(`.tabel[class] tbody td:nth-child(${n})`).allInnerTexts()).slice(0, 10).map((t) => parseInt(t, 10));
  const table = page.locator(".card", { hasText: "Toate poveștile" });
  assert.deepEqual(await table.locator("th[aria-sort=descending]").innerText().then((x) => x.trim()), "Deschisă");
  const down = await values(2);
  assert.deepEqual(down, [...down].sort((a, b) => b - a));
  await table.getByRole("button", { name: /^Deschisă( [↕↑↓])?$/ }).click();
  assert.equal(await table.locator("th[aria-sort]").getAttribute("aria-sort"), "ascending");
  await table.getByRole("button", { name: /^Deschisă( [↕↑↓])?$/ }).click();
  await page.getByPlaceholder("Caută o poveste").fill(STORY.title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  assert.equal(await table.locator("tbody tr").count(), 1);
  await page.getByPlaceholder("Caută o poveste").fill("");
  await table.locator("tbody .legatura").first().click();
  await page.getByText("Unde se opresc:").waitFor();
  assert.ok(!(await page.locator(".g-text", { hasText: "100%" }).first().evaluate((t) => t.getBBox().x < 0)), "„100%” iese din grafic");
  await close(page);
});

test("erorile: textul vizitatorilor rămâne text; „Golește lista” cere confirmare", async () => {
  const page = await login(full);
  await go(page, "performanta");
  const card = page.locator(".card", { hasText: "Din browserele vizitatorilor" });
  assert.ok((await card.innerText()).includes('<img src=x onerror="window.spart=1">'));
  assert.equal(await card.locator("img").count(), 0);
  const meters = page.locator(".cota");
  assert.equal(await meters.count(), 3, "fără bară pentru o resursă fără limită");
  assert.deepEqual(await meters.evaluateAll((all) => all.map((m) => m.getAttribute("aria-valuenow"))), ["25", "0", "95"]);
  assert.match(await page.innerText(".cote"), /200\.000 \/ 800\.000 caractere \(25%\)[\s\S]*s-a resetat[\s\S]*Resursa pollinations/);
  await card.getByRole("button", { name: "Golește lista" }).click();
  await axe(page, "dialogul");
  await page.getByRole("button", { name: "Renunță" }).click();
  assert.ok((await card.innerText()).includes("eroare de test"));
  await card.getByRole("button", { name: "Golește lista" }).click();
  await page.locator("dialog").getByRole("button", { name: "Golește lista" }).click();
  await page.getByText("Nicio eroare.").waitFor();
  await close(page);
});

test("setări: coduri noi cu parolă și cod, jurnalul, ieșirea; „Înapoi” după ieșire nu arată nimic", async () => {
  const page = await login(full);
  await go(page, "setari");
  await page.getByRole("button", { name: "Fă coduri noi" }).click();
  await page.fill("dialog [name=parola]", "gresit");
  await page.fill("dialog [name=cod]", "000000");
  await page.locator("dialog button[type=submit]").click();
  await page.locator("dialog").getByText("nu se potrivesc").waitFor();
  await page.fill("dialog [name=parola]", ADMIN);
  await page.fill("dialog [name=cod]", freshCode(full.site));
  await page.locator("dialog button[type=submit]").click();
  await page.getByRole("heading", { name: "Păstrează codurile de rezervă" }).waitFor();
  await page.getByLabel("Le-am păstrat").check();
  await page.getByRole("button", { name: "Deschide panoul" }).click();
  await ready(page, "setari");
  assert.match(await page.innerText("#continut"), /Coduri de rezervă noi/);
  await page.click("#iesire");
  await page.getByText("Ai ieșit din panou.").waitFor();
  assert.equal((await page.innerText("#continut")).trim(), "");
  await page.goto(`${full.base}/`);
  await page.goBack();
  await page.waitForSelector("[name=parola]");
  assert.ok(await page.isHidden("#panou"));
  await close(page);
});

test("sesiunea închisă în altă parte: următoarea apăsare duce la intrare, cu mesaj; serverul căzut nu închide panoul", async () => {
  const page = await login(full);
  await page.route("**/api/admin.php?f=perioada*", (r) => r.abort());
  await page.evaluate(() => { location.hash = "trafic"; });
  await page.getByText("Serverul nu răspunde").waitFor();
  await page.unroute("**/api/admin.php?f=perioada*");
  await page.getByRole("button", { name: "Mai încearcă" }).click();
  await ready(page, "trafic");
  // „Reîncarcă” fără internet: datele dinainte rămân, iar mesajul nu spune că sunt noi
  await page.route("**/api/admin.php*", (r) => r.abort());
  await page.click("#reincarca");
  await page.locator("#anunt").getByText("Pe ecran sunt datele dinainte").waitFor();
  assert.ok(!(await page.innerText("#anunt")).includes("cele de acum") && await page.locator(".cifra").count() > 0);
  await page.unroute("**/api/admin.php*");
  await page.click("#reincarca");
  await page.locator("#anunt").getByText("Datele sunt cele de acum").waitFor();
  writeFileSync(join(full.site, "api/data/admin-sesiuni.json"), "{}");
  await page.click("#reincarca");
  await page.getByText("Sesiunea s-a închis. Intră din nou.").waitFor();
  assert.ok(await page.isHidden("#panou"));
  page.errors.length = 0;
  await page.context().close();
});

test("pe telefon: bara de jos, sertarul cu tot meniul, închis cu Escape; de la tastatură se ajunge peste tot", async () => {
  const page = await login(full, { viewport: { width: 390, height: 844 } });
  assert.ok(await page.isHidden("#lateral"));
  await page.locator("#bara-jos").getByRole("link", { name: "Trafic" }).click();
  await ready(page, "trafic");
  await page.getByRole("button", { name: "Tot meniul" }).click();
  await page.locator("#lateral").getByRole("link", { name: "Setări" }).click();
  await ready(page, "setari");
  assert.equal(await page.getAttribute("#deschide-meniul", "aria-current"), "true", "secțiunea din sertar se marchează la „Tot meniul”");
  await page.locator("#bara-jos").getByRole("link", { name: "Jocuri și lecții" }).click();
  await ready(page, "activitati");
  assert.equal(await page.getAttribute("#deschide-meniul", "aria-current"), null);
  // „Unde se opresc” rămâne sub antet, nu în spatele lui; mesajele nu acoperă nimic
  await go(page, "povesti");
  await page.locator("tbody .legatura").first().click();
  const [title, bar] = await page.evaluate(() => [document.activeElement.querySelector("h2").getBoundingClientRect().top, document.querySelector(".antet").getBoundingClientRect().bottom]);
  assert.ok(title >= bar, `titlul e la ${title}, antetul se termină la ${bar}`);
  await page.getByRole("button", { name: "Tot meniul" }).click();
  await page.keyboard.press("Escape");
  await page.waitForSelector("#lateral", { state: "hidden" });
  assert.equal(await page.evaluate(() => document.activeElement.id), "deschide-meniul");
  await page.keyboard.press("Enter");
  await page.locator("#lateral").getByRole("link", { name: "Jocuri și lecții" }).click();
  await ready(page, "activitati");
  assert.equal(await page.evaluate(() => document.activeElement.id), "titlu");
  await close(page);
});

test("culorile alese în Setări rămân după reîncărcare", async () => {
  const page = await login(full, { colorScheme: "light" });
  await go(page, "setari");
  const color = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await color();
  await page.getByLabel("Culorile").selectOption("dark");
  assert.notEqual(await color(), light);
  await page.reload();
  await ready(page, "setari");
  assert.notEqual(await color(), light);
  await close(page);
});

test("previzualizarea: fără panou trimite la /admin/; cu sesiunea panoului, povestea neaprobată se deschide", async () => {
  const folder = join(full.site, "api/data/previzualizare/ana-k7p2qx");
  const { cpSync } = await import("node:fs");
  cpSync(join(ROOT, `build/site/stories/${STORY.id}`), folder, { recursive: true });
  writeFileSync(join(folder, "story.json"), readFileSync(join(folder, "story.json"), "utf-8").replaceAll(`"${STORY.id}"`, '"ana-k7p2qx"'));
  const url = `${full.base}/poveste.html?previzualizare=ana-k7p2qx`;
  const guest = await open();
  await guest.goto(url);
  const link = guest.getByRole("link", { name: "Deschide panoul" });
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), "admin/");
  assert.equal(await guest.locator("input[type=password]").count(), 0);
  await close(guest);
  const page = await login(full);
  await page.goto(url);
  await page.waitForSelector(".sheet.is-current");
  await close(page);
  assert.ok(!existsSync(join(full.site, "stories/ana-k7p2qx")));
});

test("pe site: vizita, povestea citită, jocul început și viteza ajung în măsurători; povestea neaprobată nu", async () => {
  rmSync(join(bare.site, "api/data/masurare"), { recursive: true, force: true });
  const game = JSON.parse(readFileSync(join(bare.site, "assets/jocuri/index.json"), "utf-8")).jocuri.find((g) => !g.tehnica).id;
  const page = await open();
  await page.goto(`${bare.base}/p/${STORY.id}.html`);
  await page.waitForTimeout(300);
  await page.goto(`${bare.base}/poveste.html?id=${STORY.id}`);
  await page.waitForSelector(".sheet.is-current");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1500);
  await page.goto(`${bare.base}/jocuri/?joc=${game}`);
  await page.waitForTimeout(1000);
  // un nivel, dacă jocul întreabă întâi ce nivel
  const level = page.getByRole("button", { name: /Ușor|Nivelul 1/i }).first();
  if (await level.count()) { await level.click(); await page.waitForTimeout(500); }
  await page.goto(`${bare.base}/despre.html`);
  await page.waitForTimeout(600);
  const m = JSON.parse(readFileSync(join(bare.site, `api/data/masurare/zi-${dayBack(0)}.json`), "utf-8"));
  assert.deepEqual(m.i, { direct: 4 }); // goto e mereu o intrare fără referrer
  assert.equal(m.p[STORY.id].slice(0, 3).join(), "1,1,0", JSON.stringify(m.p));
  assert.equal(Object.keys(m.a || {}).length, 1, JSON.stringify(m));
  assert.equal(Object.values(m.a)[0][0], 1);
  assert.ok(Object.keys(m.v || {}).some((k) => k.startsWith("poveste|calculator")), JSON.stringify(m.v));
  const visits = JSON.parse(readFileSync(join(bare.site, "api/data/vizite.json"), "utf-8")).zile[dayBack(0)];
  assert.deepEqual([visits.afisari.prezentare, visits.afisari.poveste, visits.afisari.jocuri, visits.afisari.despre], [1, 1, 1, 1]);
  await close(page);
});
