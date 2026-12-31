// Teste în browser (Chromium, Firefox sau WebKit/Safari + serverul PHP real) pentru site-ul din build/site.
// Rulare: python3 scripts/stories.py stage && BROWSER=webkit node --test tests/e2e/*.test.mjs
import { before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test } from "./cadere.mjs";
import { ADMIN, adminAccess, freshCode } from "./panou-fals.mjs";
import { createHash } from "node:crypto";

const require = createRequire(import.meta.url);
const ENGINE = process.env.BROWSER || "chromium";
const engine = require("playwright")[ENGINE];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const index = JSON.parse(readFileSync(join(ROOT, "build/site/stories/index.json"), "utf-8"));
// povestea de referință a testelor e mereu aceeași (prima publicată), oricâte povești noi apar
const STORY = index.stories.find((s) => s.id === "lio-si-steluta-cazatoare") || index.stories[0];
const STORY_URL = `${BASE}/poveste.html?id=${STORY.id}`;
const SHEETS = STORY.pages + 2; // copertă + pagini + final
// o poveste nouă primește vocea abia la publicare; testul vocii folosește una care o are deja
const VOICED = index.stories.find((s) => existsSync(join(ROOT, "build/site/stories", s.id, "audio/manifest.json")));

// mai multe procese PHP: o descărcare audio lungă (WebKit) nu mai ține pe loc celelalte cereri
const PHP_OPTIONS = { stdio: "ignore", env: { ...process.env, PHP_CLI_SERVER_WORKERS: "4" } };

let server, browser, site;

// Povești de probă (copii ale primei povești) cu categorii, vârste și durate diferite, pentru filtre.
const EXTRA = [
  { id: "test-ursul", title: "Ursulețul somnoros", categories: ["de-culcare", "animale"], age: "3-5", minutes: 3 },
  { id: "test-comoara", title: "Comoara din pădure", categories: ["aventuri", "amuzante"], age: "5-7", minutes: 6 },
  { id: "test-planete", title: "Lio printre planete", categories: ["invatam", "aventuri"], age: "5-7", minutes: 9 },
];

// data publicării: „Ursulețul somnoros” e nou (publicat azi), celelalte sunt vechi
const day = (offset) => { const d = new Date(Date.now() - offset * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const PUBLISHED = { "test-ursul": day(0) };

const LONG_TEXT = ("Într-o dimineață cu miros de trifoi, Aricel privea păsărelele care dansau printre norii pufoși. " +
  "— Uitați-vă la mine! a strigat el, întinzând lăbuțele ca două aripi. — Astăzi învăț să zbor! Piu, pasărea " +
  "albastră, a făcut un cerc deasupra lui. Cipi, cea galbenă, a ciripit curioasă, iar Riri, cu pieptul roșcat, " +
  "a coborât aproape de pământ. Aricel a simțit un gâdilat de aventură până în vârful țepilor lui mici strălucitori.");

function addExtraStories(root) {
  const library = JSON.parse(readFileSync(join(root, "stories/index.json"), "utf-8"));
  // biblioteca de test e mereu aceeași (prima poveste + cele de test), oricâte povești reale are site-ul
  library.stories = library.stories.filter((s) => s.id === STORY.id);
  library.stories.forEach((s) => { s.published = day(60); });
  for (const extra of EXTRA) {
    cpSync(join(root, "stories", STORY.id), join(root, "stories", extra.id), { recursive: true });
    const file = join(root, "stories", extra.id, "story.json");
    const story = JSON.parse(readFileSync(file, "utf-8"));
    Object.assign(story, { id: extra.id, title: extra.title, categories: extra.categories, age: extra.age });
    writeFileSync(file, JSON.stringify(story));
    library.stories.push({ ...STORY, ...extra, cover: STORY.cover.replace(STORY.id, extra.id), tags: [],
      published: PUBLISHED[extra.id] || day(60) });
  }
  writeFileSync(join(root, "stories/index.json"), JSON.stringify(library));
  // o poveste cu pagini de 70 de cuvinte lungi (maximul permis de reguli), pentru încăperea textului
  cpSync(join(root, "stories", STORY.id), join(root, "stories", "test-lunga"), { recursive: true });
  const longFile = join(root, "stories", "test-lunga", "story.json");
  const longStory = JSON.parse(readFileSync(longFile, "utf-8"));
  longStory.id = "test-lunga";
  longStory.pages.forEach((page) => { page.text = LONG_TEXT; page.narration = [{ text: LONG_TEXT }]; });
  writeFileSync(longFile, JSON.stringify(longStory));
  // povești personalizate: au doar link secret, nu intră în bibliotecă; cea neaprobată stă în zona protejată,
  // exact cum o pune `stories.py stage` când există ADMIN_PASSWORD
  for (const [id, approved] of [["test-ana-k7p2qx", false], ["test-ana-aprobata-q9w3zz", true]]) {
    const folder = approved ? join(root, "stories", id) : join(root, "api/data/previzualizare", id);
    cpSync(join(root, "stories", STORY.id), folder, { recursive: true });
    const file = join(folder, "story.json");
    const story = JSON.parse(readFileSync(file, "utf-8"));
    Object.assign(story, { id, title: "Ana și steluța", personalized: { for: "Ana" }, approved });
    writeFileSync(file, JSON.stringify(story));
  }
  adminAccess(root);
}

// corpul răspunsului se citește complet (altfel fetch din Node poate crăpa)
async function drain(response) { await response.arrayBuffer(); return response; }

before(async () => {
  site = mkdtempSync(join(tmpdir(), "iamlio-"));
  cpSync(join(ROOT, "build/site"), site, { recursive: true });
  rmSync(join(site, "api/data/citiri.json"), { force: true });
  addExtraStories(site);
  server = spawn("php", ["-S", `127.0.0.1:${PORT}`, "-t", site], PHP_OPTIONS);
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/stories/index.json`)).ok) break; } catch { /* încă pornește */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await engine.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
  rmSync(site, { recursive: true, force: true });
});

// Ferestrele deschise de un test se închid după el; altfel zeci de pagini cu animații rămân deschise și
// încetinesc tot browserul (mai ales WebKit fără placă video, pe serverele de test).
const openContexts = [];
afterEach(async () => {
  await Promise.all(openContexts.splice(0).map((context) => context.close().catch(() => {})));
});

// Implicit cu „Reducere mișcare” (testele nu așteaptă animațiile); testele animațiilor cer mișcarea explicit.
async function page(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
    reducedMotion: "reduce", ...options });
  openContexts.push(context);
  const p = await context.newPage();
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  // o încălcare a politicii de securitate (CSP) e tot o eroare: ceva din pagină ar fi fost blocat
  p.on("console", (m) => { if (/Content[ -]Security[ -]Policy/i.test(m.text())) p.errors.push(m.text()); });
  return p;
}

const current = (p) => p.evaluate(() => document.querySelector(".sheet.is-current")?.getAttribute("aria-label"));
const settle = (p, label) => p.waitForFunction((l) => document.querySelector(".sheet.is-current")?.getAttribute("aria-label") === l, label);

test("biblioteca afișează poveștile cu titlu și contor", async () => {
  const p = await page();
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  const card = p.locator(".story-card", { has: p.locator("h3", { hasText: STORY.title }) });
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator(".story-minutes").textContent(), `~${STORY.minutes} min`);
  assert.match(await card.locator(".story-reads").textContent(), /primul|Citită/);
  assert.deepEqual(p.errors, []);
});

test("navigare: butoane, tastatură, atingere, swipe, final și reluare", async () => {
  const p = await page({ reducedMotion: "no-preference" }); // întoarcerea animată a paginii
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  assert.equal(await p.textContent("#story-title"), STORY.title);
  assert.equal(await current(p), "Copertă");

  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  await p.click("#prev-btn");
  await settle(p, "Copertă");
  await p.keyboard.press("ArrowRight");
  await settle(p, "Pagina 1");

  const box = await p.locator("#book").boundingBox();
  const y = box.y + box.height / 2;
  await p.mouse.click(box.x + box.width * 0.8, y); // atingere în dreapta
  await settle(p, "Pagina 2");

  await p.mouse.move(box.x + box.width * 0.85, y); // swipe spre stânga
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.2, y, { steps: 10 });
  await p.mouse.up();
  await settle(p, "Pagina 3");

  // derulare verticală (ex. a textului) care se întoarce în același loc: NU întoarce pagina
  await p.mouse.move(box.x + box.width * 0.7, y);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.7, y - 120, { steps: 6 });
  await p.mouse.move(box.x + box.width * 0.7, y, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(400);
  assert.equal(await current(p), "Pagina 3");

  for (let i = 3; i < SHEETS - 1; i++) {
    await p.click("#next-btn");
    await settle(p, i + 1 === SHEETS - 1 ? "Sfârșit" : `Pagina ${i + 1}`);
  }
  assert.ok(await p.isDisabled("#next-btn"));
  await p.click("text=Citește din nou");
  await settle(p, "Copertă");
  assert.deepEqual(p.errors, []);
});

test("o singură voce: nicio pagină nu mai are de ales, iar pe site nu e niciun fișier al vocii vechi", async () => {
  const p = await page();
  for (const path of ["", "povesti/", "jocuri/", "invata/", "despre.html", "confidentialitate.html", `poveste.html?id=${STORY.id}`]) {
    await p.goto(`${BASE}/${path}`);
    assert.equal(await p.locator("[data-voice], .voice-switch, .menu-voice").count(), 0, path);
    assert.doesNotMatch(await p.content(), /masculin/i, path);
  }
  await p.waitForSelector(".sheet.is-current");
  await p.click("#settings-btn");
  assert.deepEqual(await p.$$eval("#settings .setting-label", (l) => l.map((x) => x.textContent)),
    ["Viteza vocii", "Lio dă singur paginile", "🌙 Mod de culcare"]);
  // pe telefonul culcat, viteza stă în stânga și cele două comutatoare unul sub altul în dreapta, fără colț gol
  await p.setViewportSize({ width: 844, height: 390 });
  const [speed, turn, bed] = await p.$$eval("#settings .setting:not(.setting-actions)", (l) => l.map((x) => x.getBoundingClientRect().toJSON()));
  assert.ok(speed.right < turn.left && turn.left === bed.left && turn.bottom <= bed.top + 1 && Math.abs(speed.bottom - bed.bottom) <= 1);
  const files = readdirSync(join(ROOT, "build/site"), { recursive: true });
  assert.deepEqual(files.filter((f) => /(^|\/)masculin(\/|$)/.test(f)), []);
  assert.deepEqual(p.errors, []);
});

test("cine alesese vocea masculină o aude pe cea feminină, iar preferința veche se șterge", { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
  const p = await page();
  const old = [];
  p.on("request", (r) => { if (r.url().includes("/masculin/")) old.push(r.url()); });
  await p.addInitScript(() => { if (!sessionStorage.getItem("pus")) { localStorage.setItem("iamlio-voce", "masculin"); sessionStorage.setItem("pus", "1"); } });
  await p.goto(`${BASE}/poveste.html?id=${VOICED.id}`);
  await p.waitForSelector(".sheet.is-current");
  assert.equal(await p.evaluate(() => localStorage.getItem("iamlio-voce")), null);
  // rezerva: vocea browserului, cea feminină în română dacă există
  assert.deepEqual(await p.evaluate(() => {
    const said = [];
    const fake = { getVoices: () => [{ name: "Emil", lang: "ro-RO", localService: true }, { name: "Alina Online", lang: "ro-RO", localService: false },
      { name: "Alina", lang: "ro-RO", localService: true }], speak: (u) => said.push(u), addEventListener() {}, cancel() {} };
    Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    Iamlio.speakWithBrowser("Bună!", { speed: 1 });
    return said.map((u) => [u.text, u.voice.name]);
  }), [["Bună!", "Alina"]]);
  const request = p.waitForRequest((r) => r.url().includes(`/stories/${VOICED.id}/audio/feminin/coperta.mp3`));
  await p.click("#play-btn");
  await request;
  assert.match(await p.getAttribute("#play-btn", "class"), /is-playing/);
  await p.click("#play-btn");
  assert.doesNotMatch(await p.getAttribute("#play-btn", "class"), /is-playing/);
  assert.deepEqual(old, []);
  assert.deepEqual(p.errors, []);
});

// Confidențialitatea promite că nimic nu pleacă la alții: o voce online a browserului ar trimite textul la firma lui.
const onlineVoiceOnly = () => {
  window.__spoken = [];
  const fake = { getVoices: () => [{ name: "Google română", lang: "ro-RO", localService: false }, { name: "English", lang: "en-US", localService: true }],
    speak: (u) => window.__spoken.push(u.text), addEventListener() {}, cancel() {} };
  Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
};

test("vocea de rezervă: una online nu primește niciodată textul, iar jocurile știu că replica nu se aude", async () => {
  const p = await page();
  await p.addInitScript(onlineVoiceOnly);
  await p.goto(`${BASE}/jocuri/`);
  await p.waitForFunction(() => window.Joaca);
  assert.deepEqual(await p.evaluate(() => {
    Joaca.addLines("jocuri", { "fara-fisier": "O replică fără fișier." });
    return [Iamlio.canSpeak(), Iamlio.speakWithBrowser("Bună!", {}), Joaca.silent("fara-fisier"), window.__spoken];
  }), [false, false, true, []]);
  assert.equal(await p.evaluate(() => new Promise((resolve) => { Joaca.say("fara-fisier", () => resolve("gata")); })), "gata", "jocul merge mai departe");
  assert.deepEqual(await p.evaluate(() => window.__spoken), []);
});

test("fără o voce pe dispozitiv, un fișier sau o listă de voci care nu a venit din prima se mai cere o dată",
  { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
    for (const lost of ["audio/manifest.json", "audio/feminin/coperta.mp3"]) {
      const p = await page();
      await p.addInitScript(onlineVoiceOnly);
      let asked = 0;
      await p.route((url) => url.pathname === `/stories/${VOICED.id}/${lost}`, (route) => {
        asked += 1;
        return asked === 1 ? route.abort() : route.continue();
      });
      await p.goto(`${BASE}/poveste.html?id=${VOICED.id}`);
      await p.waitForSelector(".sheet.is-current");
      await p.click("#play-btn");
      await p.waitForFunction(() => [...document.querySelectorAll("audio")].some((a) => /coperta\.mp3/.test(a.src) && !a.paused && a.currentTime > 0), null, { timeout: 8000 });
      assert.match(await p.getAttribute("#play-btn", "class"), /is-playing/, lost);
      assert.deepEqual(await p.evaluate(() => window.__spoken), [], lost);
      await p.close();
    }
  });

test("fără fișiere și fără voce pe dispozitiv: butonul de citire nu rămâne „apăsat”", async () => {
  const p = await page();
  await p.addInitScript(onlineVoiceOnly);
  await p.route("**/manifest.json", (route) => route.fulfill({ status: 404, body: "" }));
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#play-btn");
  await p.waitForFunction(() => !document.getElementById("play-btn").classList.contains("is-playing"));
  assert.deepEqual(await p.evaluate(() => window.__spoken), []);
  assert.deepEqual(p.errors, []);
});

test("contorul: o citire pe vizitator, apoi afișat în bibliotecă și în poveste", async () => {
  const p = await page();
  await p.goto(STORY_URL);
  await p.waitForFunction(() => !document.getElementById("story-reads").hidden);
  assert.equal(await p.textContent("#story-reads"), "Citită o dată");
  const again = await (await fetch(`${BASE}/api/citiri.php?id=${STORY.id}`, { method: "POST" })).json();
  assert.equal(again.numarat, false);
  assert.equal(again.citiri[STORY.id], 1);
  const status = async (url, method) => { const r = await fetch(url, { method }); await r.text(); return r.status; };
  assert.equal(await status(`${BASE}/api/citiri.php?id=nu-exista`, "POST"), 404);
  assert.equal(await status(`${BASE}/api/citiri.php?id=../etc`, "POST"), 404);
  assert.equal(await status(`${BASE}/api/citiri.php`, "DELETE"), 405);
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-reads");
  const card = p.locator(".story-card", { has: p.locator("h3", { hasText: STORY.title }) });
  assert.equal(await card.locator(".story-reads").textContent(), "Citită o dată");
});

test("biblioteca apare chiar dacă contorul de citiri nu răspunde, iar contorul vine după", async () => {
  const p = await page();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await p.route("**/api/citiri.php*", async (route) => { await held; await route.continue().catch(() => {}); });
  try {
    await p.goto(`${BASE}/povesti/`);
    await p.waitForSelector(".story-card", { timeout: 5000 });
    assert.equal(await p.locator(".story-reads").count(), 0, "fără contor cât timp nu a răspuns");
  } finally {
    release(); // cererea ținută pe loc nu rămâne agățată nici dacă testul pică
  }
  await p.waitForSelector(".story-reads");
  assert.deepEqual(p.errors, []);
});

test("biblioteca: dacă lista poveștilor nu vine, o cere din nou o dată", async () => {
  const p = await page();
  let attempts = 0;
  await p.route("**/stories/index.json", (route) => {
    attempts += 1;
    return attempts === 1 ? route.abort() : route.continue();
  });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  assert.equal(attempts, 2);
});

test("fără zoom la dublă atingere (mărirea cu două degete rămâne)", async () => {
  const p = await page();
  for (const url of [`${BASE}/`, `${BASE}/povesti/`, STORY_URL]) {
    await p.goto(url);
    const values = await p.evaluate(() => [document.documentElement, document.body, document.querySelector("button")]
      .map((node) => getComputedStyle(node).touchAction));
    assert.deepEqual(values, ["manipulation", "manipulation", "manipulation"], url);
    const viewport = await p.getAttribute('meta[name="viewport"]', "content");
    assert.ok(!/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\D|$)/.test(viewport), "mărirea nu e interzisă");
  }
});

test("contorul public nu dezvăluie link-urile secrete ale poveștilor personalizate", async () => {
  const secret = "test-ana-aprobata-q9w3zz";
  const post = await fetch(`${BASE}/api/citiri.php?id=${secret}`, { method: "POST" });
  await post.arrayBuffer();
  assert.equal(post.status, 404, "o poveste din afara bibliotecii nu se numără");
  const p = await page();
  await p.goto(`${BASE}/poveste.html?id=${secret}`);
  await p.waitForSelector(".sheet.is-current");
  await p.waitForTimeout(500);
  const all = await (await fetch(`${BASE}/api/citiri.php`)).json();
  assert.ok(!Object.keys(all.citiri).includes(secret), "id-ul secret nu apare în răspunsul public");
});

test("poveste inexistentă: mesaj clar, fără erori", async () => {
  const p = await page();
  await p.goto(`${BASE}/poveste.html?id=nu-exista`);
  await p.waitForSelector(".reader-error");
  assert.match(await p.textContent(".reader-error"), /Nu am găsit/);
  assert.deepEqual(p.errors, []);
});

for (const [name, viewport] of [["telefon", [375, 667]], ["telefon culcat", [844, 390]], ["telefon mic culcat", [667, 375]],
  ["tabletă", [820, 1180]], ["tabletă culcată", [1180, 820]], ["calculator", [1440, 900]]]) {
  test(`ecran ${name}: fără derulare laterală, textul încape pe fiecare pagină a fiecărei povești`, async () => {
    // mișcare redusă doar ca testul să fie rapid; așezarea paginii e aceeași
    const p = await page({ viewport: { width: viewport[0], height: viewport[1] }, reducedMotion: "reduce" });
    for (const url of [`${BASE}/`, `${BASE}/povesti/`, STORY_URL, `${BASE}/confidentialitate.html`]) {
      await p.goto(url);
      await p.waitForTimeout(300);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, url);
    }
    // toate poveștile reale, plus una cu pagini de 70 de cuvinte (maximul din reguli)
    for (const story of [...index.stories, { id: "test-lunga", pages: STORY.pages }]) {
      await p.goto(`${BASE}/poveste.html?id=${story.id}`);
      await p.waitForSelector(".sheet.is-current");
      for (let i = 1; i < story.pages + 2; i++) {
        await p.keyboard.press("ArrowRight");
        await p.waitForFunction(() => !document.querySelector(".sheet.is-turning"));
        await p.waitForFunction(() => [...document.querySelectorAll(".sheet.is-current img")].every((img) => img.complete));
        await p.evaluate(() => document.fonts.ready);
        await p.waitForTimeout(150); // potrivirea textului se reface la 100 ms după o schimbare
        const fit = await p.evaluate(() => {
          const text = document.querySelector(".sheet.is-current .sheet-text");
          return text ? { overflow: text.scrollHeight > text.clientHeight + 2, size: parseFloat(getComputedStyle(text).fontSize),
            scroll: text.scrollHeight, client: text.clientHeight, fonts: document.fonts.status } : { overflow: false, size: 99 };
        });
        assert.equal(fit.overflow, false, `${story.id}, pagina ${i}: ${JSON.stringify(fit)}`);
        assert.ok(fit.size >= 13, `${story.id}, pagina ${i}: litera de ${fit.size}px e prea mică`);
      }
    }
    for (const control of ["#play-btn", "#next-btn", "#prev-btn"]) {
      assert.ok(await p.isVisible(control), control);
    }
    assert.deepEqual(p.errors, []);
  });
}

for (const [name, viewport] of [["telefon", [390, 844]], ["telefon mic", [360, 640]], ["telefon culcat", [844, 390]], ["tabletă", [1024, 768]]]) {
  test(`butoane pentru degete mici, ${name}: săgețile și Lio mari, restul de cel puțin 44 px`, async () => {
    const p = await page({ viewport: { width: viewport[0], height: viewport[1] } });
    await p.goto(STORY_URL);
    await p.waitForSelector(".sheet.is-current");
    const size = (selector) => p.$eval(selector, (e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); });
    for (const nav of ["#prev-btn", "#next-btn"]) assert.ok(await size(nav) >= 56, `${nav}: ${await size(nav)} px`);
    assert.ok(await size("#play-btn") >= 60, `#play-btn: ${await size("#play-btn")} px`);
    const small = await p.$$eval(".reader-bar a, .reader-bar button", (nodes) => nodes
      .map((e) => { const r = e.getBoundingClientRect(); return [e.className, Math.round(Math.min(r.width, r.height))]; })
      .filter(([, s]) => s && s < 44));
    assert.deepEqual(small, []);
  });
}

test("securitate: fiecare pagină are politica de conținut (doar fișiere proprii, fără scripturi din pagină)", async () => {
  for (const url of ["", "povesti/", "jocuri/", "invata/", "poveste.html", "confidentialitate.html", "despre.html", "admin/", `p/${STORY.id}.html`]) {
    const html = await (await fetch(`${BASE}/${url}`)).text();
    const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
    assert.ok(csp, `${url || "/"}: lipsește politica`);
    assert.ok(!csp[1].includes("unsafe-eval") && !/script-src[^;]*unsafe-inline/.test(csp[1]), csp[1]);
    assert.ok(!/<script>/.test(html), `${url || "/"}: script direct în pagină`);
  }
  const api = await fetch(`${BASE}/api/citiri.php`);
  await api.arrayBuffer();
  assert.equal(api.headers.get("x-frame-options"), "DENY");
});

test("textul lung încape și când fontul, contorul și imaginile vin târziu (conexiune lentă)", async () => {
  const p = await page({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  // „Citită de X ori” apare târziu în bara de sus, care crește și micșorează cartea
  for (const pattern of ["**/stories/test-lunga/images/**", "**/assets/fonts/*.woff2"]) {
    await p.route(pattern, async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
  }
  // povestea de test nu e în bibliotecă (contorul real n-o numără): contorul răspunde târziu, simulat
  await p.route("**/api/citiri.php*", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ citiri: { "test-lunga": 3 }, numarat: true }) });
  });
  await p.goto(`${BASE}/poveste.html?id=test-lunga`);
  await p.waitForSelector(".sheet.is-current");
  // pagina 1 se deschide înainte ca bara de sus să crească; apoi apare contorul, fără să mai dăm pagina
  await p.keyboard.press("ArrowRight");
  await p.waitForFunction(() => document.getElementById("story-reads").hidden === false, null, { timeout: 10000 });
  await p.waitForFunction(() => [...document.querySelectorAll(".sheet.is-current img")].every((img) => img.complete && img.naturalWidth));
  await p.waitForFunction(() => document.fonts.status === "loaded" && [...document.fonts].some((f) => f.status === "loaded"));
  await p.waitForTimeout(400);
  const overflow = await p.evaluate(() => {
    const text = document.querySelector(".sheet.is-current .sheet-text");
    return text.scrollHeight > text.clientHeight + 2;
  });
  assert.equal(overflow, false);
});

test("mișcare redusă: pagina se schimbă imediat", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  const start = Date.now();
  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  // animația normală durează 1300 ms; sub 1000 ms (cu tot cu clicul, pe un server încărcat) înseamnă fără animație
  assert.ok(Date.now() - start < 1000, `a durat ${Date.now() - start} ms`);
});

test("animația paginii: camera se mișcă pe pagina curentă, cu efectul ales în poveste", async () => {
  const story = JSON.parse(readFileSync(join(ROOT, "build/site/stories", STORY.id, "story.json"), "utf-8"));
  const first = story.pages[0].animation;
  const p = await page({ reducedMotion: "no-preference" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  const state = await p.evaluate(() => {
    const art = document.querySelector(".sheet.is-current .sheet-art");
    const next = document.querySelector(".sheet.is-next .sheet-art img");
    return {
      classes: art.className,
      animation: getComputedStyle(art.querySelector("img")).animationName,
      nextAnimation: next ? getComputedStyle(next).animationName : "none",
      bits: art.querySelectorAll(".fx span").length,
      fxHidden: art.querySelector(".fx")?.getAttribute("aria-hidden"),
    };
  });
  assert.match(state.classes, new RegExp(`cam-${first.camera}`));
  assert.equal(state.animation, first.camera === "still" ? "none" : `cam-${first.camera}`);
  assert.equal(state.nextAnimation, "none", "doar pagina curentă se mișcă");
  if (first.effect !== "none") {
    assert.ok(state.bits > 0, "efectul paginii apare");
    assert.equal(state.fxHidden, "true", "efectul e doar decor pentru cititoarele de ecran");
  }
  assert.deepEqual(p.errors, []);
});

test("animația paginii: cu „Reducere mișcare” imaginea stă pe loc și nu apar efecte", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  const state = await p.evaluate(() => ({
    animations: [...document.querySelectorAll(".sheet-art img")].map((img) => getComputedStyle(img).animationName),
    bits: document.querySelectorAll(".fx span").length,
  }));
  assert.ok(state.animations.every((name) => name === "none"), state.animations.join(","));
  assert.equal(state.bits, 0);
});

test("nicio pagină nu încarcă nimic de la alte site-uri (fonturi, reclame, urmărire)", async () => {
  const p = await page();
  const external = [];
  p.on("request", (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith("data:")) external.push(r.url()); });
  for (const url of [`${BASE}/`, `${BASE}/povesti/`, STORY_URL, `${BASE}/confidentialitate.html`]) {
    await p.goto(url);
    await p.waitForLoadState("networkidle");
  }
  assert.deepEqual(external, []);
});

const audioState = (p) => p.evaluate(() => {
  const a = document.querySelector("audio");
  return { rate: a.playbackRate, volume: a.volume, src: a.src };
});

test("pagini pe categorii: statice, cu poveștile categoriei, legate din pagina principală și din sitemap", async () => {
  const story = JSON.parse(readFileSync(join(ROOT, "build/site/stories", STORY.id, "story.json"), "utf-8"));
  const slugs = { "de-culcare": "povesti-de-culcare", aventuri: "povesti-cu-aventuri", animale: "povesti-cu-animale",
    prietenie: "povesti-despre-prietenie", invatam: "povesti-educative", amuzante: "povesti-amuzante" };
  const slug = slugs[story.categories[0]];
  const html = await (await fetch(`${BASE}/${slug}.html`)).text();
  assert.ok(html.includes(`href="p/${STORY.id}.html"`), "povestea apare în pagina categoriei ei");
  assert.ok(html.includes(`<link rel="canonical" href="https://iamlio.ro/${slug}.html">`));
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.ok(data["@graph"].some((x) => x["@type"] === "BreadcrumbList"));
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`<loc>https://iamlio.ro/${slug}.html</loc>`));
  const p = await page({ javaScriptEnabled: false });
  await p.goto(`${BASE}/povesti/`);
  await p.click(".story-index summary"); // lista e strânsă, dar se deschide și fără JavaScript
  assert.ok(await p.isVisible(`.story-index a[href="${slug}.html"]`), "legată din pagina principală");
  await p.goto(`${BASE}/p/${STORY.id}.html`);
  assert.ok(await p.isVisible(`.facts a[href="../${slug}.html"]`), "legată din pagina poveștii");
  await p.goto(`${BASE}/${slug}.html`);
  assert.ok(await p.evaluate(() => [...document.images].every((img) => img.complete)), "imaginile se încarcă");
  assert.deepEqual(p.errors, []);
});

test("pagina principală nu sare la încărcare (fonturi, listă și contor care vin târziu)", async () => {
  const p = await page({ viewport: { width: 412, height: 823 }, reducedMotion: "reduce" });
  await p.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; })
      .observe({ type: "layout-shift", buffered: true });
  });
  for (const [pattern, ms] of [["**/*.woff2", 1500], ["**/stories/index.json", 800], ["**/api/citiri.php*", 1200]]) {
    await p.route(pattern, async (route) => { await new Promise((r) => setTimeout(r, ms)); await route.continue(); });
  }
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-reads");
  await p.waitForTimeout(800);
  const cls = await p.evaluate(() => window.__cls);
  assert.ok(cls < 0.1, `Cumulative Layout Shift ${cls.toFixed(3)} (Google cere sub 0,1)`);
});

test("pagina poveștii: statică (fără JavaScript), cu text, date structurate, copertă de distribuire și buton spre cititor", async () => {
  const story = JSON.parse(readFileSync(join(ROOT, "build/site/stories", STORY.id, "story.json"), "utf-8"));
  const html = await (await fetch(`${BASE}/p/${STORY.id}.html`)).text();
  assert.ok(html.includes(`<meta property="og:title" content="${STORY.title}">`));
  assert.ok(!html.includes('http-equiv="refresh"'), "nu mai redirecționează: e pagina indexată");
  assert.ok(html.includes(`<link rel="canonical" href="https://iamlio.ro/p/${STORY.id}.html">`));
  const image = html.match(/property="og:image" content="https:\/\/[^/]+\/(p\/[^"?]+\.jpg)\?v=/);
  assert.ok(image, "og:image cu coperta poveștii");
  const response = await fetch(`${BASE}/${image[1]}`);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.ok((await response.arrayBuffer()).byteLength > 10000);
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.equal(data.name, STORY.title);
  assert.equal(data.inLanguage, "ro");

  const p = await page({ javaScriptEnabled: false });
  await p.goto(`${BASE}/p/${STORY.id}.html`);
  assert.equal(await p.textContent("h1"), STORY.title);
  assert.ok((await p.textContent(".text")).includes(story.pages[0].text.slice(0, 40)), "textul poveștii e în pagină");
  assert.ok(await p.evaluate(() => document.querySelector(".cover").naturalWidth > 0), "coperta se încarcă");
  assert.deepEqual(p.errors, []);

  const q = await page();
  await q.goto(`${BASE}/p/${STORY.id}.html`);
  await q.click(".read >> nth=0");
  await q.waitForURL(/poveste\.html\?id=/);
  await q.waitForSelector(".sheet.is-current");
  assert.equal(await q.getAttribute('link[rel="canonical"]', "href"), `${BASE}/p/${STORY.id}.html`,
    "cititorul trimite motoarele de căutare spre pagina statică");
  await q.click("#settings-btn");
  assert.ok(await q.isVisible("#share-btn"));
  assert.deepEqual(q.errors, []);
});

test("Google și AI: sitemap cu paginile poveștilor și copertele lor, robots.txt, llms.txt, lista poveștilor fără JavaScript", async () => {
  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  assert.ok(sitemap.includes(`<loc>https://iamlio.ro/p/${STORY.id}.html</loc>`));
  assert.ok(sitemap.includes(`<image:loc>https://iamlio.ro/stories/${STORY.id}/`));
  assert.ok(!sitemap.includes("test-ana"), "poveștile personalizate (link secret) nu apar");
  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  assert.match(robots, /Sitemap: https:\/\/iamlio\.ro\/sitemap\.xml/);
  assert.match(robots, /Disallow: \/api\//);
  const llms = await (await fetch(`${BASE}/llms.txt`)).text();
  assert.match(llms, /^# Iamlio/);
  assert.ok(llms.includes(`[${STORY.title}](https://iamlio.ro/p/${STORY.id}.html)`));
  const full = await (await fetch(`${BASE}/llms-full.txt`)).text();
  assert.ok(full.includes(`## ${STORY.title}`));

  const p = await page({ javaScriptEnabled: false });
  await p.goto(`${BASE}/povesti/`);
  assert.ok((await (await fetch(`${BASE}/povesti/`)).text()).includes(`<a href="p/${STORY.id}.html">`), "legăturile sunt în HTML");
  await p.click(".story-index summary");
  assert.ok((await p.locator(`.story-index a[href="p/${STORY.id}.html"]`).boundingBox()).height >= 44, "rânduri bune pentru degete");
  assert.ok(await p.isVisible(`.story-index a[href="p/${STORY.id}.html"]`), "legăturile se văd și fără JavaScript");
  // cardurile sunt deja în pagină (nu sar când pornește JavaScript-ul), cu prima copertă descărcată imediat
  assert.ok(await p.locator(".story-card").count() >= 1, "cardurile sunt scrise direct în pagină");
  assert.equal(await p.getAttribute(".story-card img >> nth=0", "fetchpriority"), "high");
  assert.match(await p.getAttribute(".story-card img >> nth=0", "srcset"), /-mic\.webp\?v=\w+ 768w/);
  const data = JSON.parse(await p.textContent('script[type="application/ld+json"]'));
  assert.ok(data["@graph"].some((x) => x["@type"] === "ItemList"));
  await p.goto(`${BASE}/`);
  const home = JSON.parse(await p.textContent('script[type="application/ld+json"]'));
  assert.ok(home["@graph"].some((x) => x["@type"] === "WebSite"));
  for (const section of ["povesti", "jocuri", "invata"]) assert.ok(sitemap.includes(`<loc>https://iamlio.ro/${section}/</loc>`), section);
  assert.deepEqual(p.errors, []);
});

test("dialogul de setări păstrează focusul cu Tab și Shift+Tab", async () => {
  const p = await page();
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#settings-btn");
  const inside = () => p.evaluate(() => document.getElementById("settings").contains(document.activeElement));
  for (let i = 0; i < 25; i++) {
    await p.keyboard.press("Tab");
    assert.ok(await inside(), `după ${i + 1} × Tab focusul a ieșit din dialog`);
  }
  for (let i = 0; i < 25; i++) {
    await p.keyboard.press("Shift+Tab");
    assert.ok(await inside(), `după ${i + 1} × Shift+Tab focusul a ieșit din dialog`);
  }
  await p.keyboard.press("Escape");
  assert.equal(await p.evaluate(() => document.activeElement.id), "settings-btn");
});

test("setări: viteza vocii și modul de culcare se aplică și se păstrează", { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(`${BASE}/poveste.html?id=${VOICED.id}`);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#settings-btn");
  assert.ok(await p.isVisible("#settings .settings-panel"));
  await p.click('[data-speed="0.8"]');
  await p.click("#bedtime");
  await p.keyboard.press("Escape");
  assert.ok(await p.isHidden("#settings"));
  assert.match(await p.getAttribute("body", "class"), /bedtime/);
  await p.click("#play-btn");
  await p.waitForFunction(() => document.querySelector("audio").src.includes(".mp3"));
  const state = await audioState(p);
  assert.equal(state.rate, 0.8);
  assert.equal(state.volume, 0.7);
  await p.click("#play-btn");
  await p.reload();
  await p.waitForSelector(".sheet.is-current");
  assert.match(await p.getAttribute("body", "class"), /bedtime/);
  assert.equal(await p.getAttribute('[data-speed="0.8"]', "aria-pressed"), "true");
  assert.deepEqual(p.errors, []);
});

test("reluare: povestea continuă de la pagina la care a rămas copilul", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  assert.ok(await p.isHidden(".resume"));
  for (let i = 1; i <= 3; i++) {
    await p.click("#next-btn");
    await settle(p, `Pagina ${i}`);
  }
  await p.reload();
  await p.waitForSelector(".resume:not([hidden])");
  assert.match(await p.textContent(".resume-text"), /pagina 3/);
  await p.click(".resume-continue");
  await settle(p, "Pagina 3");
  for (let i = 4; i < SHEETS; i++) {
    await p.click("#next-btn");
    await settle(p, i === SHEETS - 1 ? "Sfârșit" : `Pagina ${i}`);
  }
  await p.reload();
  await p.waitForSelector(".sheet.is-current");
  assert.ok(await p.isHidden(".resume"), "după ce povestea a fost terminată, nu mai propune reluarea");
});

test("evidențiere: replica citită se colorează sincron cu vocea", { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
  const p = await page({ reducedMotion: "reduce" });
  // momente cunoscute pentru pagina 1, ca testul să nu depindă de durata reală a vocii
  await p.route("**/audio/manifest.json*", async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.timing = { feminin: { "pagina-01.mp3": [[0, 0.4], [0.5, 30]] } };
    await route.fulfill({ json: manifest });
  });
  await p.goto(`${BASE}/poveste.html?id=${VOICED.id}`);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  const spans = await p.locator(".sheet.is-current .seg").count();
  assert.ok(spans >= 2, "textul paginii are replicile marcate");
  await p.click("#play-btn");
  await p.waitForFunction(() => document.querySelector("audio").readyState >= 1);
  await p.evaluate(() => { document.querySelector("audio").currentTime = 1; });
  await p.waitForFunction(() => document.querySelectorAll(".sheet.is-current .seg")[1].classList.contains("is-spoken"));
  assert.equal(await p.locator(".sheet.is-current .seg.is-spoken").count(), 1);
  await p.click("#play-btn");
  await p.waitForTimeout(500); // browserul mai trimite o actualizare de timp după pauză
  assert.equal(await p.locator(".seg.is-spoken").count(), 0);
});

test("telefon culcat foarte mic: coperta încape și după ce vine contorul, iar pe final întrebarea și fețele stau întregi în carte", async () => {
  for (const [width, height] of [[568, 320], [667, 375]]) {
    const p = await page({ viewport: { width, height } });
    let give;
    const later = new Promise((ok) => { give = ok; }); // contorul vine după ce textul copertei și-a găsit mărimea
    await p.route("**/api/citiri.php*", async (route) => { await later; await route.fulfill({ json: { citiri: { [STORY.id]: 1234 }, numarat: true } }); });
    await p.goto(`${BASE}/poveste.html?id=${STORY.id}`);
    await p.waitForSelector(".cover-hint");
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    give();
    await p.waitForFunction(() => document.querySelector(".cover-reads").textContent);
    const out = (inside, box) => p.evaluate(([what, frame]) => {
      const b = document.querySelector(frame).getBoundingClientRect();
      return [...document.querySelectorAll(what)].map((n) => [n.textContent.trim() || n.getAttribute("aria-label"), n.getBoundingClientRect()])
        .filter(([, r]) => r.width && (r.left < b.left + 2 || r.right > b.right - 2 || r.top < b.top - 1 || r.bottom > b.bottom - 1)).map(([name]) => name);
    }, [inside, box]);
    assert.deepEqual(await out(".cover-text > *, .cover-hint .hint", ".cover-text"), [], `coperta la ${width}x${height}`);
    for (let i = 1; i < SHEETS; i++) {
      await p.keyboard.press("ArrowRight");
      await settle(p, i === SHEETS - 1 ? "Sfârșit" : `Pagina ${i}`);
    }
    const broken = await p.$$eval(".page-text .nerupt", (nodes) => nodes.filter((n) => n.getClientRects().length > 1).map((n) => n.textContent));
    assert.deepEqual(broken, [], "cuvintele cu cratimă nu se rup");
    await p.click("#settings-btn");
    await p.waitForTimeout(100);
    const rows = await p.$$eval(".speed-switch button", (nodes) => new Set(nodes.map((n) => Math.round(n.getBoundingClientRect().top))).size);
    assert.equal(rows, 1, "vitezele stau pe un rând");
    await p.click("#settings-close");
    const end = ".is-current .sheet-end";
    assert.deepEqual(await out(`${end} > *, ${end} button, ${end} a`, end), [], `finalul la ${width}x${height}`);
    const touching = await p.evaluate((sheet) => {
      const all = [...document.querySelectorAll(`${sheet} button, ${sheet} a`)].map((n) => [n.textContent.trim() || n.getAttribute("aria-label"), n.getBoundingClientRect()]).filter(([, r]) => r.width);
      return all.flatMap(([a, r], i) => all.slice(i + 1).filter(([, o]) => Math.min(r.right, o.right) - Math.max(r.left, o.left) > 0 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 0).map(([b]) => `${a} / ${b}`));
    }, end);
    assert.deepEqual(touching, [], "butoanele nu se ating");
    assert.deepEqual(p.errors, []);
  }
});

test("aplicație: manifest și pictograme pentru „Adaugă pe ecranul principal”", async () => {
  const manifest = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
  assert.equal(manifest.short_name, "Iamlio");
  for (const icon of manifest.icons) {
    const response = await fetch(`${BASE}/${icon.src}`);
    const body = await response.arrayBuffer(); // corpul se citește complet (altfel fetch din Node poate crăpa)
    assert.equal(response.status, 200, icon.src);
    assert.ok(body.byteLength > 1000, icon.src);
  }
  const p = await page();
  await p.goto(STORY_URL);
  await p.click("#settings-btn");
  const offered = await p.isVisible("#fullscreen-btn") || await p.isVisible("#fullscreen-hint");
  assert.ok(offered, "ecranul complet e oferit (buton sau explicație pentru iPhone)");
});

const cardTitles = (p) => p.$$eval(".story-card h3", (nodes) => nodes.map((n) => n.textContent));

for (const [name, viewport] of [["telefon", [390, 844]], ["telefon mic", [360, 640]], ["tabletă", [1024, 768]]]) {
  test(`pagina principală, ${name}: prima copertă se vede întreagă fără derulare`, async () => {
    const p = await page({ viewport: { width: viewport[0], height: viewport[1] } });
    await p.goto(`${BASE}/povesti/`);
    await p.waitForSelector(".story-card");
    const cover = await p.evaluate(() => document.querySelector(".story-cover").getBoundingClientRect().toJSON());
    assert.ok(cover.top >= 0 && cover.bottom <= viewport[1], `coperta e între ${cover.top} și ${cover.bottom} px`);
  });
}

test("„Lio, alege tu!”: deschide altă poveste decât data trecută, gata de citit", async () => {
  const p = await page();
  let previous = "";
  for (let i = 0; i < 6; i++) {
    await p.goto(`${BASE}/povesti/`);
    await p.waitForSelector("#lio-picks:not([hidden])");
    await p.click("#lio-picks");
    await p.waitForURL(/poveste\.html\?id=/);
    await p.waitForSelector(".sheet.is-current");
    const id = new URL(p.url()).searchParams.get("id");
    assert.ok(id && id !== previous, `a ales ${id} după ${previous}`);
    assert.ok(!p.url().includes("citeste=1"), "la reîncărcare nu mai pornește singură");
    previous = id;
  }
  // vocea a pornit singură sau, dacă browserul a cerut o atingere, Lio așteaptă (nu rămâne „blocat” pornit fără sunet)
  await p.waitForTimeout(500);
  const state = await p.evaluate(() => ({
    playing: document.getElementById("play-btn").classList.contains("is-playing"),
    paused: document.querySelector("audio").paused,
  }));
  assert.ok(state.playing ? !state.paused : true, JSON.stringify(state));
  assert.deepEqual(p.errors, []);
});

test("„Lio, alege tu!”: dacă browserul blochează sunetul, Lio așteaptă o atingere, fără vocea browserului", { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
  const p = await page();
  await p.addInitScript(() => {
    window.__spoken = 0;
    HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException("blocat", "NotAllowedError")); };
    if (window.speechSynthesis) speechSynthesis.speak = () => { window.__spoken++; };
  });
  await p.goto(`${BASE}/poveste.html?id=${VOICED.id}&citeste=1`);
  await p.waitForSelector(".sheet.is-current");
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => document.getElementById("play-btn").classList.contains("is-playing")), false);
  assert.equal(await p.evaluate(() => window.__spoken), 0);
  assert.equal(await p.getAttribute(".sheet.is-current", "aria-label"), "Copertă");
  // un semn static arată unde să apeși; dispare la apăsare
  assert.ok(await p.isVisible(".tap-hint"));
  assert.match(await p.getAttribute("#play-btn", "class"), /needs-tap/);
  await p.click("#play-btn");
  assert.ok(await p.isHidden(".tap-hint"));
});

test("„Nou” și „Povestea săptămânii”: după data publicării, povestea săptămânii prima", async () => {
  const p = await page({ viewport: { width: 1280, height: 900 } });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  assert.equal((await cardTitles(p))[0], "Ursulețul somnoros", "povestea publicată săptămâna aceasta e prima");
  const first = p.locator(".story-card").first();
  assert.equal(await first.locator(".story-featured").count(), 1);
  assert.equal(await first.locator(".story-new").count(), 1);
  assert.equal(await p.locator(".story-new").count(), 1, "doar povestea publicată recent e „Nou”");
  assert.equal(await p.locator(".story-featured").count(), 1);
});

test("„Povestea săptămânii” fără povești noi: una din bibliotecă, aceeași toată săptămâna; sub trei povești nu apare", async () => {
  const p = await page({ viewport: { width: 1280, height: 900 } });
  let keep = 4;
  await p.route("**/stories/index.json*", async (route) => {
    const body = await (await route.fetch()).json();
    body.stories = body.stories.slice(0, keep).map((s) => ({ ...s, published: "2020-01-01" }));
    await route.fulfill({ json: body });
  });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  assert.equal(await p.locator(".story-new").count(), 0);
  assert.equal(await p.locator(".story-featured").count(), 1);
  const featured = await p.locator(".story-card").first().locator("h3").textContent();
  await p.reload();
  await p.waitForSelector(".story-card");
  assert.equal(await p.locator(".story-card").first().locator("h3").textContent(), featured);
  keep = 2;
  await p.reload();
  await p.waitForSelector(".story-card");
  assert.equal(await p.locator(".story-featured").count(), 0);
});

test("„Lio, alege tu!” apare doar de la trei povești", async () => {
  const p = await page();
  await p.route("**/stories/index.json*", async (route) => {
    const body = await (await route.fetch()).json();
    body.stories = body.stories.slice(0, 2);
    await route.fulfill({ json: body });
  });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card .fav-btn"); // cardurile refăcute de JavaScript din lista reală
  assert.ok(await p.isHidden("#lio-picks"));
});

test("cu o singură poveste nu apare butonul „Filtre”", async () => {
  const p = await page();
  await p.route("**/stories/index.json*", async (route) => {
    const body = await (await route.fetch()).json();
    body.stories = body.stories.slice(0, 1);
    await route.fulfill({ json: body });
  });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card .fav-btn"); // cardurile refăcute de JavaScript din lista reală
  assert.ok(await p.isHidden("#filters-toggle"));
  assert.ok(await p.isHidden("#filters"));
});

test("filtre: categorie, durată, favorite, păstrate în adresă, cu mesaj când nu se potrivește nimic", async () => {
  const p = await page({ viewport: { width: 1280, height: 900 } });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  assert.equal((await cardTitles(p)).length, 1 + EXTRA.length);
  assert.ok(await p.isHidden("#filters"), "filtrele stau strânse sub butonul „Filtre”");
  // vârsta nu se afișează nicăieri pe site: nici filtru, nici pe carduri
  assert.equal(await p.locator('[data-filter="varsta"]').count(), 0);
  assert.ok(!/\d[–-]\d ani/.test(await p.textContent("body")), "fără „3–7 ani” pe pagină");
  await p.click("#filters-toggle");
  assert.equal(await p.getAttribute("#filters-toggle", "aria-expanded"), "true");
  await p.click('#category-chips [data-value="animale"]');
  assert.deepEqual(await cardTitles(p), ["Ursulețul somnoros"]);
  assert.match(p.url(), /categorie=animale/);
  await p.click('#category-chips [data-value=""]');
  await p.click('[data-filter="durata"] [data-value="lungi"]');
  assert.deepEqual(await cardTitles(p), ["Lio printre planete"]);
  await p.click('#category-chips [data-value="amuzante"]');
  assert.equal(await p.locator(".empty-state").count(), 1);
  await p.click('#category-chips [data-value=""]');
  assert.deepEqual(await cardTitles(p), ["Lio printre planete"]);
  await p.reload();
  await p.waitForSelector(".story-card");
  assert.deepEqual(await cardTitles(p), ["Lio printre planete"], "filtrul rămâne după reîncărcare");
  assert.ok(await p.isVisible("#filters"), "cu filtre alese în adresă, panoul e deschis");
  assert.equal(await p.textContent("#filters-badge"), "1");
  assert.equal(await p.getAttribute('[data-filter="durata"] [data-value="lungi"]', "aria-pressed"), "true");
  assert.match(await p.textContent("#results-count"), /1 din 4/);
  assert.deepEqual(p.errors, []);
});

test("favorite: inimioara de pe card și din poveste, filtrul „Favorite”", async () => {
  const p = await page({ viewport: { width: 1280, height: 900 } });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  await p.click("#filters-toggle");
  await p.click("#favorites-filter");
  assert.match(await p.textContent(".empty-state"), /Încă nu ai povești favorite/);
  await p.click("#favorites-filter");
  const card = p.locator(".story-card", { hasText: "Comoara din pădure" });
  await card.locator(".fav-btn").click();
  assert.equal(await card.locator(".fav-btn").getAttribute("aria-pressed"), "true");
  await p.click("#favorites-filter");
  assert.deepEqual(await cardTitles(p), ["Comoara din pădure"]);
  await p.goto(`${BASE}/poveste.html?id=test-comoara`);
  await p.waitForSelector(".reader-bar .fav-btn");
  assert.equal(await p.getAttribute(".reader-bar .fav-btn", "aria-pressed"), "true");
  await p.click(".reader-bar .fav-btn");
  await p.goto(`${BASE}/povesti/?favorite=1`);
  await p.waitForSelector(".empty-state");
  assert.deepEqual(p.errors, []);
});

test("final: fără listă de recomandări, iar „Alte povești” duce în bibliotecă", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(`${BASE}/poveste.html?id=test-comoara`);
  await p.waitForSelector(".sheet.is-current");
  for (let i = 1; i < SHEETS; i++) {
    await p.click("#next-btn");
    await settle(p, i === SHEETS - 1 ? "Sfârșit" : `Pagina ${i}`);
  }
  await p.waitForTimeout(500);
  assert.equal(await p.locator(".is-current a[href*='poveste.html']").count(), 0, "nicio legătură spre alte povești");
  await p.click(".is-current .pill-alt");
  await p.waitForSelector(".story-card");
  assert.equal(new URL(p.url()).pathname, "/povesti/");
  assert.deepEqual(p.errors, []);
});

test("biblioteca arată „Continuă · pagina N” pentru povestea începută", async () => {
  const p = await page({ reducedMotion: "reduce", viewport: { width: 1280, height: 900 } });
  await p.goto(`${BASE}/poveste.html?id=test-ursul`);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  await p.click("#next-btn");
  await settle(p, "Pagina 2");
  await p.goto(`${BASE}/povesti/`);
  const card = p.locator(".story-card", { hasText: "Ursulețul somnoros" });
  await card.locator(".story-resume").waitFor();
  assert.equal(await card.locator(".story-resume").textContent(), "Continuă · pagina 2");
});

async function goToEnd(p, id) {
  await p.goto(`${BASE}/poveste.html?id=${id}`);
  await p.waitForSelector(".sheet.is-current");
  for (let i = 1; i < SHEETS; i++) {
    await p.click("#next-btn");
    await settle(p, i === SHEETS - 1 ? "Sfârșit" : `Pagina ${i}`);
  }
}

test("Lio salută pe copertă și își ia rămas-bun la final", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".lio-bubble");
  assert.ok((await p.textContent(".lio-bubble")).length > 10);
  await goToEnd(p, STORY.id);
  assert.ok((await p.textContent(".is-current .end-outro")).length > 10);
});

test("întrebările lui Lio: greșit → mai încearcă, corect → bravo, apoi următoarea și „Gata!”", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await goToEnd(p, STORY.id);
  const story = JSON.parse(readFileSync(join(site, "stories", STORY.id, "story.json"), "utf-8"));
  if (!story.questions?.length) return; // povestea nu are întrebări
  await p.click(".is-current .pill-quiz");
  await p.waitForSelector(".quiz:not([hidden]) .quiz-option");
  for (let n = 0; n < story.questions.length; n++) {
    const question = story.questions[n];
    assert.equal(await p.textContent(".quiz-question"), question.text);
    // iconițele 3D au loc: nu acoperă textul variantei
    assert.deepEqual(await p.$$eval(".quiz-emoji .ico", (icons) => icons.filter((i) => {
      const r = i.getBoundingClientRect();
      const text = i.closest(".quiz-option").querySelector(".quiz-option-text").getBoundingClientRect();
      return r.width < 30 || r.bottom > text.top + 6;
    }).length), 0);
    assert.match(await p.textContent(".quiz-progress"), new RegExp(`${n + 1} din ${story.questions.length}`));
    const wrong = question.answer === 0 ? 1 : 0;
    await p.click(`.quiz-option >> nth=${wrong}`);
    assert.match(await p.getAttribute(`.quiz-option >> nth=${wrong}`, "class"), /is-wrong/);
    assert.ok(await p.isHidden(".quiz-actions .pill:not(.pill-alt)"), "nu trece mai departe la un răspuns greșit");
    await p.click(`.quiz-option >> nth=${question.answer}`);
    assert.match(await p.getAttribute(`.quiz-option >> nth=${question.answer}`, "class"), /is-right/);
    assert.match(await p.getAttribute(".quiz-lio", "src"), /lio-rade/);
    await p.click(".quiz-actions .pill:not(.pill-alt)");
  }
  assert.ok(await p.isHidden(".quiz"), "„Gata!” închide întrebările");
  assert.deepEqual(p.errors, []);
});

test("mod de culcare: la final, Lio e somnoros", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.addInitScript(() => localStorage.setItem("iamlio-culcare", "1"));
  await goToEnd(p, STORY.id);
  assert.match(await p.getAttribute(".is-current .end-lio", "src"), /lio-somnoros/);
});

test("mod de culcare: la final, „Încă o poveste de seară” pornește altă poveste de culcare", async () => {
  const p = await page({ reducedMotion: "reduce" });
  await p.addInitScript(() => localStorage.setItem("iamlio-culcare", "1"));
  await goToEnd(p, STORY.id);
  const night = p.locator(".is-current .pill-night");
  await night.waitFor({ state: "visible" });
  const href = await night.getAttribute("href");
  assert.match(href, /poveste\.html\?id=[a-z0-9-]+&citeste=1$/);
  assert.ok(!href.includes(`id=${STORY.id}&`), "nu e aceeași poveste");
  const library = JSON.parse(readFileSync(join(site, "stories/index.json"), "utf-8"));
  const next = library.stories.find((s) => href.includes(`id=${s.id}&`));
  assert.ok(next && next.categories.includes("de-culcare"), "tot o poveste de culcare");

  const day = await page({ reducedMotion: "reduce" }); // fără modul de culcare, butonul nu apare
  await goToEnd(day, STORY.id);
  await day.waitForTimeout(500);
  assert.ok(await day.locator(".is-current .pill-night").isHidden());
});

test("„Ți-a plăcut povestea?”: trei fețe la final, un singur răspuns, apoi „Mulțumim!”", async () => {
  const p = await page({ reducedMotion: "reduce" });
  const sent = [];
  p.on("request", (r) => { if (r.url().includes("api/parere.php")) sent.push(r.url()); });
  await goToEnd(p, STORY.id);
  const buttons = p.locator(".is-current .feedback-btn");
  assert.equal(await buttons.count(), 3);
  assert.equal(await buttons.nth(0).getAttribute("aria-label"), "Foarte mult");
  await buttons.nth(0).click();
  await p.waitForSelector(".is-current .feedback-thanks");
  await p.waitForTimeout(300);
  assert.equal(sent.length, 1);
  assert.match(sent[0], new RegExp(`id=${STORY.id}&nota=3$`));
  assert.deepEqual(p.errors, []);
});

test("căutare: apare de la 12 povești, fără diacritice, păstrată în adresă", async () => {
  const p = await page();
  await p.route("**/stories/index.json*", async (route) => {
    const body = await (await route.fetch()).json();
    const base = body.stories[0];
    for (let i = 1; body.stories.length < 12; i++) {
      body.stories.push({ ...base, id: `proba-${i}`, title: `Poveste de probă ${i}`, summary: "Un text oarecare.", tags: [] });
    }
    await route.fulfill({ json: body });
  });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card .fav-btn");
  assert.ok(await p.isVisible("#search"));
  await p.fill("#search", "ursuletul");
  await p.waitForFunction(() => document.querySelectorAll(".story-card").length === 1);
  assert.match(await p.textContent(".story-card h3"), /Ursulețul somnoros/);
  assert.match(p.url(), /cauta=ursuletul/);
  await p.fill("#search", "zzz nimic");
  await p.waitForSelector(".empty-state");
  assert.match(await p.textContent(".empty-state"), /Nu am găsit nicio poveste/);
  await p.click(".empty-state .pill");
  await p.waitForFunction(() => document.querySelectorAll(".story-card").length === 12);
  assert.equal(await p.inputValue("#search"), "");

  const few = await page(); // sub 12 povești căutarea nu apare
  await few.goto(`${BASE}/povesti/`);
  await few.waitForSelector(".story-card .fav-btn");
  assert.ok(await few.isHidden("#search-box"));
});

test("povești personalizate: link secret, în afara bibliotecii, previzualizare până la aprobare", async () => {
  const p = await page({ viewport: { width: 1280, height: 900 } });
  await p.goto(`${BASE}/povesti/`);
  await p.waitForSelector(".story-card");
  assert.ok(!(await cardTitles(p)).includes("Ana și steluța"), "nu apare în bibliotecă");
  // neaprobată: nu există în partea publică, iar serverul nu dă fișierele fără parolă
  assert.equal((await fetch(`${BASE}/stories/test-ana-k7p2qx/story.json`).then(drain)).status, 404);
  assert.equal((await fetch(`${BASE}/api/previzualizare.php?id=test-ana-k7p2qx&f=story.json`).then(drain)).status, 401);
  assert.equal((await fetch(`${BASE}/api/previzualizare.php?id=test-ana-k7p2qx&f=../../citiri.php`).then(drain)).status, 401);
  await p.goto(`${BASE}/poveste.html?id=test-ana-k7p2qx`);
  await p.waitForSelector(".reader-error");
  await p.goto(`${BASE}/poveste.html?previzualizare=test-ana-k7p2qx`);
  await p.getByRole("link", { name: "Deschide panoul" }).waitFor();
  assert.ok(!(await p.textContent("body")).includes("Ana și steluța"), "fără panou nu se vede nimic din poveste");
  await p.goto(`${BASE}/admin/`);
  await p.fill("[name=parola]", ADMIN);
  await p.fill("[name=cod]", freshCode(site));
  await p.keyboard.press("Enter");
  await p.waitForSelector('#continut[data-pagina="azi"]');
  await p.goto(`${BASE}/poveste.html?previzualizare=test-ana-k7p2qx`);
  await p.waitForSelector(".preview-banner");
  assert.match(await p.textContent(".preview-banner"), /Ana/);
  assert.equal(await p.getAttribute('meta[name="robots"]', "content"), "noindex, nofollow");
  await p.waitForSelector(".sheet.is-current img");
  const cover = await p.getAttribute(".sheet.is-current img", "src");
  assert.match(cover, /^api\/previzualizare\.php\?id=test-ana-k7p2qx&f=images\//);
  assert.ok(await p.$eval(".sheet.is-current img", (img) => img.complete && img.naturalWidth > 0), "imaginea vine prin server");
  // după autentificare, căile în afara poveștii tot nu se pot citi
  const cookies = (await p.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const outside = await fetch(`${BASE}/api/previzualizare.php?id=test-ana-k7p2qx&f=../../cheie.txt`, { headers: { cookie: cookies } }).then(drain);
  assert.equal(outside.status, 404);
  await p.goto(`${BASE}/poveste.html?id=test-ana-aprobata-q9w3zz`);
  await p.waitForSelector(".sheet.is-current");
  assert.equal(await p.locator(".preview-banner").count(), 0, "după aprobare nu mai e previzualizare");
  assert.equal(await p.getAttribute('meta[name="robots"]', "content"), "noindex, nofollow");
});

test("cititor: telefonul descarcă imaginile mici și doar paginile apropiate", async () => {
  const p = await page({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
  const images = new Set();
  p.on("request", (r) => { const m = /\/images\/([\w-]+\.webp)/.exec(r.url()); if (m) images.add(m[1]); });
  await p.goto(`${BASE}/poveste.html?id=${STORY.id}`);
  await p.waitForSelector(".sheet.is-current");
  await p.waitForTimeout(800);
  assert.deepEqual([...images].sort(), ["coperta-mic.webp", "pagina-01-mic.webp", "pagina-02-mic.webp"]);
  await p.click("#next-btn");
  await p.waitForFunction(() => document.querySelectorAll(".sheet")[1].classList.contains("is-current"));
  await p.waitForTimeout(400);
  assert.ok(images.has("pagina-03-mic.webp") && !images.has("pagina-05-mic.webp"), [...images].join(", "));
  assert.ok(await p.$eval(".sheet.is-current .sheet-art img", (img) => img.complete && img.naturalWidth === 768));
});

// ---------- Cititorul: ce a găsit controlul calității (să nu se mai întoarcă) ----------

const READER_SCREENS = [["iPhone cu barele browserului", 390, 664], ["iPhone", 390, 844], ["telefon mic", 320, 568],
  ["telefon culcat", 844, 390], ["telefon mic culcat", 667, 375], ["tabletă", 820, 1180], ["tabletă culcată", 1180, 820], ["calculator", 1440, 900]];
const LONGEST = [...index.stories].sort((a, b) => b.title.length - a.title.length)[0]; // cel mai lung titlu

// Elementele (vizibile) care ies din `box` sau din ecran.
const outside = (p, selector, box) => p.evaluate(([items, frame]) => {
  const f = frame ? document.querySelector(frame).getBoundingClientRect() : { top: 0, left: 0, right: innerWidth, bottom: innerHeight };
  return [...document.querySelectorAll(items)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed").filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width && (r.top < f.top - 1 || r.bottom > f.bottom + 1 || r.left < f.left - 1 || r.right > f.right + 1);
  }).map((e) => e.className || e.tagName);
}, [selector, box]);

for (const [name, width, height] of READER_SCREENS) {
  test(`cititor, ${name}: imaginea întreagă (3:2), reluarea, finalul și întrebările încap fără derulare`, async () => {
    const p = await page({ viewport: { width, height } });
    await p.addInitScript((id) => {
      localStorage.setItem("iamlio-culcare", "1"); // seara, finalul are un buton în plus
      if (!sessionStorage.getItem("pus")) localStorage.setItem(`iamlio-pagina-${id}`, "2");
      sessionStorage.setItem("pus", "1");
    }, LONGEST.id);
    await p.goto(`${BASE}/poveste.html?id=${LONGEST.id}`);
    await p.waitForSelector(".resume:not([hidden])");
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    assert.deepEqual(await outside(p, ".is-current .cover-text *", ".is-current .cover-text"), [], "întrebarea de reluare");
    const ratio = () => p.$eval(".is-current .sheet-art", (e) => e.clientWidth / e.clientHeight);
    assert.ok(Math.abs(await ratio() - 1.5) < 0.17, `coperta: ${await ratio()}`);
    await p.click(".resume-restart");
    assert.deepEqual(await outside(p, ".is-current .cover-text *", ".is-current .cover-text"), [], "coperta");

    for (let i = 1; i <= LONGEST.pages; i++) {
      await p.keyboard.press("ArrowRight");
      await settle(p, `Pagina ${i}`);
      assert.ok(await ratio() >= 1.33 && await ratio() <= 1.51, `pagina ${i}: ${await ratio()}`);
      const touching = await p.evaluate(() => {
        const text = document.querySelector(".is-current .page-text").getBoundingClientRect();
        return text.bottom - document.querySelector(".is-current .page-num").getBoundingClientRect().top;
      });
      assert.ok(touching <= 1, `pagina ${i}: textul atinge numărul paginii`);
    }
    await p.keyboard.press("ArrowRight");
    await settle(p, "Sfârșit");
    await p.locator(".is-current .pill-night").waitFor({ state: "visible" });
    await p.waitForTimeout(200);
    assert.deepEqual(await outside(p, ".is-current .sheet-end > *, .is-current .sheet-end button, .is-current .sheet-end a", ".is-current .sheet-end"), [], "finalul");
    const small = await p.$$eval(".is-current .sheet-end button, .is-current .sheet-end a", (nodes) => nodes
      .map((e) => Math.min(e.offsetWidth, e.offsetHeight)).filter((s) => s && s < 44));
    assert.deepEqual(small, [], "butoane prea mici la final");

    await p.click(".is-current .pill-quiz");
    const story = JSON.parse(readFileSync(join(site, "stories", LONGEST.id, "story.json"), "utf-8"));
    await p.click(`.quiz-option >> nth=${story.questions[0].answer}`);
    await p.waitForTimeout(300);
    assert.deepEqual(await outside(p, ".quiz-close, .quiz-progress, .quiz-actions .pill"), [], "antetul și butoanele întrebărilor");
    assert.deepEqual(p.errors, []);
  });

  test(`cititor, ${name}: „← Ieși” se vede, titlul nu e tăiat, setările încap`, async () => {
    const p = await page({ viewport: { width, height } });
    // biblioteca de test nu are povestea aceasta, deci contorul ei e simulat
    await p.route("**/api/citiri.php*", (route) => route.fulfill({ json: { citiri: { [LONGEST.id]: 1234 }, numarat: true } }));
    await p.goto(`${BASE}/poveste.html?id=${LONGEST.id}`);
    await p.waitForSelector(".reader-bar .fav-btn");
    await p.waitForFunction(() => !document.getElementById("story-reads").hidden);
    await p.evaluate(() => document.fonts.ready);
    assert.match(await p.textContent(".reader-bar .exit-btn"), /Ieși/);
    assert.deepEqual(await outside(p, ".reader-bar > *"), []);
    assert.ok(await p.$eval("#story-title", (e) => e.scrollHeight - e.clientHeight < parseFloat(getComputedStyle(e).lineHeight) / 2), "titlul se vede întreg");
    const counters = (await p.locator("#story-reads").isVisible() ? 1 : 0) + (await p.locator(".cover-reads").isVisible() ? 1 : 0);
    assert.equal(counters, 1, "contorul apare o singură dată");
    await p.click("#settings-btn");
    await p.waitForTimeout(100);
    assert.deepEqual(await outside(p, ".settings-panel button, .settings-panel input"), [], "setările");
    await p.click("#settings-close");
    await p.click(".reader-bar .exit-btn");
    await p.waitForSelector(".story-card");
    assert.equal(new URL(p.url()).pathname, "/povesti/");
  });
}

test("cititor: apăsările rapide se adună, foile se grăbesc", async () => {
  const p = await page({ reducedMotion: "no-preference" });
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  const press = (...ids) => p.evaluate((list) => list.forEach((id) => document.getElementById(id).click()), ids);
  await press("next-btn", "next-btn", "next-btn", "next-btn");
  await settle(p, "Pagina 4");
  await p.waitForTimeout(400);
  assert.equal(await current(p), "Pagina 4", "nici mai mult, nici mai puțin");
  await press("next-btn", "prev-btn", "prev-btn"); // se răzgândește în timpul întoarcerii
  await settle(p, "Pagina 3");
  await press(...Array(30).fill("next-btn")); // peste capăt: se oprește la final
  await settle(p, "Sfârșit");
  await press("prev-btn");
  await p.evaluate(() => [...document.querySelectorAll(".end-actions .pill")].find((b) => /Citește din nou/.test(b.textContent)).click());
  await settle(p, "Copertă");
  await p.waitForTimeout(1300);
  assert.equal(await current(p), "Copertă");
  assert.deepEqual(p.errors, []);
});

test("cititor: atingerea imaginii nu dă pagina; doar marginile (stânga înapoi, dreapta înainte)", async () => {
  const p = await page();
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  await p.click("#next-btn");
  await settle(p, "Pagina 1");
  const box = await p.locator("#book").boundingBox();
  const tap = (x) => p.mouse.click(box.x + box.width * x, box.y + box.height * 0.3);
  for (const x of [0.25, 0.4, 0.5, 0.7]) {
    await tap(x);
    await p.waitForTimeout(150);
    assert.equal(await current(p), "Pagina 1", `atingere la ${x * 100}%`);
  }
  await tap(0.95);
  await settle(p, "Pagina 2");
  await tap(0.05);
  await settle(p, "Pagina 1");
});

test("cititor: foaia care se întoarce nu acoperă butoanele", async () => {
  for (const [width, height] of [[1440, 900], [390, 664], [844, 390], [667, 375]]) {
    const p = await page({ viewport: { width, height }, reducedMotion: "no-preference" });
    await p.goto(STORY_URL);
    await p.waitForSelector(".sheet.is-current");
    // foaia lasă atingerile să treacă; aici le prinde, ca să se vadă dacă e desenată peste butoane
    await p.addStyleTag({ content: ".curl-back { pointer-events: auto !important; }" });
    await p.click("#next-btn");
    for (let i = 0; i < 8; i++) {
      const covered = await p.evaluate(() => ["#prev-btn", "#next-btn", "#play-btn", ".exit-btn", "#settings-btn"].filter((s) => {
        const r = document.querySelector(s).getBoundingClientRect();
        return !document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(s);
      }));
      assert.deepEqual(covered, []);
      await p.waitForTimeout(100);
    }
  }
});

// ---------- Foaia moale: se îndoaie, ajunge sub deget, nu lasă urme și nu sare la așezare ----------

// Deschide povestea cu ceasul oprit: fiecare cadru al întoarcerii se poate privi pe îndelete.
async function stillBook(options = {}, pages = 0) {
  const p = await page({ viewport: { width: 390, height: 664 }, reducedMotion: "no-preference", ...options });
  await p.clock.install();
  await p.goto(STORY_URL);
  await p.waitForSelector(".sheet.is-current");
  await p.evaluate(() => document.fonts.ready);
  await p.clock.pauseAt(Date.now() + 3600e3);
  for (let i = 0; i < pages; i++) {
    await p.evaluate(() => document.getElementById("next-btn").click());
    await p.clock.runFor(2000);
  }
  await p.waitForFunction(() => [...document.querySelectorAll(".is-current img, .is-next img")].every((img) => img.complete));
  return p;
}

// Conturul de acum al foii: unde e muchia îndoiturii sus și jos, cât din dos se vede, câte puncte are marginea curbată.
const sheetShape = (p) => p.evaluate(() => {
  const points = (node) => [...getComputedStyle(node).clipPath.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const sheet = document.querySelector(".sheet.is-turning");
  const book = document.getElementById("book").getBoundingClientRect();
  const front = points(sheet), back = points(document.querySelector(".curl-back"));
  const edge = (from, to) => Math.max(-1, ...front.filter(([, y]) => y >= from * book.height && y <= to * book.height).map(([x]) => x));
  const area = (poly) => Math.abs(poly.reduce((sum, [x, y], i) => { const [a, b] = poly[(i + 1) % poly.length]; return sum + x * b - a * y; }, 0) / 2);
  return { top: edge(-0.1, 0.12), bottom: edge(0.88, 1.1), points: front.length, width: sheet.getBoundingClientRect().width / book.width,
    back: area(back) / (book.width * book.height), scaled: getComputedStyle(sheet.querySelector(".face")).transform };
});
const leftovers = (p) => p.evaluate(() => ({
  pieces: document.querySelectorAll("[class^=curl]").length,
  moving: document.querySelectorAll(".is-turning, .is-frozen").length,
  styles: [...document.querySelectorAll(".sheet")].filter((s) => s.style.clipPath || s.style.opacity || s.style.transform).length,
}));
const NOTHING = { pieces: 0, moving: 0, styles: 0 };

for (const [name, width, height] of [["telefon", 390, 664], ["tabletă culcată", 1180, 820]]) {
  test(`foaia, ${name}: se îndoaie (nu se turtește), își arată dosul și merge în ambele sensuri, fără urme`, async () => {
    const p = await stillBook({ viewport: { width, height } }, 1);
    for (const [button, label] of [["next-btn", "Pagina 2"], ["prev-btn", "Pagina 1"]]) {
      await p.evaluate((id) => document.getElementById(id).click(), button);
      const shapes = [];
      for (let t = 0; t < 900; t += 60) {
        await p.clock.runFor(60);
        shapes.push(await sheetShape(p));
      }
      for (const s of shapes) {
        assert.equal(s.scaled, "none", "imaginea și textul nu se turtesc");
        assert.ok(Math.abs(s.width - 1) < 0.01, `lățimea foii: ${s.width}`);
      }
      if (button === "prev-btn") shapes.reverse(); // înapoi = același drum, invers
      const folded = shapes.filter((s) => s.back > 0.1);
      assert.ok(folded.length >= 4, "dosul foii se vede câteva cadre");
      assert.ok(shapes.some((s) => s.bottom < s.top - 15), "colțul de jos se ridică primul (îndoitura e înclinată)");
      assert.ok(shapes.some((s) => s.points > 40), "marginea e curbată, nu dreaptă");
      for (let i = 1; i < shapes.length; i++) assert.ok(shapes[i].top <= shapes[i - 1].top + 1, "îndoitura merge într-un singur sens");
      assert.ok(shapes[0].top > shapes.at(-1).top + width * 0.4, "îndoitura traversează pagina");
      await p.clock.runFor(1000);
      assert.equal(await current(p), label);
      assert.deepEqual(await leftovers(p), NOTHING);
    }
    assert.deepEqual(p.errors, []);
  });
}

test("foaia: nimic nu sare când pagina s-a așezat, iar pagina care pleacă rămâne cum era", async () => {
  const p = await stillBook();
  const blank = await p.context().newPage();
  const different = (a, b) => blank.evaluate(async (shots) => { // partea de pixeli vizibil diferiți
    const [x, y] = await Promise.all(shots.map(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
      const context = canvas.getContext("2d");
      context.drawImage(img, 0, 0);
      return context.getImageData(0, 0, img.width, img.height).data;
    }));
    let count = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.max(...[0, 1, 2].map((c) => Math.abs(x[i + c] - y[i + c]))) > 24) count++;
    return count / (x.length / 4);
  }, [a, b].map((shot) => shot.toString("base64")));
  const clip = await p.evaluate(() => { const r = document.getElementById("book").getBoundingClientRect(); return { x: 0, y: r.top - 14, width: innerWidth, height: r.height + 20 }; });
  const camera = (selector) => p.$eval(`${selector} .sheet-art img`, (img) => {
    const { m11, m41, m42 } = new DOMMatrix(getComputedStyle(img).transform);
    return { state: getComputedStyle(img).animationPlayState, place: [m11 * 1000, m41, m42] };
  });

  for (const button of [...Array(5).fill("next-btn"), "prev-btn", "prev-btn"]) {
    await p.waitForTimeout(300); // camera se mișcă puțin
    await p.evaluate((id) => document.getElementById(id).click(), button);
    const leaving = button === "next-btn" ? ".is-turning" : ".is-current";
    const before = await camera(leaving);
    // până la ultimul cadru dinaintea așezării
    for (let t = 0; t < 960; t += 80) await p.clock.runFor(80);
    const after = await camera(leaving);
    assert.equal(after.state, "paused", "camera paginii care pleacă se oprește");
    after.place.forEach((v, i) => assert.ok(Math.abs(v - before.place[i]) < 0.2, "camera paginii care pleacă stă unde a ajuns"));
    for (let t = 0; t < 160; t += 8) {
      if (!await p.evaluate(() => document.querySelector(".is-turning"))) break;
      const last = await p.screenshot({ clip });
      await p.clock.runFor(8);
      if (await p.evaluate(() => document.querySelector(".is-turning"))) continue;
      await p.evaluate(() => document.getElementById("book").getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = 0; }));
      const settled = await p.screenshot({ clip });
      const share = await different(last, settled);
      if (share >= 0.002) { // în GitHub Actions se văd la „capturi-ecran”
        mkdirSync(join(ROOT, "build/capturi"), { recursive: true });
        writeFileSync(join(ROOT, `build/capturi/foaia-${ENGINE}-inainte.png`), last);
        writeFileSync(join(ROOT, `build/capturi/foaia-${ENGINE}-asezata.png`), settled);
      }
      assert.ok(share < 0.002, `${button}, ${await current(p)}: ${(share * 100).toFixed(2)}% din pagină a sărit`);
      await p.evaluate(() => document.getElementById("book").getAnimations({ subtree: true }).forEach((a) => a.play()));
      p.compared = (p.compared || 0) + 1;
    }
    await p.clock.runFor(300);
    assert.deepEqual(await leftovers(p), NOTHING);
  }
  assert.equal(p.compared, 7, "fiecare așezare a fost comparată");
});

test("foaia trasă cu degetul: îndoitura stă sub deget; lăsată devreme revine, lăsată târziu se întoarce", async () => {
  const p = await stillBook({}, 1);
  const box = await p.locator("#book").boundingBox();
  const y = box.y + box.height * 0.6;
  const at = (x) => box.x + box.width * x;
  const crest = () => p.evaluate((row) => { // muchia din dreapta a dosului, la înălțimea degetului
    const back = document.querySelector(".curl-back");
    const frame = back.getBoundingClientRect();
    const poly = [...getComputedStyle(back).clipPath.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [frame.left + Number(m[1]), frame.top + Number(m[2])]);
    return Math.max(...poly.flatMap(([x, v], i) => { const [a, b] = poly[(i + 1) % poly.length]; return (v - row) * (b - row) <= 0 && v !== b ? [x + (a - x) * (row - v) / (b - v)] : []; }));
  }, y);
  const drag = async (...stops) => {
    await p.mouse.move(at(stops[0]), y);
    await p.mouse.down();
    for (const x of stops.slice(1)) await p.mouse.move(at(x), y, { steps: 5 });
  };
  for (const [stops, before] of [[[0.9, 0.5, 0.3], "Pagina 1"], [[0.3, 0.6, 0.75], "Pagina 2"]]) { // înainte, apoi înapoi
    await drag(...stops);
    assert.ok(Math.abs(await crest() - at(stops.at(-1))) < 12, `îndoitura la ${await crest()}, degetul la ${at(stops.at(-1))}`);
    await p.clock.runFor(500); // cât ține degetul, foaia așteaptă
    assert.equal(await p.locator(".is-turning").count(), 1);
    await p.mouse.up();
    await p.clock.runFor(1200);
    assert.notEqual(await current(p), before);
    assert.deepEqual(await leftovers(p), NOTHING);
  }
  await drag(0.9, 0.6, 0.85); // s-a răzgândit
  await p.clock.runFor(500);
  await p.mouse.up();
  await p.clock.runFor(1200);
  assert.equal(await current(p), "Pagina 1");
  assert.deepEqual(await leftovers(p), NOTHING);
  assert.deepEqual(p.errors, []);
});

test("foaia: umbra începe chiar de la marginea ei, fără linie albă", async () => {
  for (const [width, height] of [[1180, 820], [1440, 900], [844, 390], [390, 664]]) {
    const p = await stillBook({ viewport: { width, height } }, 1);
    const blank = await p.context().newPage();
    for (const button of ["next-btn", "prev-btn"]) {
      await p.evaluate((id) => document.getElementById(id).click(), button);
      if (button === "prev-btn") await p.clock.runFor(500); // înapoi, colțul se așază la urmă
      let looked = 0;
      for (let t = 0; t < (button === "next-btn" ? 320 : 480); t += 40) {
        await p.clock.runFor(40);
        const spots = await p.evaluate(() => { // chiar lângă marginea foii (față sau dos), pe pagina de dedesubt
          const book = document.getElementById("book").getBoundingClientRect();
          const parts = [document.querySelector(".is-turning"), document.querySelector(".curl-back")].map((node) => {
            const box = node.getBoundingClientRect();
            return [...node.style.clipPath.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [box.left + Number(m[1]), box.top + Number(m[2])]);
          });
          return [0.8, 0.88, 0.94].map((share) => {
            const y = Math.round(book.top + book.height * share);
            const edge = Math.max(...parts.flatMap((poly) => poly.flatMap(([x, v], i) => {
              const [a, b] = poly[(i + 1) % poly.length];
              return (v - y) * (b - y) <= 0 && v !== b ? [x + (a - x) * (y - v) / (b - v)] : [];
            })));
            return [Math.ceil(edge) + 2, y];
          }).filter(([x]) => x > book.left + book.width * 0.6 && x < book.right - 12);
        });
        if (!spots.length) continue;
        const shot = (await p.screenshot()).toString("base64");
        const light = await blank.evaluate(async ([data, places]) => {
          const img = new Image();
          img.src = `data:image/png;base64,${data}`;
          await img.decode();
          const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
          const context = canvas.getContext("2d");
          context.drawImage(img, 0, 0);
          return places.map(([x, y]) => Math.max(...context.getImageData(x, y, 1, 1).data.slice(0, 3)));
        }, [shot, spots]);
        looked += light.length;
        assert.ok(Math.max(...light) < 236, `${width}×${height}, ${button}, ${t + 40} ms: hârtie neumbrită lângă foaie (${light})`);
      }
      assert.ok(looked > 2, "s-a privit marginea foii");
      await p.clock.runFor(1500);
    }
  }
});

test("foaia ținută cu degetul când se rotește ecranul: revine la pagina ei; barele browserului n-o ating", async () => {
  const p = await stillBook({}, 1);
  const box = await p.locator("#book").boundingBox();
  await p.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.6);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6, { steps: 5 });
  await p.setViewportSize({ width: 390, height: 740 }); // bara Safari se strânge
  await p.clock.runFor(200);
  assert.equal(await p.locator(".is-turning").count(), 1, "foaia rămâne sub deget");
  await p.setViewportSize({ width: 740, height: 390 });
  await p.waitForFunction(() => !document.querySelector(".is-turning"));
  await p.clock.runFor(300);
  assert.equal(await current(p), "Pagina 1");
  assert.deepEqual(await leftovers(p), NOTHING);
  await p.mouse.up();
  await p.clock.runFor(300);
  assert.equal(await current(p), "Pagina 1");
  await p.evaluate(() => document.getElementById("next-btn").click()); // cartea merge mai departe
  await p.clock.runFor(1500);
  assert.equal(await current(p), "Pagina 2");
  assert.deepEqual(p.errors, []);
});

test("tragerea cu degetul de pe text dă pagina, iar textul lung se derulează în continuare", async () => {
  for (const [width, height] of [[320, 568], [390, 664], [844, 390], [667, 375]]) {
    const p = await page({ viewport: { width, height }, isMobile: ENGINE !== "firefox", reducedMotion: "no-preference" });
    await p.goto(`${BASE}/poveste.html?id=test-lunga`);
    await p.waitForSelector(".sheet.is-current");
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => document.getElementById("next-btn").click());
    await settle(p, "Pagina 1");
    const actions = await p.$$eval(".sheet-text, .sheet-end", (nodes) => nodes.map((n) => getComputedStyle(n).touchAction));
    assert.ok(actions.every((action) => action === "pan-y"), actions.join());
    if (ENGINE !== "chromium") continue; // atingeri adevărate se pot trimite doar prin protocolul Chromium
    const cdp = await p.context().newCDPSession(p);
    const touch = async (from, to) => {
      const point = (t) => [{ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
      for (let i = 1; i <= 12; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(i / 12) });
        await p.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const text = await p.locator(".is-current .sheet-text").boundingBox();
    const row = text.y + text.height * 0.5;
    const right = [text.x + text.width * 0.85, row], left = [text.x + text.width * 0.85 - width * 0.4, row + 6];
    await touch(right, left);
    await settle(p, "Pagina 2");
    await touch([text.x + text.width * 0.2, row], [text.x + text.width * 0.2 + width * 0.35, row + 6]);
    await settle(p, "Pagina 1");
    // textul mai lung decât pagina se derulează, iar pagina nu se dă
    await p.evaluate(() => { document.querySelector(".is-current .sheet-text").style.fontSize = "30px"; });
    await touch([text.x + text.width / 2, text.y + text.height * 0.85], [text.x + text.width / 2 + 5, text.y + text.height * 0.15]);
    await p.waitForFunction(() => document.querySelector(".is-current .sheet-text").scrollTop > 30);
    assert.equal(await current(p), "Pagina 1");
    const overlap = await p.evaluate(() => document.querySelector(".is-current .sheet-text").getBoundingClientRect().bottom
      - document.querySelector(".is-current .page-num").getBoundingClientRect().top);
    assert.ok(overlap <= 1, "numărul paginii nu stă peste textul derulat");
    assert.deepEqual(p.errors, []);
  }
});

test("foaia: cu „Reducere mișcare” paginile doar se topesc una în alta", async () => {
  const p = await stillBook({ reducedMotion: "reduce" });
  await p.evaluate(() => document.getElementById("next-btn").click());
  await p.clock.runFor(80);
  const mid = await p.evaluate(() => ({ pieces: document.querySelectorAll("[class^=curl]").length,
    clip: getComputedStyle(document.querySelector(".is-turning")).clipPath, opacity: Number(getComputedStyle(document.querySelector(".is-turning")).opacity) }));
  assert.equal(mid.pieces, 0);
  assert.equal(mid.clip, "none");
  assert.ok(mid.opacity > 0 && mid.opacity < 1, String(mid.opacity));
  await p.clock.runFor(200);
  assert.equal(await current(p), "Pagina 1");
  assert.deepEqual(await leftovers(p), NOTHING);
});

test("cititor, telefon culcat: paginile cu text lung micșorează imaginea întreagă, nu o taie", async () => {
  const p = await page({ viewport: { width: 844, height: 390 } });
  let shrunk = 0;
  for (const id of ["test-lunga", ...index.stories.map((s) => s.id)]) {
    await p.goto(`${BASE}/poveste.html?id=${id}`);
    await p.waitForSelector(".sheet.is-current");
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    const arts = await p.$$eval(".sheet", (sheets) => sheets.filter((s) => s.querySelector(".sheet-art")).map((s) => {
      const art = s.querySelector(".sheet-art");
      return { shrunk: !!s.style.getPropertyValue("--art"), ratio: art.clientWidth / art.clientHeight };
    }));
    for (const art of arts) assert.ok(Math.abs(art.ratio - 1.5) < 0.02, `${id}: ${art.ratio}`);
    shrunk += arts.filter((art) => art.shrunk).length;
  }
  assert.ok(shrunk > 0, "există pagini cu text lung");
});

test("setările cu indicația de pe iPhone încap fără derulare", async () => {
  for (const [width, height] of [[320, 568], [390, 664], [844, 390], [820, 1180]]) {
    const p = await page({ viewport: { width, height } });
    await p.addInitScript(() => {
      for (const key of ["fullscreenEnabled", "webkitFullscreenEnabled"]) Object.defineProperty(Document.prototype, key, { get: () => false, configurable: true });
    });
    await p.goto(STORY_URL);
    await p.waitForSelector(".sheet.is-current");
    await p.evaluate(() => document.fonts.ready);
    await p.click("#settings-btn");
    assert.ok(await p.isVisible("#fullscreen-hint"));
    assert.ok(await p.$eval(".settings-panel", (e) => e.scrollHeight - e.clientHeight) <= 0, `${width}×${height}`);
  }
});

test("cartea focalizată din tastatură are un contur vizibil, dar nu și când e atinsă", async () => {
  const p = await page();
  await p.goto(STORY_URL);
  await p.waitForSelector(".reader-bar .fav-btn");
  const outline = () => p.$eval("#book", (e) => ({ focused: document.activeElement === e, style: getComputedStyle(e).outlineStyle, width: parseFloat(getComputedStyle(e).outlineWidth) }));
  await p.click("#book", { position: { x: 150, y: 100 } });
  assert.equal((await outline()).style, "none");
  await p.evaluate(() => document.activeElement.blur());
  await p.focus("#settings-btn");
  await p.keyboard.press("Tab");
  const seen = await outline();
  assert.ok(seen.focused);
  assert.equal(seen.style, "solid");
  assert.ok(seen.width >= 3);
});

test("cititor: mișcarea camerei mărește imaginea cu cel mult 5%", async () => {
  const css = readFileSync(join(site, "assets/css/style.css"), "utf-8");
  const scales = [...css.matchAll(/@keyframes cam-[^\n]+/g)].flatMap((m) => [...m[0].matchAll(/scale\(([\d.]+)\)/g)].map((x) => Number(x[1])));
  assert.ok(scales.length >= 12);
  assert.ok(Math.max(...scales) <= 1.05, String(Math.max(...scales)));
});

test("cititor: fiecare replică de dialog începe pe rândul ei, iar textul rămâne cel din poveste", async () => {
  const id = index.stories.find((s) => /broscuta/.test(s.id))?.id || STORY.id;
  const story = JSON.parse(readFileSync(join(site, "stories", id, "story.json"), "utf-8"));
  const p = await page();
  await p.goto(`${BASE}/poveste.html?id=${id}`);
  await p.waitForSelector(".sheet.is-current");
  const texts = await p.$$eval(".page-text", (nodes) => nodes.map((n) => n.textContent));
  let dialogues = 0;
  texts.forEach((text, i) => {
    assert.equal(text.replace(/\s+/g, " "), story.pages[i].text.replace(/\s+/g, " "));
    for (const m of text.matchAll(/— /g)) {
      dialogues++;
      assert.ok(m.index === 0 || text[m.index - 1] === "\n", `pagina ${i + 1}: „${text.slice(m.index, m.index + 20)}”`);
    }
  });
  assert.ok(dialogues > 3);
  assert.equal(await p.$eval(".page-text", (e) => getComputedStyle(e).whiteSpaceCollapse || getComputedStyle(e).whiteSpace), "preserve-breaks");
});

test("cititor: pauza ține minte locul; setările opresc vocea și apoi continuă; altă pagină începe de la capăt",
  { skip: !VOICED && "nicio poveste nu are încă voce" }, async () => {
    const p = await page();
    await p.goto(`${BASE}/poveste.html?id=${VOICED.id}`);
    await p.waitForSelector(".sheet.is-current");
    await p.click("#next-btn");
    await settle(p, "Pagina 1");
    await p.click("#play-btn");
    const ready = () => p.waitForFunction(() => { const a = document.querySelector("audio"); return a.readyState >= 2 && !a.paused && a.currentTime > 0; });
    const time = () => p.evaluate(() => document.querySelector("audio").currentTime);
    const paused = () => p.evaluate(() => document.querySelector("audio").paused);
    await ready();
    await p.evaluate(() => { // istoricul sunetului, pentru mesajul de eroare
      const a = document.querySelector("audio");
      window.sound = [`eroare înainte: ${a.error && a.error.message}`];
      for (const type of ["loadstart", "emptied", "seeking", "seeked", "play", "playing", "pause", "waiting", "stalled", "suspend", "ended", "error"]) {
        a.addEventListener(type, () => window.sound.push(`${type} ${a.currentTime.toFixed(2)} ${a.error ? a.error.message : ""}`));
      }
    });
    await p.evaluate(() => { document.querySelector("audio").currentTime = 4; });
    await p.waitForFunction(() => document.querySelector("audio").currentTime > 4.1);
    await p.click("#play-btn");
    assert.equal(await paused(), true);
    const stopped = await time();
    await p.waitForTimeout(300);
    await p.click("#play-btn");
    await ready();
    const resumed = await time();
    assert.ok(resumed >= stopped - 0.05 && resumed < stopped + 2, `${resumed} față de ${stopped}: ${await p.evaluate(() => {
      const a = document.querySelector("audio");
      return JSON.stringify([window.sound, a.error && a.error.message, a.currentSrc, a.seekable.length && a.seekable.end(0), a.duration]);
    })}`);

    await p.click("#settings-btn");
    assert.equal(await paused(), true, "Lio tace cât timp setările sunt deschise");
    const before = await time();
    await p.click("#settings-close");
    await ready();
    assert.ok(await time() >= before - 0.05, "continuă de unde a rămas");

    await p.evaluate(() => { document.querySelector("audio").currentTime = 4; });
    await p.click("#play-btn");
    await p.click("#next-btn");
    await settle(p, "Pagina 2");
    await p.click("#prev-btn");
    await settle(p, "Pagina 1");
    await p.click("#play-btn");
    await ready();
    assert.ok(await time() < 3, "după ce a dat pagina, citirea începe de la capăt");
    assert.deepEqual(p.errors, []);
  });

test("toate paginile au același meniu (acasă, povești, jocuri, învață), cu Lio 3D, și nu se mișcă lateral", async () => {
  const p = await page({ viewport: { width: 320, height: 568 } });
  const missing = [];
  p.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/api/")) missing.push(r.url()); });
  for (const path of ["povesti/", "jocuri/", "invata/", "despre.html", "confidentialitate.html", `p/${STORY.id}.html`, "povesti-de-culcare.html"]) {
    await p.goto(`${BASE}/${path}`);
    const links = await p.$$eval("header nav a", (list) => list.map((a) => new URL(a.href).pathname));
    assert.deepEqual(links, ["/", "/povesti/", "/jocuri/", "/invata/"], path);
    for (const link of await p.locator("header nav a").all()) assert.ok(await link.isVisible(), path);
    assert.match(await p.getAttribute("header .brand img", "src"), /lume\/lio-cap\.webp/, path);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path}: derulare laterală`);
  }
  assert.deepEqual(missing, []);
  assert.deepEqual(p.errors, []);
});

test("pagina „Ne-am rătăcit!”: trei uși și adrese care merg din orice folder, neindexată", async () => {
  const html = await (await fetch(`${BASE}/404.html`)).text();
  assert.match(html, /<base href="\/">/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(!(await (await fetch(`${BASE}/sitemap.xml`)).text()).includes("404"));
  for (const size of [[390, 664], [320, 568], [844, 390]]) {
    const p = await page({ viewport: { width: size[0], height: size[1] } });
    // serverul de probă nu citește .htaccess: aceeași pagină se servește la o adresă adâncă
    await p.route("**/a/b/c", (route) => route.fulfill({ status: 404, contentType: "text/html; charset=utf-8", body: html }));
    await p.goto(`${BASE}/a/b/c`);
    assert.equal(await p.textContent("h1"), "Ne-am rătăcit!");
    assert.deepEqual(await p.$$eval(".door", (d) => d.map((x) => new URL(x.href).pathname)), ["/povesti/", "/jocuri/", "/invata/"]);
    assert.ok(await p.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth) && [...document.querySelectorAll(".door")]
      .every((d) => d.getBoundingClientRect().bottom <= innerHeight)), "Lio și ușile se văd fără derulare");
    assert.deepEqual(p.errors, []);
  }
});

test("pagina poveștii: fiecare replică începe pe rândul ei", async () => {
  const html = await (await fetch(`${BASE}/p/${STORY.id}.html`)).text();
  const text = html.match(/<section class="text">([\s\S]*?)<\/section>/)[1];
  assert.ok(/<br>\s*— /.test(text));
  assert.ok(!/[.!?…] — /.test(text), "nicio replică în mijlocul rândului");
});

test("imaginile: fiecare are amprenta conținutului în adresă, ca o imagine înlocuită să se vadă imediat", async () => {
  const digest = (path) => createHash("sha1").update(readFileSync(join(ROOT, "build/site", path))).digest("hex").slice(0, 10);
  const stale = new Set();
  const p = await page({ viewport: { width: 1000, height: 800 } });
  p.on("request", (r) => {
    const url = new URL(r.url());
    if (!/\.(webp|png|jpe?g|ico|svg)$/.test(url.pathname) || url.protocol === "data:") return;
    const path = url.pathname.slice(1);
    const v = url.searchParams.get("v");
    // iconițele au amprenta folderului; poveștile de probă sunt copii ale celei de referință
    if (!v || (path.startsWith("assets/img/iconite/") ? !/^[0-9a-f]{10}$/.test(v) : v !== digest(path.replace(/stories\/test-[a-z-]+/, `stories/${STORY.id}`)))) stale.add(path);
  });
  for (const path of ["", "povesti/", "jocuri/", "invata/", "despre.html", "404.html", "povesti-de-culcare.html", `p/${STORY.id}.html`, "jocuri/#hraneste", "jocuri/#perechi"]) {
    await p.goto("about:blank");
    await p.goto(`${BASE}/${path}`);
    await p.waitForTimeout(500);
    if (!path) for (let i = 0; i < 3; i++) await p.click("#menu-lio");
  }
  await p.goto(STORY_URL); // cititorul: coperta, paginile și Lio de la final
  await p.waitForSelector(".sheet.is-current");
  for (let i = 0; i < SHEETS - 1; i++) { await p.keyboard.press("ArrowRight"); await p.waitForTimeout(120); }
  await p.waitForTimeout(500);
  assert.deepEqual([...stale], []);
  // ce nu se cere din pagină: imaginea de distribuire, iconițele aplicației, imaginile din scripturi
  for (const file of ["index.html", "povesti-de-culcare.html", "poveste.html"]) {
    assert.ok(readFileSync(join(ROOT, "build/site", file), "utf-8").includes(`og-image.jpg?v=${digest("assets/img/og-image.jpg")}`), file);
  }
  for (const icon of JSON.parse(readFileSync(join(ROOT, "build/site/manifest.webmanifest"), "utf-8")).icons) {
    assert.equal(icon.src, `${icon.src.split("?")[0]}?v=${digest(icon.src.split("?")[0])}`);
  }
  for (const s of index.stories) for (const cover of [s.cover, s.coverSmall]) assert.equal(cover.split("?v=")[1], digest(cover.split("?")[0]), s.id);
  const card = `p/${STORY.id}.jpg`;
  assert.ok(readFileSync(join(ROOT, "build/site/p", `${STORY.id}.html`), "utf-8").includes(`${card}?v=${digest(card)}`));
  for (const name of readdirSync(join(ROOT, "build/site/assets/js"))) {
    const code = readFileSync(join(ROOT, "build/site/assets/js", name), "utf-8");
    assert.deepEqual(code.match(/"assets\/img\/[^"+]+\.(webp|png|jpg|svg)"/g)?.filter((x) => name !== "iamlio.js" && !x.includes("?v=")) || [], [], name);
    for (const line of code.split("\n")) if (/["']assets\/img\/[a-z]+\/["'] \+/.test(line)) assert.ok(line.includes("Iamlio.versioned("), `${name}: ${line.trim()}`);
  }
});

test("404: Lio stă pe iarbă, iar butoanele nu se suprapun și încap pe ecran", async () => {
  for (const [width, height] of [[320, 568], [390, 664], [820, 1180], [844, 390], [1440, 900]]) {
    const p = await page({ viewport: { width, height } });
    await p.goto(`${BASE}/404.html`);
    await p.waitForTimeout(1500);
    const r = await p.evaluate(() => {
      const box = (e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
      const grass = document.querySelector(".ratacit .iarba");
      return { lio: box(document.querySelector(".ratacit-lio")), grass: getComputedStyle(grass).display === "none" ? null : box(grass),
        links: [...document.querySelectorAll(".ratacit main a")].map(box) };
    });
    if (r.grass) assert.ok(r.grass.top < r.lio.bottom - 10 && r.grass.bottom >= r.lio.bottom, `${width}x${height}: Lio nu e pe iarbă`);
    assert.ok(r.links.length >= 4);
    r.links.forEach((a, i) => {
      assert.ok(a.bottom <= height && a.right <= width, `${width}x${height}: butonul ${i} iese din ecran`);
      r.links.slice(i + 1).forEach((b) => assert.ok(Math.min(a.right, b.right) - Math.max(a.left, b.left) < 2 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < 2, `${width}x${height}: butoane suprapuse`));
    });
  }
});

test("prima pagină: peisajul acoperă toată scena oricum s-ar mișca după deget", async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/`);
  for (const width of [320, 390, 844, 1440]) {
    await page.setViewportSize({ width, height: 664 });
    for (const side of [-0.5, 0.5]) {
      const gaps = await page.evaluate((side) => {
        const scene = document.querySelector(".scena");
        const land = scene.querySelector(".peisaj");
        land.style.transition = "none";
        scene.style.setProperty("--px", side);
        scene.style.setProperty("--py", side);
        const a = scene.getBoundingClientRect(), b = land.getBoundingClientRect();
        return [b.left - a.left, a.right - b.right, b.top - a.top, a.bottom - b.bottom];
      }, side);
      assert.ok(gaps.every((gap) => gap <= 0), `${width} px, ${side}: se vede marginea (${gaps})`);
    }
  }
  await context.close();
});

test("erorile: o imagine lipsă se raportează; ce se oprește fiindcă omul a plecat din pagină, nu", async () => {
  const p = await page();
  const reports = [];
  await p.route("**/api/erori.php", (route) => { reports.push(route.request().postDataJSON().sursa); return route.fulfill({ json: {} }); });
  const broken = (name) => p.evaluate((n) => new Promise((done) => {
    const img = new Image();
    img.onerror = () => done();
    img.src = `/${n}.png`;
    document.body.append(img);
  }), name);
  await p.goto(`${BASE}/jocuri/`);
  await broken("plecare");
  await p.goto(`${BASE}/povesti/`);
  await broken("ramane");
  await p.waitForTimeout(3000);
  assert.deepEqual(reports.map((s) => s.split("/").pop()), ["ramane.png"]);
});
