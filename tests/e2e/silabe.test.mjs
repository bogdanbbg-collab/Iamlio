// Pilotul „silabe”: tehnicile (bate, tren, punte, coș, alege, perechi), ritualul, poteca din meniu, progresul, cartonașul pentru
// părinți și pagina /metoda/silabe/.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/silabe.test.mjs
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { CRASH, crashed, crashes, test, watch } from "./cadere.mjs";
import { json, readContent } from "./continut.mjs";

const require = createRequire(import.meta.url);
const NAME = process.env.BROWSER || "chromium";
const engine = require("playwright")[NAME];
const AXE = require.resolve("axe-core/axe.min.js");
const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build/site");
const PORT = 9190 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const SCREENS = { "telefon mic": [320, 568], telefon: [390, 664], "telefon culcat": [667, 375], "tabletă": [820, 1180], calculator: [1440, 900] };
const PHONE = SCREENS.telefon;
// celelalte ecrane din jocuri.test.mjs și cele la care ieșeau opririle din cartonaș
const MENU_SCREENS = [[390, 844], [844, 340], [844, 390], [1280, 800], [568, 320], [600, 960], [700, 900], [1180, 820]];
const CONTENT = readContent(BUILT);
const GAMES = json(BUILT, "assets/jocuri/silabe.json");
const COMMON = json(BUILT, "assets/lectii/comune.json");
const WORDS = { ...CONTENT.cuvinte, ...GAMES.cuvinte };

const AT_ONCE = NAME === "chromium" ? 6 : 3; // câte pagini deodată: celelalte browsere sunt mai lente pe mașina de test
const NOISE = ['[JavaScript Error: "InvalidStateError: Navigated away from page"]', "Failed to load resource: WebKit encountered an internal error"];


let server, browser, site;

before(async () => {
  site = mkdtempSync(join(tmpdir(), "iamlio-")); // o copie: serverul scrie date
  cpSync(BUILT, site, { recursive: true });
  server = spawn("php", ["-S", `127.0.0.1:${PORT}`, "-t", site], { stdio: "ignore", env: { ...process.env, PHP_CLI_SERVER_WORKERS: "4" } });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${BASE}/`); await r.arrayBuffer(); if (r.ok) break; } catch { /* încă pornește */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await engine.launch();
});

after(async () => {
  await browser?.close();
  server?.kill();
  rmSync(site, { recursive: true, force: true });
});

// fast: de câte ori merge timpul mai repede; vocea „se termină” imediat. stars: progresul de dinainte.
async function page([width, height], { fast = 10, motion = "reduce", clips = false, ...more } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: motion, bypassCSP: true, ...more });
  const p = await context.newPage();
  p.problems = [];
  p.on("pageerror", (e) => p.problems.push(e.message));
  watch(p);
  // Mesajele excluse sunt ale browserelor de test înseși (fără fișier și linie), nu ale paginii.
  p.on("console", (m) => { if (m.type() === "error" && !NOISE.includes(m.text())) p.problems.push(m.text()); });
  await p.addInitScript(([k, real]) => {
    window.spoken = [];
    window.asked = [];
    const wait = window.setTimeout;
    // Rămân la timpul lor apăsarea lungă (950) și limita de descărcare (20000): altfel, pe un browser lent, orice atingere ar
    // părea lungă și orice fișier, pierdut.
    window.setTimeout = (f, ms, ...rest) => wait(f, ms === 950 || ms >= 20000 ? ms : (ms || 0) / k, ...rest);
    if (real) return; // sunetul adevărat
    HTMLMediaElement.prototype.play = function () {
      window.spoken.push(this.src);
      setTimeout(() => this.onended && this.onended(), 200);
      return Promise.resolve();
    };
  }, [fast, clips]);
  // Testele nu depind de ce voci s-au generat deja: aici nu există niciuna, iar cine are nevoie de clipuri și le pune singur
  // (redarea de mai sus e prefăcută și nu înaintează, deci bătăile dintr-un clip adevărat nu ar veni niciodată).
  if (!clips) await p.route(/audio\/manifeste\//, async (r) => {
    const data = await (await r.fetch()).json();
    for (const kind of Object.values(data)) if (kind?.feminin) kind.feminin = {};
    await r.fulfill({ json: data });
  });
  return p;
}

// Nimic nu iese din ecran, butoanele au cel puțin 48 px și nu se suprapun, textul încape.
const layoutProblems = (p) => p.evaluate(() => {
  const found = [];
  const boxes = [];
  if (document.documentElement.scrollHeight > innerHeight + 1 && getComputedStyle(document.body).overflow !== "hidden") found.push("ecranul se derulează");
  const area = document.querySelector("#area");
  if (area.scrollHeight > area.clientHeight + 2 && getComputedStyle(area).overflowY !== "visible") found.push("zona de joc se derulează");
  for (const e of document.querySelectorAll("#game button, #area .imagine, #area .urme, #area .sina .locomotiva, #area .loc-vagon, #area .gara, #area .litere, #area .bin, #area .caiet-mare, #area .capat, #area .versuri, #ask, .game-lio")) {
    const r = e.getBoundingClientRect();
    if (!r.width || getComputedStyle(e).visibility === "hidden") continue;
    const name = `${e.className || e.id} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push(`iese din ecran: ${name}`);
    if (e.tagName === "BUTTON" && Math.min(r.width, r.height) < 47.5) found.push(`prea mic: ${name}`);
    if (e.tagName === "BUTTON" && !e.matches(".loc") && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2)) found.push(`textul nu încape: ${name}`);
    if (e.matches(".litere")) continue; // locurile punților stau între litere
    for (const [other, o, node] of boxes) {
      if (node.contains(e) || e.contains(node)) continue;
      const both = e.matches(".loc") && node.matches(".loc");
      const x = Math.min(r.right, o.right) - Math.max(r.left, o.left), y = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
      if (x > (both ? 1.5 : 4) && y > (both ? 1.5 : 4)) found.push(`suprapuse: ${name} / ${other}`);
    }
    boxes.push([name, r, e]);
  }
  return found;
});

const roundOf = (p) => p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc") || "{}").round ?? 0);

// Răspunde la ecranul de pe pagină. how: "bine" | "gresit" (întâi răspunsul greșit) ; keyboard: doar cu tasta Enter.
async function answer(p, screen, how = "bine", keyboard = false) {
  const press = async (selector) => {
    const node = p.locator(selector).first();
    if (keyboard) { await node.focus(); await p.keyboard.press("Enter"); } else await node.click({ force: true, noWaitAfter: true });
  };
  const label = (text) => `#area button[aria-label="${text}"]`;
  const paws = (n) => (n === 1 ? "o urmă de labă" : `${n} urme de labă`);
  const calm = () => p.waitForFunction(() => window.liber && window.liber());
  await calm();
  if (screen.faza === "eu") return press("#area .go");
  if (screen.mec === "bate") {
    // Timpul merge de `fast` ori mai repede, deci și pauza care înseamnă „am terminat”: bătăile se dau deodată, ca un calculator
    // încărcat să nu rupă seria în două. Se verifică și că laba chiar primește atingerea, nu e acoperită de altceva.
    const beat = async (n) => {
      if (keyboard) { for (let i = 0; i < n; i++) await press(".laba-mare"); return; }
      await p.waitForSelector(".laba-mare:not(:disabled)");
      assert.ok(await p.evaluate((times) => {
        const paw = document.querySelector(".laba-mare"), r = paw.getBoundingClientRect();
        const free = paw.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        for (let i = 0; i < times; i++) paw.click();
        return free;
      }, n), "laba e acoperită");
    };
    return beat(how === "gresit" ? screen.corect + 1 : screen.corect);
  }
  if (screen.mec === "alege") {
    const name = (x) => (screen.variante === "urme" ? paws(x) : String(x));
    return press(label(name(how === "gresit" ? screen.gresite[0] : screen.corect)));
  }
  if (screen.mec === "cos") {
    const total = screen.corect.reduce((n, g) => n + g.cuvinte.length, 0);
    for (let i = 0; i < total; i++) {
      await calm();
      const word = await p.getAttribute("#area .piece-big", "aria-label");
      const right = screen.corect.findIndex((g) => g.cuvinte.includes(word));
      if (how === "gresit" && !i) return p.locator("#area .bin").nth(1 - right).click({ force: true });
      const bin = p.locator("#area .bin").nth(right);
      if (keyboard) { await bin.focus(); await p.keyboard.press("Enter"); } else await bin.click({ force: true });
    }
    return;
  }
  if (screen.mec === "perechi") {
    const name = (x) => (typeof x === "number" ? paws(x) : x);
    if (how === "gresit") {
      await press(label(name(screen.corect[0][0])));
      return press(label(name(screen.corect[1][1])));
    }
    for (const [a, b] of screen.corect) { await calm(); await press(label(name(a))); await press(label(name(b))); }
    return;
  }
  if (screen.mec === "punte") {
    if (how === "gresit") {
      const wrong = Array.from({ length: [...screen.cuvant].length - 1 }, (_, i) => i + 1).find((i) => !screen.corect.includes(i));
      return press(`#area .loc[data-loc="${wrong}"]`);
    }
    for (const at of screen.corect) await press(`#area .loc[data-loc="${at}"]:not(:disabled)`);
    return;
  }
  if (screen.mec === "tren") {
    if (how === "gresit") {
      const all = [...screen.corect, ...(screen.inPlus || [])];
      return press(label("vagonul " + all.find((s) => s !== screen.corect[0])));
    }
    for (const s of screen.corect) await press(`${label("vagonul " + s)}:not(:disabled)`);
  }
}

// Ecranul e pregătit când jocul primește atingeri și nu vorbește nimeni.
const watchCalm = (p) => p.evaluate(() => {
  window.liber = () => !window.Joaca.isLocked() && !window.Joaca.isTalking() && !document.querySelector("#area.is-new");
  window.greseli = 0; // „is-wrong” stă doar o clipă pe rândul de urme
  new MutationObserver((list) => { if (list.some((m) => m.target.matches(".urme.is-wrong"))) window.greseli++; })
    .observe(document.querySelector("#area"), { subtree: true, attributes: true, attributeFilter: ["class"] });
});

// WebKit-ul de test cade uneori singur la schimbarea paginii („internal error”); orice altă eroare rămâne eroare.
const go = (p, url) => p.goto(url).catch((e) => { if (!CRASH.test(e.message)) throw e; crashed(); return p.goto(url); });

async function open(p, address) {
  await go(p, `${BASE}/${address}`);
  await p.waitForSelector("#area:not(.is-new) button"); // la început, atingerile duble nu se iau în seamă
  await watchCalm(p);
}

// Joacă o activitate până la capăt; how(i) → "bine", "gresit" (o dată, apoi bine) sau "de două ori" (apoi mai departe).
async function playAll(p, address, screens, { ritual, how = () => "bine", keyboard = false, layout = true } = {}) {
  const id = address;
  await open(p, address);
  if (ritual) {
    if (layout) assert.deepEqual(await layoutProblems(p), [], `${id}, ritualul de început`);
    await p.waitForTimeout(30);
    if (await roundOf(p) === 0) await p.evaluate(() => document.querySelector(".e-ritual .go")?.click());
  }
  for (let i = 0; i < screens.length; i++) {
    const round = i + (ritual ? 1 : 0);
    const screen = screens[i];
    const at = `${id}, ecranul ${i + 1} (${screen.id || screen.mec})`;
    await p.waitForFunction((n) => (JSON.parse(sessionStorage.getItem("iamlio-in-joc") || "{}").round ?? 0) === n && window.liber() &&
      document.querySelector("#area button:not(:disabled)"), round, { timeout: 15000 }).catch(async (e) => { // starea spune dacă jocul s-a blocat sau doar a ajuns în altă parte
      const state = await p.evaluate(() => [sessionStorage.getItem("iamlio-in-joc"), Joaca.isLocked(), Joaca.isTalking(), document.querySelector("#area").className,
        document.querySelector("#ask").textContent, document.querySelectorAll("#area button:not(:disabled)").length]).catch((x) => x.message);
      throw new Error(`${at}: ${e.message} ${JSON.stringify(state)} ${p.problems}`);
    });
    if (layout) assert.deepEqual(await layoutProblems(p), [], at);
    const way = screen.faza === "eu" ? "bine" : how(i, screen);
    if (way !== "bine") {
      await p.evaluate(() => { window.greseli = 0; });
      await answer(p, screen, "gresit", keyboard);
      // la bate, greșeala se judecă abia după liniște: bătăile de dinainte ar face un singur șir cu următoarele
      if (screen.mec === "bate") await p.waitForFunction(() => window.greseli > 0, null, { timeout: 15000 });
      if (way === "de două ori") {
        await p.waitForTimeout(80);
        await answer(p, screen, "gresit", keyboard);
        if (screen.mec === "bate") continue; // Lio bate împreună cu copilul și trece singur mai departe
      }
      await p.waitForTimeout(80);
      assert.equal(await roundOf(p), round, `${at}: o greșeală nu trece mai departe`);
      if (layout) assert.deepEqual(await layoutProblems(p), [], `${at}, după greșeală`);
    }
    await answer(p, screen, "bine", keyboard);
  }
  if (ritual) {
    await p.waitForSelector(".e-palma, .final-actions", { timeout: 15000 }); // pe un browser lent, palma a trecut deja singură
    if (layout) assert.deepEqual(await layoutProblems(p), [], `${id}, ritualul de sfârșit`);
    await p.evaluate(() => document.querySelector(".e-palma")?.click()); // palma trece și singură, după o vreme
  }
  await p.waitForSelector(".final-actions", { timeout: 15000 });
  if (layout) assert.deepEqual(await layoutProblems(p), [], `${id}, final`);
  assert.deepEqual(p.problems, [], id);
}

async function inParallel(list, count, run) {
  const queue = [...list];
  const failed = []; // toate greșelile odată, nu doar prima
  await Promise.all(Array.from({ length: count }, async () => {
    for (let x = queue.shift(); x; x = queue.shift()) {
      const before = crashes();
      await run(x).catch((e) => { if (crashes() === before) throw e; return run(x); }).catch((e) => failed.push(e.message)); // încă o dată doar după o cădere a browserului
    }
  }));
  assert.deepEqual(failed, []);
}

const screenById = Object.fromEntries(CONTENT.pilot.flatMap((l) => l.ecrane).map((s) => [s.id, s]));
const LESSONS = [...CONTENT.pilot.map((l) => ({ id: l.id, ecrane: l.ecrane })),
  ...CONTENT.recapitulari.map((r) => ({ id: r.id, ecrane: r.ecrane.map((id) => screenById[id]) }))];
const LEVELS = GAMES.jocuri.flatMap((g) => g.niveluri.map((n, i) => ({ id: `${g.id}-${i + 1}`, runde: n.runde })));
const stars = (p, id) => p.evaluate((x) => Iamlio.starsFor(x), id);

// ---------- totul se joacă până la capăt ----------

for (const [name, size] of Object.entries(SCREENS)) {
  test(`silabe, ${name}: toate lecțiile, recapitulările și nivelurile se termină și încap pe ecran`, { timeout: 400000 }, async () => {
    assert.equal(LEVELS.length, 9);
    await inParallel([...LESSONS, ...LEVELS], AT_ONCE, async (x) => {
      const p = await page(size);
      const lesson = Boolean(x.ecrane);
      await playAll(p, lesson ? `invata/?lectie=${x.id}` : `jocuri/?joc=${x.id}`, x.ecrane || x.runde, { ritual: lesson });
      assert.equal(await stars(p, lesson ? `lectie-${x.id}` : x.id), 3, x.id);
      await p.context().close();
    });
  });
}

test("silabe: cu câte o greșeală pe ecran, Lio explică altfel și fiecare lecție și nivel se termină", { timeout: 400000 }, async () => {
  await inParallel([...LESSONS, ...LEVELS], AT_ONCE, async (x) => {
    const p = await page(PHONE);
    await playAll(p, x.ecrane ? `invata/?lectie=${x.id}` : `jocuri/?joc=${x.id}`, x.ecrane || x.runde, { ritual: Boolean(x.ecrane), how: () => "gresit" });
    assert.ok(await stars(p, x.ecrane ? `lectie-${x.id}` : x.id) >= 1, "nimeni nu pleacă fără stele");
    await p.context().close();
  });
});

test("silabe: la a doua greșeală Lio face pasul împreună cu copilul", { timeout: 400000 }, async () => {
  await inParallel([...LESSONS, ...LEVELS], AT_ONCE, async (x) => {
    const p = await page(PHONE);
    await playAll(p, x.ecrane ? `invata/?lectie=${x.id}` : `jocuri/?joc=${x.id}`, x.ecrane || x.runde, { ritual: Boolean(x.ecrane), how: () => "de două ori", layout: false });
    await p.context().close();
  });
});

test("silabe: totul se poate face doar de la tastatură", { timeout: 200000 }, async () => {
  await inParallel([...LESSONS.filter((l) => /silabe-(trei|prima|consoane)$/.test(l.id)), LEVELS[1], LEVELS[4], LEVELS[7]], 4, async (x) => {
    const p = await page(PHONE, { fast: 3 }); // tastele vin pe rând: la 10x, o pauză între ele ar însemna „am terminat de bătut”
    await playAll(p, x.ecrane ? `invata/?lectie=${x.id}` : `jocuri/?joc=${x.id}`, x.ecrane || x.runde, { ritual: Boolean(x.ecrane), keyboard: true, layout: false });
    await p.context().close();
  });
});

// Deschide direct ecranul n al unei activități (ca după reîncărcarea paginii).
async function openAt(p, section, id, round) {
  await p.goto(`${BASE}/confidentialitate.html`); // o pagină fără joc: meniul, când se încarcă, uită ecranul început
  await p.evaluate(([id, round]) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id, round, mistakes: 0 })), [id, round]);
  await p.goto("about:blank");
  await open(p, `${section}/#${id}`);
}

const place = (id, mec, faza) => { // [lecția, numărul ecranului] pentru primul ecran cu mecanica și faza cerute
  const at = CONTENT.pilot.find((l) => l.id === id).ecrane.findIndex((s) => s.mec === mec && s.faza === faza);
  assert.notEqual(at, -1, `${id}: ${mec} ${faza}`);
  return at + 1;
};

// ---------- bate ----------

test("bate: câte o urmă la fiecare atingere, iar sfârșitul se judecă după liniște", async () => {
  const p = await page(PHONE, { fast: 1 });
  await openAt(p, "invata", "silabe-doua", place("silabe-doua", "bate", "singur"));
  await p.waitForFunction(() => window.liber(), null, { timeout: 30000 });
  await p.click(".laba-mare");
  assert.equal(await p.locator(".urma.e-aprinsa").count(), 1);
  await p.waitForTimeout(1700); // la 3–4 ani liniștea e de 2,5 secunde: o pauză de 1,7 nu încheie bătutul
  await p.click(".laba-mare");
  assert.equal(await p.locator(".urma.e-aprinsa").count(), 2);
  assert.equal(await p.locator(".urme.is-bune").count(), 0, "nu se judecă pe loc");
  await p.waitForSelector(".urme.is-bune", { timeout: 9000 });
});

test("bate: „împreună” primește bătăile date odată cu Lio, chiar cât vorbește", async () => {
  const p = await page(PHONE, { fast: 1 });
  const at = place("silabe-doua", "bate", "impreuna");
  await openAt(p, "invata", "silabe-doua", at);
  const count = CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane[at - 1].corect;
  for (let i = 0; i < count; i++) { await p.click(".laba-mare"); await p.waitForTimeout(350); }
  await p.waitForFunction((n) => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round > n, at, { timeout: 30000 });
  assert.equal((await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes)), 0);
});

test("bate: în liniște Lio mai spune o dată, apoi așteaptă; nu trece singur mai departe", async () => {
  const p = await page(PHONE, { fast: 20 });
  const at = place("silabe-doua", "bate", "singur");
  await openAt(p, "invata", "silabe-doua", at);
  await p.waitForTimeout(6000);
  assert.equal(await roundOf(p), at);
  assert.equal(await p.locator(".laba-mare:not(:disabled)").count(), 1);
  assert.deepEqual(p.problems, []);
});

test("bate: labele lui Lio se lipesc la fiecare silabă, fără trecere între imagini, iar poza de rezervă merge", async () => {
  const p = await page(PHONE, { fast: 1, motion: "no-preference" });
  await openAt(p, "invata", "silabe-doua", 1);
  await p.waitForFunction(() => document.querySelector(".lio-bate.is-lipite"), null, { timeout: 15000 });
  const seen = await p.evaluate(() => ["e-departe", "e-lipite"].map((c) => {
    const s = getComputedStyle(document.querySelector(`.lio-corp .${c}`));
    return [s.visibility, s.opacity, s.transitionDuration];
  }));
  assert.deepEqual(seen, [["hidden", "1", "0s"], ["visible", "1", "0s"]]);
  await p.context().close();
  const q = await page(PHONE);
  await q.route(/lio-bate-/, (r) => r.fulfill({ status: 404, body: "" }));
  await openAt(q, "invata", "silabe-doua", 1);
  await q.waitForFunction(() => [...document.querySelectorAll(".lio-corp img")].every((i) => i.complete && i.naturalWidth), null, { timeout: 8000 });
});

test("bate: cu vocea înregistrată, laba bate la începutul fiecărei silabe din manifest", async () => {
  const p = await page(PHONE, { fast: 1 });
  const lesson = CONTENT.pilot.find((l) => l.id === "silabe-doua");
  const line = lesson.ecrane[0].linie;
  const beats = CONTENT.replici[line].batai[0][1];
  await p.goto(`${BASE}/invata/`);
  const { text, tts } = CONTENT.replici[line];
  const count = await p.evaluate((t) => Joaca.partsOf(t).length, tts || text);
  const starts = Array.from({ length: count }, (_, i) => [0.3 + i * 0.5, 0.7 + i * 0.5]); // de când până când se rostește fiecare bucată, în secunde
  await p.route(/manifeste\/romana-3-4\.json/, async (r) => {
    const data = await (await r.fetch()).json();
    data.invata.feminin[`${line}.mp3`] = "proba";
    data.invata.timing = { ...data.invata.timing, feminin: { ...data.invata.timing?.feminin, [`${line}.mp3`]: starts } };
    r.fulfill({ json: data });
  });
  await p.addInitScript(() => {
    let begin = 0;
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", { get() { return begin ? (performance.now() - begin) / 1000 : 0; }, set() {} });
    Object.defineProperty(HTMLMediaElement.prototype, "duration", { get: () => 6 });
    window.claps = [];
    HTMLMediaElement.prototype.play = function () {
      begin = performance.now();
      window.spoken.push(this.src);
      const line = this.src;
      new MutationObserver(() => {
        if (document.querySelector(".lio-bate.is-lipite")) window.claps.push([line, (performance.now() - begin) / 1000]);
      }).observe(document.querySelector(".lio-bate"), { attributes: true, attributeFilter: ["class"] });
      this.onplaying && this.onplaying();
      setTimeout(() => this.onended && this.onended(), 6000);
      return Promise.resolve();
    };
  });
  await openAt(p, "invata", "silabe-doua", 1);
  await p.waitForFunction((l) => window.claps.some(([s]) => s.includes(l)), line, { timeout: 15000 });
  await p.waitForTimeout(1500);
  const claps = (await p.evaluate(() => window.claps)).filter(([s]) => s.includes(line)).map(([, t]) => t);
  beats.forEach(([part], i) => assert.ok(claps.some((t) => Math.abs(t - starts[part][0]) < 0.15), `silaba ${i + 1} e la ${starts[part][0]}, bătăile la ${claps}`));
});

// ---------- trenul și puntea ----------

test("trenul: vagonul se poate trage cu degetul, fără cartonaș în jur, și se prinde de tren", async () => {
  const p = await page(PHONE, { motion: "no-preference" });
  await open(p, "jocuri/?joc=silabe-tren-1");
  await p.waitForFunction(() => window.liber());
  const first = LEVELS.find((l) => l.id === "silabe-tren-1").runde[0].corect[0];
  const from = await p.locator(`[aria-label="vagonul ${first}"]`).boundingBox();
  const to = await p.locator(".locomotiva").boundingBox();
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  const held = await p.evaluate(() => { const s = getComputedStyle(document.querySelector(".luat")); return [s.backgroundImage, s.boxShadow, s.backgroundColor]; });
  assert.deepEqual(held, ["none", "none", "rgba(0, 0, 0, 0)"]);
  await p.mouse.up();
  await p.waitForSelector(".e-prins .vagon", { timeout: 5000 });
  assert.equal(await p.locator(".luat").count(), 0);
});

test("trenul: un vagon greșit încă neauzit își spune doar silaba, fără să fie socotit greșeală", async () => {
  const p = await page(PHONE, { fast: 2 });
  await open(p, "jocuri/?joc=silabe-tren-1");
  const round = LEVELS.find((l) => l.id === "silabe-tren-1").runde[0];
  await p.evaluate((s) => document.querySelector(`[aria-label="vagonul ${s}"]`).click(), round.corect[1]);
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc") || '{"mistakes":0}').mistakes), 0);
});

// ---------- ritualul ----------

test("ritualul: întreg o dată pe zi, scurt la a doua lecție, iar o atingere îl sare", async () => {
  const p = await page(PHONE, { fast: 1 });
  await open(p, "invata/?lectie=silabe-doua");
  assert.deepEqual(await p.locator(".versuri span").allTextContents(), COMMON.ritual.inceput.versuri);
  await p.click("#area", { position: { x: 5, y: 5 } });
  await p.waitForFunction(() => document.querySelector("#area.mec-bate"), null, { timeout: 3000 });
  await p.goto("about:blank");
  await p.goto(`${BASE}/invata/`);
  await p.evaluate(() => sessionStorage.clear());
  await open(p, "invata/?lectie=silabe-una");
  assert.equal(await p.locator(".versuri span").count(), 1);
});

test("ieșire și întoarcere: „înapoi” duce la meniu, iar reîncărcarea ține ecranul", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  await p.click("[data-lesson=silabe-doua]");
  await p.waitForSelector("#area button");
  await watchCalm(p);
  await p.evaluate(() => document.querySelector(".e-ritual .go")?.click());
  await p.waitForSelector(".mec-bate .go");
  await p.waitForFunction(() => window.liber());
  await p.click("#area .go");
  await p.waitForFunction(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round === 2);
  await p.reload();
  await p.waitForSelector("#area.mec-bate");
  assert.equal(await roundOf(p), 2);
  await p.goBack();
  await p.waitForSelector("#traseu .lesson", { state: "visible" });
  assert.equal(await p.locator("#game").isVisible(), false);
  await p.goto(`${BASE}/invata/?lectie=silabe-doua`);
  await p.waitForSelector("#area button");
  await p.click(".exit-btn");
  await p.waitForSelector("#traseu .lesson", { state: "visible" });
  assert.doesNotMatch(p.url(), /lectie=/);
  assert.deepEqual(p.problems, []);
});

test("ieșirea în timpul ritualului de sfârșit nu lasă nimic în urmă: în lecția următoare, o atingere nu sare ecranul", async () => {
  const p = await page(PHONE);
  const lesson = CONTENT.pilot.find((l) => l.id === "silabe-doua");
  await openAt(p, "invata", "silabe-doua", lesson.ecrane.length + 1);
  await p.waitForSelector(".e-palma");
  await p.click(".exit-btn");
  await p.waitForSelector("#traseu .lesson", { state: "visible" });
  await p.click("[data-lesson=silabe-una]");
  await p.waitForSelector("#area:not(.is-new).e-ritual");
  await p.evaluate(() => document.querySelector(".e-ritual .go")?.click());
  await p.waitForFunction(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round === 1);
  await p.click("#area", { position: { x: 5, y: 5 } });
  await p.waitForTimeout(200);
  assert.equal(await roundOf(p), 1);
  assert.deepEqual(p.problems, []);
});

// ---------- meniul ----------

test("meniul: vârstă → materie → potecă; fiecare materie e plină, nimic încuiat, totul se deschide", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  const seen = [];
  for (const age of ["3-4", "5-6", "7-8"]) {
    await p.click(`[data-age="${age}"]`);
    for (const subject of CONTENT.materii) {
      await p.click(`[data-materie=${subject.id}]`);
      assert.equal(await p.getAttribute(`[data-materie=${subject.id}]`, "aria-pressed"), "true");
      const units = CONTENT.unitati.filter((u) => u.age === age && u.subject === subject.id);
      assert.deepEqual(await p.$$eval(".unitate", (n) => n.map((x) => x.dataset.unitate)), units.map((u) => u.id));
      assert.equal(await p.locator(".unitate .recapitulare").count(), units.length);
      assert.equal(await p.locator(".continua").count(), 1);
      assert.equal(await p.locator(".poteca button:disabled").count(), 0);
      assert.ok(units.length && await p.locator(".poteca .lesson:not(.recapitulare)").count() >= 2, `${subject.id} ${age}`);
      seen.push(...await p.$$eval(".poteca .lesson:not(.recapitulare)", (n) => n.map((x) => x.dataset.lesson)));
    }
  }
  assert.deepEqual(seen.sort(), CONTENT.lectii.map((l) => l.id).sort());
  assert.deepEqual(p.problems, []);
});

test("meniul: la orice vârstă și materie, fiecare oprire și numele ei stau în cartonașul lor și nu se ating", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  await p.waitForSelector(".poteca .lesson");
  const wrong = [];
  for (const [width, height] of [...MENU_SCREENS, ...Object.values(SCREENS)]) {
    await p.setViewportSize({ width, height });
    for (const age of ["3-4", "5-6", "7-8"]) {
      await p.click(`[data-age="${age}"]`);
      for (const subject of CONTENT.materii) {
        await p.click(`[data-materie=${subject.id}]`);
        wrong.push(...await p.evaluate((where) => [...document.querySelectorAll(".unitate")].flatMap((card) => {
          const c = card.getBoundingClientRect(), out = [];
          const names = [...card.querySelectorAll(".lesson-title")].map((n) => { const r = document.createRange(); r.selectNodeContents(n); return [n.textContent, r.getBoundingClientRect()]; });
          const parts = [...card.querySelectorAll(".lesson, .lesson-icon, .stars")].map((n) => [n.className, n.getBoundingClientRect()]);
          for (const [name, r] of [...names, ...parts]) if (r.left < c.left || r.right > c.right || r.top < c.top || r.bottom > c.bottom) out.push(`${where} ${card.dataset.unitate}: „${name}” iese din cartonaș`);
          names.forEach(([name, a], i) => names.slice(i + 1).forEach(([other, b]) => {
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${where} ${card.dataset.unitate}: „${name}” peste „${other}”`);
          }));
          const way = document.querySelector("#traseu").getBoundingClientRect();
          if (Math.abs(c.width - way.width) > 1) out.push(`${where} ${card.dataset.unitate}: cartonașul nu e cât poteca`);
          return out;
        }), `${width}x${height} ${age} ${subject.id}`));
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(p.problems, []);
});

test("meniul: conținutul unei materii se descarcă abia la deschidere; fără internet, o atingere nouă încearcă iar", async () => {
  const p = await page(PHONE);
  const got = [];
  p.on("request", (r) => { const m = /assets\/lectii\/([\w-]+)\.json/.exec(r.url()); if (m) got.push(m[1]); });
  let broken = true;
  await p.route(/lectii\/romana-3-4\.json/, (r) => (broken ? r.abort() : r.continue()));
  await p.goto(`${BASE}/invata/`);
  await p.waitForSelector(".poteca .lesson");
  assert.deepEqual(got, ["index"]);
  await p.click(".continua");
  await p.waitForFunction(() => document.querySelector("#mesaj").textContent);
  assert.equal(await p.locator("#game").isVisible(), false);
  broken = false;
  await p.click(".continua");
  await p.waitForSelector("#area button");
  assert.ok(!got.some((f) => f.startsWith("matematica")));
});

test("meniul: „Continuă” duce la prima lecție nefăcută, iar la final se merge direct la următoarea", async () => {
  const p = await page(PHONE);
  await p.addInitScript(() => localStorage.setItem("iamlio-stele", JSON.stringify({ "lectie-silabe-doua": 2 })));
  await p.goto(`${BASE}/invata/`);
  await p.click(".continua");
  await p.waitForSelector("#area button");
  assert.equal(p.url(), `${BASE}/invata/#silabe-una`);
  await playAll(p, "invata/?lectie=silabe-una", CONTENT.pilot.find((l) => l.id === "silabe-una").ecrane, { ritual: true, layout: false });
  await p.click(".final-next");
  await p.waitForFunction(() => location.pathname + location.hash === "/invata/#silabe-trei");
  assert.equal(await p.locator(".final-actions").count(), 0);
});

test("meniul: recapitularea unei unități obișnuite are cinci întrebări din lecțiile ei", async () => {
  const p = await page(PHONE);
  const own = CONTENT.obisnuite.filter((l) => l.unit === "corpul-meu").flatMap((l) => l.facts);
  await open(p, "invata/?lectie=rec-corpul-meu");
  for (let i = 0; i < 5; i++) {
    await p.waitForFunction((n) => (JSON.parse(sessionStorage.getItem("iamlio-in-joc") || "{}").round ?? 0) === n && document.querySelector(".choice:not(:disabled)"), i);
    assert.deepEqual(await layoutProblems(p), []);
    const ask = await p.textContent("#ask");
    const fact = own.find((f) => f.ask === ask);
    assert.ok(fact, ask);
    const right = fact.options[0].replace(/^@\w+ /, "").replace(/ /g, "");
    await p.waitForTimeout(80);
    await p.evaluate((x) => [...document.querySelectorAll(".choice")].find((c) => c.textContent.replace(/ /g, "") === x).click(), right);
  }
  await p.waitForSelector(".final-actions");
  assert.equal(await stars(p, "lectie-rec-corpul-meu"), 3);
});

test("jocurile pe niveluri: direct la primul nivel; cine a jucat alege cu ochii, iar cartonașul arată nivelurile", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/jocuri/`);
  await p.click('[data-age="3-4"]');
  await p.click("[data-game=bate]");
  await p.waitForSelector("#area.mec-bate");
  await playAll(p, "jocuri/?joc=bate", LEVELS[0].runde, { layout: false });
  assert.equal(await stars(p, "bate-1"), 3);
  await p.click(".final-next");
  await p.waitForSelector("#area.mec-bate");
  assert.match(p.url(), /#bate-2$/);
  await p.goto(`${BASE}/jocuri/`);
  assert.equal(await p.getAttribute("[data-game=bate] .nivele-mici", "aria-label"), "1 din 3 niveluri terminate");
  await p.click("[data-game=bate]");
  await p.waitForSelector("#area:not(.is-new) .nivel");
  assert.equal(await p.locator(".nivel:not(:disabled)").count(), 3);
  assert.deepEqual(await layoutProblems(p), []);
  await p.click(".nivel.e-aici");
  await p.waitForSelector("#area.mec-bate");
  assert.match(p.url(), /#bate-2$/);
});

// ---------- progresul pe dispozitiv ----------

test("progresul: format cu versiune, stele vechi păstrate, cel mai bun rezultat câștigă la unire", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  const kept = await p.evaluate(() => {
    localStorage.setItem("iamlio-stele", JSON.stringify({ animale: 3, "lectie-opuse": 2 }));
    Iamlio.saveStars("lectie-silabe-doua", 3, 1);
    Iamlio.saveStars("lectie-silabe-doua", 1, 1);
    return [JSON.parse(localStorage.getItem("iamlio-stele")), JSON.parse(localStorage.getItem("iamlio-progres")), Iamlio.today()];
  });
  const [old, progress, today] = kept;
  assert.deepEqual(old, { animale: 3, "lectie-opuse": 2, "lectie-silabe-doua": 3 });
  assert.equal(progress.v, 1);
  assert.deepEqual(progress.a["lectie-silabe-doua"], { s: 3, n: 1, p: today, u: today });
  assert.match(today, /^\d{4}-\d\d-\d\d$/);
  const merged = await p.evaluate(() => {
    const a = { v: 1, a: { x: { s: 2, n: 1, p: "2026-01-05", u: "2026-01-09" }, y: { s: 3, n: 2, p: "2026-01-01", u: "2026-01-01" } } };
    const b = { v: 1, a: { x: { s: 3, n: 1, p: "2026-01-02", u: "2026-01-03" }, z: { s: 1, n: 1, p: "2026-02-01", u: "2026-02-01" } } };
    return [Iamlio.mergeProgress(a, b), Iamlio.mergeProgress(b, a)];
  });
  assert.deepEqual(merged[0].a.x, { s: 3, n: 1, p: "2026-01-02", u: "2026-01-09" });
  assert.deepEqual(Object.keys(merged[0].a).sort(), ["x", "y", "z"]);
  assert.deepEqual(merged[0], merged[1], "ordinea nu contează");
});

test("abțibildul unității: apare la final după ultima oprire și rămâne în album", async () => {
  const p = await page(PHONE);
  const unit = CONTENT.unitati.find((u) => u.id === "bat-din-labe");
  const others = CONTENT.lectii.filter((l) => l.unit === unit.id && l.id !== "silabe-doua").map((l) => l.id).concat(unit.rec);
  await p.goto(`${BASE}/`);
  await p.waitForSelector("#album-unitati .sticker");
  assert.equal(await p.locator("#album-unitati .is-mine").count(), 0);
  await p.evaluate((ids) => localStorage.setItem("iamlio-stele", JSON.stringify(Object.fromEntries(ids.map((id) => [`lectie-${id}`, 1])))), others);
  await playAll(p, "invata/?lectie=silabe-doua", CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane, { ritual: true, layout: false });
  assert.ok((await p.textContent(".final-sticker")).length);
  assert.deepEqual(await layoutProblems(p), []);
  await p.goto(`${BASE}/`);
  await p.waitForSelector("#album-unitati .is-mine");
  assert.equal(await p.getAttribute("#album-unitati .is-mine button", "aria-label").then((s) => s.includes(unit.sticker[1])), true);
  assert.deepEqual(p.problems, []);
});

test("abțibildul câștigat rămâne câștigat când unitatea primește lecții noi, iar „Continuă” duce la ele", async () => {
  const done = (ids) => JSON.stringify(Object.fromEntries(ids.map((id) => [`lectie-${id}`, 2])));
  const strada = CONTENT.unitati.find((u) => u.id === "strada"), citesc = CONTENT.unitati.find((u) => u.id === "citesc-cuvant");
  const own = { "iamlio-varsta": "5-6", "iamlio-materie": "viata" };
  const see = async (saved, path = "") => {
    const p = await page(PHONE);
    await p.addInitScript((s) => { if (!localStorage.length) Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, v)); }, saved);
    await p.goto(`${BASE}/${path}`);
    await p.waitForSelector(path ? ".poteca .lesson" : "#album-unitati .sticker");
    return p;
  };
  const mine = (p) => p.$$eval("#album-unitati .is-mine button", (n) => n.map((x) => x.getAttribute("aria-label")));
  // înainte de lecțiile din 30 decembrie, „Strada” avea o singură lecție și recapitularea; unitatea de dinaintea ei e făcută toată
  const first = CONTENT.unitati.find((u) => u.id === "emotiile-mele");
  const before = { ...own, "iamlio-stele": done(["stanga-dreapta", strada.rec, first.rec, ...CONTENT.lectii.filter((l) => l.unit === first.id).map((l) => l.id)]) };
  let p = await see(before);
  assert.equal((await mine(p)).length, 2);
  assert.ok((await mine(p)).some((x) => x.includes(strada.sticker[1])));
  await p.goto(`${BASE}/invata/`);
  await p.waitForSelector(".poteca .lesson");
  assert.equal(await p.locator("[data-unitate=strada].e-gata .unitate-abtibild:not(.e-umbra)").count(), 1);
  assert.equal(await p.locator(".unitate.e-gata").count(), 2);
  assert.equal(await p.locator(".continua-text span").textContent(), CONTENT.lectii.find((l) => l.id === "semafor").title);
  assert.deepEqual(p.problems, []);
  // invers: întâi meniul lecțiilor, apoi albumul
  p = await see(before, "invata/");
  assert.equal(await p.locator("[data-unitate=strada].e-gata").count(), 1);
  // orice lecție adăugată de acum încolo: unitatea ținută minte rămâne, chiar dacă nu mai sunt toate stelele
  p = await see({ ...own, "iamlio-unitati": '["corpul-meu"]', "iamlio-stele": "{}" });
  assert.equal((await mine(p)).length, 1);
  // nu se dă nimic în plus: fără recapitulare, unitate făcută numai din lecții noi, sau după prima încărcare
  for (const saved of [{ "iamlio-stele": done(["stanga-dreapta"]) }, { "iamlio-stele": done([citesc.rec]) }, { "iamlio-unitati": "[]", "iamlio-stele": done(["stanga-dreapta", strada.rec]) }]) {
    p = await see({ ...own, ...saved });
    assert.deepEqual(await mine(p), [], JSON.stringify(saved));
  }
  // fără stocare: pagina merge și nu e câștigat nimic
  p = await page(PHONE);
  await p.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new Error("fără stocare"); } }));
  await p.goto(`${BASE}/`);
  await p.waitForSelector("#album-unitati .sticker");
  assert.deepEqual(await mine(p), []);
  assert.deepEqual(p.problems, []);
});

// ---------- părinții ----------

test("cartonașul pentru părinți: se deschide de la final, ține focusul, iar „Trimite” dă doar adresa tehnicii", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await p.addInitScript(() => {
    window.sent = [];
    Object.defineProperty(navigator, "share", { configurable: true, value: (x) => { window.sent.push(x); return Promise.resolve(); } });
  });
  await playAll(p, "invata/?lectie=silabe", CONTENT.pilot.find((l) => l.id === "silabe").ecrane, { ritual: true, layout: false });
  await p.click(".buton-parinti");
  const card = json(BUILT, "assets/lectii/romana-5-6.json").parinti["silabe-5-6"];
  const text = await p.textContent(".pentru-parinti");
  for (const part of ["titlu", "silabe", "acasa", "dacaGreseste", "pregatit", "deStiut"]) assert.ok(text.includes(card[part]), part);
  assert.match(text, /Acasă, 2 minute/);
  for (let i = 0; i < 6; i++) await p.keyboard.press("Tab");
  assert.ok(await p.evaluate(() => document.querySelector(".pentru-parinti").contains(document.activeElement)));
  await p.click("text=Trimite tehnica");
  assert.deepEqual((await p.evaluate(() => window.sent)).map((x) => x.url), ["https://iamlio.ro/metoda/silabe/"]);
  assert.ok(await p.evaluate(() => { const s = document.querySelector(".pentru-parinti"); s.scrollTop = 9999; const r = document.querySelector(".parinti-butoane").getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth; }));
  await p.keyboard.press("Escape");
  assert.equal(await p.locator(".pentru-parinti").count(), 0);
  assert.ok(await p.evaluate(() => document.activeElement.classList.contains("buton-parinti")));
});

test("pagina /metoda/silabe/: indexabilă, cu imagine de distribuire, legături bune și copiere când nu există „share”", async () => {
  const p = await page(PHONE);
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.copied = t; return Promise.resolve(); } } });
  });
  await p.goto(`${BASE}/metoda/silabe/`);
  assert.equal(await p.getAttribute("link[rel=canonical]", "href"), "https://iamlio.ro/metoda/silabe/");
  assert.equal(await p.locator("meta[name=robots]").count(), 0);
  const image = new URL(await p.getAttribute("meta[property='og:image']", "content"));
  assert.ok(existsSync(join(BUILT, image.pathname)));
  assert.match(readFileSync(join(BUILT, "sitemap.xml"), "utf-8"), /https:\/\/iamlio\.ro\/metoda\/silabe\//);
  await p.click("[data-trimite]");
  await p.waitForFunction(() => window.copied);
  assert.equal(await p.evaluate(() => window.copied), "https://iamlio.ro/metoda/silabe/");
  assert.match(await p.textContent("#trimis"), /copiată/);
  const links = await p.$$eval(".metoda-legaturi a", (a) => a.map((x) => x.href));
  assert.equal(links.length, 6);
  for (const link of links) {
    await p.goto(link);
    await p.waitForSelector("#area button");
  }
  for (const width of [320, 1440]) {
    await p.setViewportSize({ width, height: 700 });
    await p.goto(`${BASE}/metoda/silabe/`);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`);
  }
  assert.deepEqual(p.problems, []);
});

// ---------- Safari, sunetul oprit, accesibilitatea ----------

test("Safari: deschisă direct, lecția așteaptă o atingere, apoi vocea pornește", async () => {
  const p = await page(PHONE, { fast: 1 });
  await p.addInitScript(() => { // sunetul e permis abia după o atingere
    let allowed = false;
    addEventListener("click", () => { allowed = true; }, true);
    HTMLMediaElement.prototype.play = function () {
      if (!allowed) return Promise.reject(new DOMException("nu", "NotAllowedError"));
      window.spoken.push(this.src);
      setTimeout(() => this.onended && this.onended(), 100);
      return Promise.resolve();
    };
  });
  await p.route(/manifeste\/(meniu|romana-3-4)\.json/, async (r) => { // clipurile se generează la publicare; aici ne prefacem că sunt
    const data = await (await r.fetch()).json();
    data.invata.feminin["nume-silabe-doua.mp3"] = "proba";
    r.fulfill({ json: data });
  });
  await p.route(/nume-silabe-doua\.mp3/, (r) => r.fulfill({ path: join(BUILT, "assets/liniste.mp3"), contentType: "audio/mpeg" }));
  await open(p, "invata/?lectie=silabe-doua");
  await p.waitForSelector(".e-ritual .go.is-gata", { timeout: 40000 });
  await p.waitForTimeout(1500);
  assert.equal(await p.locator(".e-ritual .go").count(), 1, "nu pleacă fără copil");
  await p.click(".e-ritual .go");
  await p.waitForSelector("#area.mec-bate");
  assert.deepEqual(p.problems, []);
});

test("silabe: cu sunetul oprit, bătăile și trenul merg până la capăt", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  await p.click(".sound-btn");
  assert.equal(await p.evaluate(() => Efecte.isMuted()), true);
  await playAll(p, "invata/?lectie=silabe-doua", CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane, { ritual: true, layout: false });
  await playAll(p, "jocuri/?joc=silabe-tren-2", LEVELS.find((l) => l.id === "silabe-tren-2").runde, { layout: false });
});

test("silabe: accesibilitate (axe) în fiecare mecanică, la ritual, final, meniu, cartonaș și pagina tehnicii", { timeout: 200000 }, async () => {
  const p = await page(PHONE);
  const check = async (what) => {
    await p.addScriptTag({ path: AXE });
    const { violations } = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }));
    assert.deepEqual(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.html.slice(0, 160))}`), [], what);
  };
  await p.goto(`${BASE}/invata/`);
  await p.waitForSelector(".poteca .lesson");
  await check("meniul lecțiilor");
  await p.goto(`${BASE}/metoda/silabe/`);
  await check("pagina tehnicii");
  const seen = new Set();
  for (const l of CONTENT.pilot) for (const [i, s] of l.ecrane.entries()) {
    const kind = `${s.mec} ${s.faza === "eu"} ${s.mod || ""} ${s.variante || ""}`;
    if (seen.has(kind)) continue;
    seen.add(kind);
    await openAt(p, "invata", l.id, i + 1);
    await check(kind);
  }
  for (const id of ["silabe-tren-3", "liniuta-2"]) {
    await open(p, `jocuri/?joc=${id}`);
    await check(id);
  }
  await openAt(p, "invata", "silabe-doua", 0);
  await check("ritualul");
  await playAll(p, "invata/?lectie=silabe-doua", CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane, { ritual: true, layout: false });
  await check("finalul");
  await p.click(".buton-parinti");
  await check("cartonașul");
});

test("silabe: fiecare cuvânt folosit are imagine și replici; vocile lipsesc doar până la publicare", () => {
  const used = new Set();
  const missing = [];
  const known = JSON.parse(readFileSync(join(BUILT, "assets/audio/invata/manifest.json"), "utf-8")).feminin;
  for (const s of [...CONTENT.pilot.flatMap((l) => l.ecrane), ...LEVELS.flatMap((l) => l.runde)]) {
    if (s.cuvant) used.add(s.cuvant);
    if (s.mec === "cos") s.corect.forEach((g) => g.cuvinte.forEach((w) => used.add(w)));
    for (const id of [s.linie, s.greseala]) if (id) {
      assert.ok((CONTENT.replici[id] || GAMES.replici[id])?.text, id);
      if (!existsSync(join(BUILT, "assets/audio/invata/feminin", `${id}.mp3`))) missing.push(id);
    }
  }
  for (const w of used) assert.ok(WORDS[w]?.silabe.length && WORDS[w].intreg, w);
  assert.deepEqual(process.env.NORMAL === "true" ? missing : missing.filter((id) => known[`${id}.mp3`]), []);
});

// ---------- greșeli reparate: atingeri repezi, Safari, internet căzut, publicare cu fila deschisă ----------

// Vocile se fac la publicare: aici ne prefacem că toate replicile le au (în fișier nu se aude nimic, play() e al testului).
const CLIPS = [CONTENT, COMMON, GAMES].flatMap((c) => Object.keys(c.replici)).concat(Object.values(WORDS).flatMap((w) => [w.intreg[0], w.rar?.[0]]).filter(Boolean),
  CONTENT.lectii.map((l) => `nume-${l.id}`));
const withVoices = async (p) => {
  await p.route(/assets\/audio\/invata\/.*\.mp3/, (r) => r.fulfill({ path: join(BUILT, "assets/liniste.mp3"), contentType: "audio/mpeg" }));
  await p.route(/assets\/audio\/manifeste\//, (r) => r.fulfill({ json: { invata: { feminin: Object.fromEntries(CLIPS.map((n) => [`${n}.mp3`, "proba"])) } } }));
};

const firstWith = (mec, fits = () => true) => {
  for (const l of CONTENT.pilot) for (const [i, s] of l.ecrane.entries()) if (s.mec === mec && ["singur", "provocare"].includes(s.faza) && fits(s)) return ["invata", l.id, i + 1, s];
  for (const l of LEVELS) for (const [i, s] of l.runde.entries()) if (s.mec === mec && fits(s)) return ["jocuri", l.id, i, s];
  throw new Error(mec);
};

for (const mec of ["alege", "punte", "perechi", "tren", "cos"]) {
  test(`reparat, ${mec}: greșit, apoi bine imediat, nu blochează ecranul`, async () => {
    const p = await page(PHONE, { fast: 1 });
    await withVoices(p);
    await p.addInitScript(() => { // replici de lungime firească: explicația întârziată cade peste cea de reușită
      HTMLMediaElement.prototype.play = function () { clearTimeout(this.t); const end = this.onended; this.t = setTimeout(() => this.onended === end && end && end(), 500); return Promise.resolve(); };
    });
    const [section, id, round, s] = firstWith(mec, (x) => mec !== "tren" || x.inPlus || x.corect.length > 1);
    await openAt(p, section, id, round);
    await p.waitForFunction(() => window.liber() && document.querySelector("#area button:not(:disabled)"), null, { timeout: 30000 });
    await p.waitForTimeout(mec === "tren" ? 1500 : 300); // vagoanele își spun silabele
    await p.waitForFunction(() => window.liber());
    const label = (x) => `#area button[aria-label="${typeof x !== "number" ? (mec === "tren" ? "vagonul " + x : x) : x === 1 ? "o urmă de labă" : x + " urme de labă"}"]`;
    let taps;
    if (mec === "alege") taps = [s.gresite[0], s.corect].map(label);
    if (mec === "punte") {
      const wrong = [...s.cuvant].map((_, i) => i).slice(1).find((i) => !s.corect.includes(i));
      taps = [wrong, ...s.corect].map((i) => `#area .loc[data-loc="${i}"]`);
    }
    if (mec === "perechi") taps = [s.corect[0][0], s.corect[1][1], ...s.corect.flat()].map(label);
    if (mec === "tren") taps = [s.corect[1], ...s.corect].map((x) => label(x) + ":not(:disabled)");
    if (mec === "cos") {
      const total = s.corect.reduce((n, g) => n + g.cuvinte.length, 0);
      const bin = async () => s.corect.findIndex((g) => g.cuvinte.includes(word));
      let word;
      for (let i = 0; i < total; i++) {
        await p.waitForFunction((w) => { const o = document.querySelector("#area .piece-big"); return o && !o.classList.contains("is-gone") && (!w || o.getAttribute("aria-label") !== w); }, word);
        word = await p.getAttribute("#area .piece-big", "aria-label");
        const right = await bin();
        if (i < total - 1) await p.locator("#area .bin").nth(right).click({ force: true });
        else taps = [1 - right, right].map((n) => `#area .bin:nth-child(${n + 1})`);
      }
    }
    await p.evaluate((list) => list.forEach((x) => document.querySelector(x).click()), taps);
    await p.waitForFunction((n) => (JSON.parse(sessionStorage.getItem("iamlio-in-joc") || "{}").round ?? 0) > n || document.querySelector(".final-actions"), round, { timeout: 12000 });
    assert.deepEqual(p.problems, []);
    await p.context().close();
  });
}

test("reparat, puntea: răspuns bun chiar când Lio termină întrebarea nu dă eroare", async () => {
  const p = await page(PHONE, { fast: 1 });
  await withVoices(p);
  await p.addInitScript(() => { HTMLMediaElement.prototype.play = function () { window.last = this; window.spoken.push(this.src); return Promise.resolve(); }; });
  let found;
  for (const l of CONTENT.pilot) for (const [i, s] of l.ecrane.entries()) if (!found && s.mec === "punte" && s.faza === "impreuna") found = [l.id, i + 1, s];
  const [id, round, s] = found;
  await openAt(p, "invata", id, round);
  await p.waitForSelector("#area .loc");
  // se aud pe rând toate replicile dinaintea copilului; ultima rămâne neterminată
  for (let i = 0; i < 12; i++) {
    const now = await p.evaluate(() => window.last?.src || "");
    if (now.includes("fa-punte") || await p.evaluate(() => !document.querySelector("#area .loc"))) break;
    await p.evaluate(() => window.last?.onended?.());
    await p.waitForTimeout(30);
  }
  await p.evaluate((list) => {
    list.forEach((i) => document.querySelector(`#area .loc[data-loc="${i}"]`).click());
    window.last.onended?.();
  }, s.corect);
  await p.waitForTimeout(200);
  assert.deepEqual(p.problems, []);
});

test("reparat, bate: după o greșeală, câte bătăi se socotesc atâtea urme se văd", async () => {
  const p = await page(PHONE, { fast: 1 });
  await openAt(p, "invata", "silabe-doua", place("silabe-doua", "bate", "singur"));
  await p.waitForFunction(() => window.liber(), null, { timeout: 30000 });
  await p.evaluate(() => { for (let i = 0; i < 5; i++) document.querySelector(".laba-mare").click(); });
  await p.waitForSelector(".urme.is-wrong", { timeout: 6000 });
  await p.evaluate(() => { for (let i = 0; i < 2; i++) document.querySelector(".laba-mare").click(); });
  await p.waitForTimeout(1200);
  assert.equal(await p.locator(".urma.e-aprinsa").count(), 2);
  assert.equal(await p.getAttribute(".urme", "aria-label"), "2 bătăi");
  await p.waitForSelector(".urme.is-bune", { timeout: 15000 });
});

test("reparat, bate: fără urme, cutia lor goală nu se vede; când numărul e știut, locurile rămân", async () => {
  const p = await page(PHONE);
  await openAt(p, "invata", "silabe-doua", place("silabe-doua", "bate", "singur"));
  await p.waitForFunction(() => window.liber());
  assert.equal(await p.locator(".urma").count(), 0);
  assert.equal(await p.locator(".urme").isVisible(), false);
  const at = place("silabe-doua", "bate", "impreuna");
  await openAt(p, "invata", "silabe-doua", at);
  await p.waitForFunction(() => window.liber());
  assert.equal(await p.locator(".urma:not(.e-aprinsa)").count(), CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane[at - 1].corect);
});

test("reparat, bate: și opt urme încap pe un rând, pe orice ecran", async () => {
  for (const size of Object.values(SCREENS)) {
    const p = await page(size);
    await openAt(p, "invata", "silabe-doua", place("silabe-doua", "bate", "singur"));
    await p.waitForFunction(() => window.liber());
    await p.evaluate(() => { for (let i = 0; i < 9; i++) document.querySelector(".laba-mare").click(); });
    const [row, ...prints] = await p.$$eval(".urme, .urme .urma", (n) => n.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.right, r.top]; }));
    assert.equal(prints.length, 8);
    assert.ok(row[0] >= 0 && row[1] <= size[0] && prints.every((x) => x[0] >= row[0] && x[1] <= row[1]), `${size}: ${JSON.stringify([row, ...prints])}`);
    await p.context().close();
  }
});

for (const what of ["Lio", "balonul", "sunetul"]) {
  test(`reparat, sfârșitul lecției: atins ${what} în timpul încheierii, lecția tot se termină, cu stele`, async () => {
    const p = await page(PHONE, { fast: 1 });
    const lesson = CONTENT.pilot.find((l) => l.id === "silabe-doua");
    await openAt(p, "invata", "silabe-doua", lesson.ecrane.length + 1);
    await p.click(".e-palma", { force: true });
    await p.waitForTimeout(500);
    assert.equal(await stars(p, "lectie-silabe-doua"), 3, "stelele sunt salvate înaintea încheierii");
    if (what === "sunetul") { await p.click(".sound-btn"); await p.click(".sound-btn"); }
    else await p.click(what === "Lio" ? "#game-lio" : "#ask");
    await p.waitForSelector(".final-actions", { timeout: 15000 });
    assert.deepEqual(p.problems, []);
  });
}

test("reparat, adresa: nivelul și lecția următoare rămân pe pagina lor, și după reîncărcare", async () => {
  const p = await page(PHONE);
  await p.addInitScript(() => localStorage.setItem("iamlio-stele", '{"bate-1":3}'));
  await p.goto(`${BASE}/jocuri/`);
  await p.click("[data-game=bate]");
  await p.waitForSelector("#area:not(.is-new) .nivel");
  await p.click(".nivel >> nth=1");
  await p.waitForSelector("#area.mec-bate");
  assert.equal(p.url(), `${BASE}/jocuri/#bate-2`);
  await p.reload();
  await p.waitForSelector("#area.mec-bate");
});

// Safari pe iPhone: elementul audio poate vorbi singur abia după ce play() a fost chemat chiar în timpul unei atingeri.
const likeSafari = (p) => p.addInitScript(() => {
  const wait = window.setTimeout;
  let tapping = false;
  for (const type of ["click", "keydown"]) window.addEventListener(type, () => { tapping = true; wait(() => { tapping = false; }, 0); }, true);
  const allowed = new WeakSet();
  HTMLMediaElement.prototype.play = function () {
    if (tapping) allowed.add(this);
    if (!allowed.has(this)) return Promise.reject(new DOMException("nu", "NotAllowedError"));
    window.spoken.push(this.src);
    setTimeout(() => this.onended && this.onended(), 100);
    return Promise.resolve();
  };
});

test("reparat, Safari: prima atingere pe un buton deblochează vocea pentru ce vine mai târziu", async () => {
  const p = await page(PHONE, { fast: 2 });
  await likeSafari(p);
  await withVoices(p);
  const at = place("silabe-doua", "bate", "singur");
  await openAt(p, "invata", "silabe-doua", at);
  await p.waitForFunction(() => window.liber() , null, { timeout: 30000 });
  assert.deepEqual(await p.evaluate(() => window.spoken), []);
  await p.click(".laba-mare"); // o bătaie: Lio răspunde abia după liniște, deci nu din atingere
  await p.waitForFunction(() => window.spoken.some((x) => !x.includes("liniste")), null, { timeout: 8000 });
  assert.deepEqual(p.problems, []);
});

test("reparat, Firefox: o legătură care schimbă pagina nu pornește niciun sunet, alt buton da", async () => {
  const p = await page(PHONE);
  await go(p, `${BASE}/`);
  await p.evaluate(() => {
    window.cerute = [];
    HTMLMediaElement.prototype.play = function () { window.cerute.push(this.src); return Promise.resolve(); };
    addEventListener("click", (e) => { if (e.target.closest("a[href]")) e.preventDefault(); }); // pagina rămâne pe loc
  });
  await p.click(".door-jocuri");
  assert.deepEqual(await p.evaluate(() => window.cerute), []);
  await p.evaluate(() => document.body.click());
  assert.equal(await p.evaluate(() => window.cerute.length), 1);
});

test("reparat, Safari: „Ieși”, apoi „Continuă”, și vocea se aude", async () => {
  const p = await page(PHONE, { fast: 2 });
  await likeSafari(p);
  await withVoices(p);
  await open(p, "invata/?lectie=animale-viata".replace("animale-viata", CONTENT.obisnuite[0].id));
  await p.waitForTimeout(600);
  await p.click(".exit-btn");
  await p.click('[data-age="3-4"]');
  await p.click("[data-materie=romana]");
  await p.evaluate(() => { window.spoken = []; });
  await p.click(".continua"); // lecția se descarcă: vocea pornește mult după atingere
  await p.waitForSelector("#area.mec-ritual");
  await p.waitForFunction(() => window.spoken.some((x) => !x.includes("liniste")), null, { timeout: 8000 });
});

test("reparat, internet căzut: conținutul lipsă dă un mesaj cu „Mai încearcă”, nu un ecran gol", async () => {
  for (const [section, start, file, ready] of [
    ["invata", ".continua", /lectii\/comune\.json/, "#area.mec-ritual"], ["invata", ".continua", /lectii\/romana-3-4\.json/, "#area.mec-ritual"],
    ["invata", null, /lectii\/index\.json/, ".poteca .lesson"], ["jocuri", "[data-game=bate]", /jocuri\/silabe\.json/, "#area.mec-bate"],
    ["jocuri", null, /jocuri\/index\.json/, "[data-game=bate]"], ["jocuri", "[data-game=animale]", /jocuri-replici\.json/, "#area .choice"]]) {
    const p = await page(PHONE);
    let broken = true;
    await p.route(file, (r) => (broken ? r.fulfill({ status: 503, body: "" }) : r.continue()));
    await p.goto(`${BASE}/${section}/`);
    if (start) await p.click(start);
    await p.waitForSelector("#mesaj button", { timeout: 5000 }).catch(() => { throw new Error(`${file}: niciun mesaj`); });
    assert.match(await p.textContent("#mesaj"), /Verifică internetul/);
    const box = await p.locator("#mesaj button").boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= PHONE[1], `${file}: mesajul se vede`);
    await p.click("#mesaj button");
    await p.waitForSelector("#mesaj button"); // tot fără internet: rămâne mesajul
    broken = false;
    await p.click("#mesaj button");
    await p.waitForSelector(ready, { timeout: 5000 }).catch(() => { throw new Error(`${file}: nu și-a revenit`); });
    assert.equal(await p.textContent("#mesaj"), "");
    await p.context().close();
  }
});

test("reparat, internet căzut: un manifest de voci lipsă nu oprește lecția și se cere din nou data viitoare", async () => {
  for (const file of ["romana-3-4", "comune"]) {
    const p = await page(PHONE);
    let asked = 0;
    await p.route(new RegExp(`manifeste/${file}\\.json`), (r) => (++asked === 1 ? r.abort() : r.continue()));
    await p.goto(`${BASE}/invata/`);
    for (let i = 0; i < 3; i++) {
      await p.click(".continua");
      await p.waitForSelector("#area.mec-ritual");
      await p.click(".exit-btn");
      await p.waitForSelector("#traseu .lesson", { state: "visible" });
    }
    assert.equal(asked, 2, `${file}: cerut din nou, apoi ținut minte`);
    await p.context().close();
  }
});

test("reparat, publicare cu fila deschisă: pagina se ia din nou o singură dată, iar lecția se deschide", async () => {
  const p = await page(PHONE);
  let index = 0;
  await p.route(/lectii\/index\.json/, async (r) => {
    const data = await (await r.fetch()).json();
    if (++index > 1) data.versiuni["assets/lectii/romana-3-4.json"] = "noua";
    r.fulfill({ json: data });
  });
  await p.route(/lectii\/romana-3-4\.json/, async (r) => r.fulfill({ json: { ...(await (await r.fetch()).json()), versiune: "noua" } }));
  await p.goto(`${BASE}/invata/`);
  await p.click(".continua");
  await p.waitForSelector("#area.mec-ritual");
  assert.equal(index, 2);
  assert.match(p.url(), /\/invata\/#silabe-doua$/);
});

test("reparat, publicare cu fila deschisă: o lecție dispărută sau o mecanică necunoscută dă un mesaj, nu o atingere moartă", async () => {
  for (const spoil of [(d) => { d.lectii = d.lectii.filter((l) => l.id !== "silabe-doua"); }, (d) => { d.lectii.find((l) => l.id === "silabe-doua").ecrane[0].mec = "noua"; }]) {
    const p = await page(PHONE);
    let index = 0;
    p.on("request", (r) => { if (/lectii\/index\.json/.test(r.url())) index++; });
    await p.route(/lectii\/romana-3-4\.json/, async (r) => {
      const data = await (await r.fetch()).json();
      spoil(data);
      r.fulfill({ json: data });
    });
    await p.goto(`${BASE}/invata/`);
    await p.click(".continua");
    await p.waitForSelector("#mesaj button", { timeout: 8000 });
    assert.equal(index, 2, "o singură reîncărcare");
    assert.equal(await p.locator("#traseu .lesson").first().isVisible(), true);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("reparat, stelele: stricate, se refac din progres; se scriu înaintea lui", async () => {
  const p = await page(PHONE);
  await p.goto(`${BASE}/invata/`);
  const seen = await p.evaluate(() => {
    Iamlio.saveStars("animale", 3);
    localStorage.setItem("iamlio-stele", '{"animale":3');
    const after = [Iamlio.starsFor("animale"), Iamlio.totalStars()];
    Iamlio.saveStars("culori", 2);
    after.push(JSON.parse(localStorage.getItem("iamlio-stele")));
    const real = Storage.prototype.setItem;
    let room = 1; // spațiul se termină după o singură scriere
    Storage.prototype.setItem = function (k, v) { if (room-- <= 0) throw new DOMException("plin", "QuotaExceededError"); real.call(this, k, v); };
    Iamlio.saveStars("forme", 1);
    Storage.prototype.setItem = real;
    after.push(Iamlio.starsFor("forme"));
    return after;
  });
  assert.deepEqual(seen, [3, 3, { animale: 3, culori: 2 }, 1]);
});

test("reparat, „Continuă”: stelele de la lecția veche „silabe” rămân, dar cea nouă e propusă până e făcută", async () => {
  for (const [saved, offered] of [[{}, true], [{ "iamlio-progres": JSON.stringify({ v: 1, a: { "lectie-silabe": { s: 3 } } }) }, true],
    [{ "iamlio-progres": JSON.stringify({ v: 1, a: { "lectie-silabe": { s: 3, n: 1, p: "2026-12-28", u: "2026-12-28" } } }) }, false]]) {
    const p = await page(PHONE);
    await p.addInitScript((s) => {
      const own = { "iamlio-varsta": "5-6", "iamlio-materie": "romana", "iamlio-stele": '{"lectie-silabe":3}', ...s };
      Object.entries(own).forEach(([k, v]) => localStorage.setItem(k, v));
    }, saved);
    await p.goto(`${BASE}/invata/`);
    await p.waitForSelector(".continua");
    assert.equal(await p.locator("[data-lesson=silabe].e-aici").count(), offered ? 1 : 0);
    assert.match(await p.getAttribute("[data-lesson=silabe] .stars", "aria-label"), /^3 din 3/);
    await p.context().close();
  }
});

test("reparat, jocurile pe niveluri: alegerea încape pe orice ecran, pe un rând, și se spune cu voce", async () => {
  for (const [name, size] of Object.entries({ ...SCREENS, "telefon culcat lat": [844, 390] })) {
    const p = await page(size);
    await p.addInitScript(() => localStorage.setItem("iamlio-stele", '{"bate-1":3}'));
    await p.route(/audio\/jocuri\/manifest\.json/, async (r) => {
      const data = await (await r.fetch()).json();
      data.feminin["alege-nivelul.mp3"] = "proba";
      r.fulfill({ json: data });
    });
    await open(p, "jocuri/?joc=bate");
    await p.waitForSelector(".nivel");
    await p.waitForTimeout(100);
    assert.deepEqual(await layoutProblems(p), [], name);
    assert.equal(new Set(await p.$$eval(".nivel", (n) => n.map((x) => Math.round(x.getBoundingClientRect().top)))).size, 1, name);
    await p.waitForFunction(() => window.spoken.some((x) => x.includes("alege-nivelul")));
    await p.context().close();
  }
});

test("reparat, jocurile pe niveluri: cartonașul din meniu are 1-2-3, nu stele", async () => {
  const p = await page(PHONE);
  await p.addInitScript(() => localStorage.setItem("iamlio-stele", '{"bate-2":1}'));
  await p.goto(`${BASE}/jocuri/`);
  await p.waitForSelector("[data-game=bate]");
  assert.deepEqual(await p.$$eval("[data-game=bate] .nivele-mici > span", (n) => n.map((x) => [x.textContent, x.className])), [["1", ""], ["2", "e-facut"], ["3", ""]]);
  assert.equal(await p.locator("[data-game=bate] .stars").count(), 0);
  assert.equal(await p.locator("[data-game=animale] .nivele-mici > span").count(), 3, "la fel și jocurile mai vechi");
});

test("reparat, trenul: nici culoarea, nici locul nu dau răspunsul", async () => {
  const p = await page(PHONE);
  const at = LEVELS.find((l) => l.id === "silabe-tren-1");
  const round = at.runde.findIndex((r) => r.corect.length === 2 && !r.inPlus);
  assert.notEqual(round, -1);
  const orders = new Set(), colors = new Set();
  for (let i = 0; i < 24; i++) {
    await openAt(p, "jocuri", at.id, round);
    const seen = await p.$$eval(".vagon-buton", (n) => n.map((x) => [x.getAttribute("aria-label").slice(8), /culoarea-\d/.exec(x.innerHTML)[0]]));
    orders.add(seen.map((x) => x[0]).join());
    colors.add(seen.find((x) => x[0] === at.runde[round].corect[0])[1]);
  }
  assert.equal(orders.size, 2);
  assert.ok(colors.size > 1, [...colors].join());
});

// ---------- ce a găsit testerul lecțiilor ----------

test("reparat, adresa: „Continuă”, „Ieși” dintr-o atingere, „înapoi” și reîncărcarea, din meniu și din legătura directă", async () => {
  for (const direct of [false, true]) {
    const p = await page(PHONE);
    const atEnd = { id: "silabe-doua", round: CONTENT.pilot.find((l) => l.id === "silabe-doua").ecrane.length + 1, mistakes: 0 };
    await p.goto(`${BASE}/invata/`);
    await p.waitForSelector("[data-lesson=silabe-doua]");
    await p.evaluate((x) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify(x)), atEnd);
    if (direct) await p.goto(`${BASE}/invata/?lectie=silabe-doua`);
    else await p.click("[data-lesson=silabe-doua]");
    await p.waitForSelector(".e-palma");
    await p.waitForTimeout(150);
    await p.click(".e-palma", { force: true });
    await p.click(".final-next");
    await p.waitForSelector(".e-ritual .go", { timeout: 3000 }); // aceeași atingere nu sare și peste ritualul de început
    await p.waitForSelector("#area:not(.is-new) button");
    assert.equal(p.url(), `${BASE}/invata/#silabe-una`);
    await p.reload();
    await p.waitForSelector("#area button");
    await p.click(".exit-btn");
    await p.waitForSelector("#traseu .lesson", { state: "visible", timeout: 3000 });
    assert.equal(new URL(p.url()).pathname, "/invata/");
    assert.equal(await p.locator("#game").isVisible(), false);
    await p.click(".continua");
    await p.waitForSelector("#area button");
    await p.goBack();
    await p.waitForSelector("#traseu .lesson", { state: "visible", timeout: 3000 });
    assert.equal(new URL(p.url()).pathname, "/invata/");
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

const roundAt = (id) => { for (const l of CONTENT.pilot) for (const [i, s] of l.ecrane.entries()) if (s.id === id) return [l.id, i + 1, s]; };

test("ascund o silabă: după reușită, Lio o acoperă, bate restul și spune ce a rămas", async () => {
  for (const id of ["silabe-ascund-03", "silabe-ascund-08", "silabe-ascund-12", "silabe-prima-09"]) {
    const p = await page(PHONE, { fast: 2 });
    const [lesson, round, s] = roundAt(id);
    await openAt(p, "invata", lesson, round);
    await p.waitForFunction(() => window.liber(), null, { timeout: 30000 });
    await p.evaluate(() => {
      window.seen = { asks: [], prints: [] };
      const look = () => { seen.asks.push(document.querySelector("#ask").textContent); seen.prints.push(document.querySelectorAll(".urma").length + "/" + document.querySelectorAll(".maimuta").length); };
      new MutationObserver(look).observe(document.querySelector("#game"), { childList: true, subtree: true });
    });
    await answer(p, s);
    await p.waitForFunction((n) => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round > n, round, { timeout: 30000 });
    const seen = await p.evaluate(() => window.seen);
    assert.ok(seen.asks.includes(CONTENT.replici[s.incheiere].text), id);
    if (id === "silabe-ascund-03") assert.ok(seen.prints.includes("3/1") && seen.prints.includes("2/0"), seen.prints.join());
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("cartonașul pentru părinți: cuvintele sunt ale lecției jucate și nu se rup, iar ✕ rămâne la vedere", async () => {
  const p = await page(SCREENS["telefon mic"]);
  const lesson = CONTENT.pilot.find((l) => l.id === "silabe-lipesc");
  await openAt(p, "invata", lesson.id, lesson.ecrane.length + 1);
  await p.click(".e-palma", { force: true });
  await p.click(".buton-parinti", { timeout: 15000 });
  const shown = await p.$$eval(".parinti-ce .legat", (n) => n.map((x) => [x.textContent.replace(/[.,]/g, "").replace(/-/g, ""), x.getClientRects().length]));
  const own = new Set(lesson.ecrane.flatMap((s) => [s.cuvant, s.corect].flat(3)).map(String));
  assert.ok(shown.length > 2 && shown.length <= 6 && shown.every(([w, lines]) => own.has(w) && lines === 1), JSON.stringify(shown));
  assert.match(await p.textContent(".pentru-parinti"), /În unitatea aceasta/);
  await p.evaluate(() => { document.querySelector(".pentru-parinti").scrollTop = 9999; });
  const x = await p.locator(".parinti-inchide").boundingBox();
  assert.ok(x.y >= 0 && x.y + x.height <= SCREENS["telefon mic"][1], JSON.stringify(x));
  await p.click(".parinti-inchide");
  assert.equal(await p.locator(".pentru-parinti").count(), 0);
});

test("alege și perechi: Lio numește pe rând imaginile, iar o atingere îl oprește", async () => {
  for (const id of ["silabe-11", "silabe-prima-10", "silabe-capcane-13"]) {
    const p = await page(PHONE, { fast: 1 });
    await withVoices(p);
    const [lesson, round, s] = roundAt(id);
    await openAt(p, "invata", lesson, round);
    const names = s.mec === "alege" ? [s.corect, ...s.gresite] : s.corect.flat();
    const clips = names.map((w) => WORDS[w].intreg[0]);
    await p.waitForFunction((list) => list.every((c) => window.spoken.some((x) => x.includes(`/${c}.mp3`))), clips, { timeout: 15000 });
    await p.waitForFunction((l) => window.spoken.at(-1).includes(l) || window.spoken.some((x) => x.includes(`/${l}.mp3`)), s.linie);
    const order = await p.evaluate(() => window.spoken);
    assert.ok(order.findIndex((x) => x.includes(`/${s.linie}.mp3`)) > Math.max(...clips.map((c) => order.findIndex((x) => x.includes(`/${c}.mp3`)))), "întrebarea vine după nume");
    await p.context().close();
  }
  const p = await page(PHONE, { fast: 1 });
  await withVoices(p);
  const [lesson, round, s] = roundAt("silabe-11");
  await openAt(p, "invata", lesson, round);
  await p.waitForSelector(".choice.e-numita");
  await p.click(`#area button[aria-label="${s.corect}"]`);
  await p.waitForFunction((n) => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round > n, round, { timeout: 8000 });
});

test("alege: cuvântul cu care se compară se și vede", async () => {
  const p = await page(PHONE);
  const [lesson, round] = roundAt("silabe-prima-05");
  await openAt(p, "invata", lesson, round);
  assert.equal(await p.locator("#area .bate-sus .imagine").count(), 1);
});

test("bate: cine a bătut greșit cât vorbea Lio aude „Acum e rândul tău!”, iar laba îl cheamă", async () => {
  const p = await page(PHONE, { fast: 1 });
  await withVoices(p);
  await p.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () { window.last = this; window.spoken.push(this.src); window.toate.push([Math.round(performance.now()), this.src.split("/").pop()]); return Promise.resolve(); };
    window.toate = [];
    addEventListener("click", (e) => window.toate.push([Math.round(performance.now()), e.target.className]), true);
    // Fișierul de probă e mai scurt decât „#t=0.4”: Firefox și Safari l-ar socoti terminat pe loc. Aici o replică se încheie
    // doar când spune testul.
    Object.defineProperty(HTMLMediaElement.prototype, "onended", { set(f) { this.sfarsit = f; }, get() { return null; } });
  });
  const at = place("silabe-doua", "bate", "singur");
  await openAt(p, "invata", "silabe-doua", at);
  await p.waitForSelector(".laba-mare");
  await p.click(".laba-mare"); // o bătaie, în loc de două
  await p.waitForFunction(() => !document.querySelector(".urma.e-aprinsa"), null, { timeout: 10000 }); // șirul s-a încheiat, cât Lio încă vorbește
  for (let i = 0; i < 40 && !(await p.locator(".te-asteapta").count()); i++) {
    await p.evaluate(() => window.last.sfarsit?.());
    await p.waitForTimeout(40);
  }
  assert.equal(await p.locator(".laba-mare.te-asteapta").count(), 1, JSON.stringify(await p.evaluate(() => [window.spoken.map((s) => s.split("/").pop()), window.toate,
    document.querySelector("#area").innerHTML.slice(0, 900), document.querySelector("#ask").textContent, sessionStorage.getItem("iamlio-in-joc"), Joaca.isLocked(), Joaca.isTalking(), Joaca.isBlocked()])));
  assert.match(await p.evaluate(() => window.spoken.at(-1)), new RegExp(COMMON.treceri.singur));
  assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes), 0);
});

test("fără sunet: instrucțiunea se citește lângă întrebare", async () => {
  const p = await page(PHONE);
  await p.addInitScript(() => localStorage.setItem("iamlio-sunete", "0"));
  const at = CONTENT.pilot[0].ecrane.findIndex((s) => s.mec === "bate" && s.faza !== "eu") + 1;
  await openAt(p, "invata", CONTENT.pilot[0].id, at);
  await p.waitForFunction((t) => document.querySelector("#ask").textContent.includes(t), COMMON.replici[COMMON.instructiuni.bate].text, { timeout: 10000 });
  assert.deepEqual(await layoutProblems(p), []);
});

test("lauda se potrivește cu ce a făcut copilul", async () => {
  const p = await page(PHONE, { fast: 20 });
  const only = COMMON.laudePentru;
  assert.ok(Object.keys(only).length);
  const [section, id, round, s] = firstWith("cos");
  const banned = Object.keys(only).filter((x) => !only[x].includes("cos")).map((x) => COMMON.replici[x].text);
  await p.addInitScript(() => { Math.random = () => 0; });
  await openAt(p, section, id, round);
  await p.evaluate(() => { window.said = []; new MutationObserver(() => window.said.push(document.querySelector("#ask").textContent)).observe(document.querySelector("#ask"), { childList: true }); });
  await answer(p, s);
  await p.waitForFunction((n) => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round > n, round, { timeout: 15000 });
  assert.deepEqual((await p.evaluate(() => window.said)).filter((x) => banned.includes(x)), []);
});

test("confetti: nimic peste fața lui Lio și nicio scânteie la un răspuns greșit", async () => {
  const p = await page(PHONE, { fast: 1, motion: "no-preference" });
  const [section, id, round, s] = firstWith("alege");
  await openAt(p, section, id, round);
  await p.waitForTimeout(300);
  await p.click(`#area button[aria-label="${typeof s.gresite[0] === "number" ? (s.gresite[0] === 1 ? "o urmă de labă" : s.gresite[0] + " urme de labă") : s.gresite[0]}"]`);
  await p.waitForTimeout(60);
  assert.equal(await p.locator("canvas.fx").count(), 0);
  const painted = await p.evaluate(async () => {
    Efecte.confetti();
    const lio = document.querySelector(".game-lio").getBoundingClientRect();
    let face = 0, elsewhere = 0;
    for (let i = 0; i < 25; i++) {
      Efecte.burst(lio.left + lio.width / 2, lio.top + lio.height * 0.3, 20, 200);
      await new Promise((r) => setTimeout(r, 40));
      const c = document.querySelector("canvas.fx"), k = c.width / innerWidth, pen = c.getContext("2d");
      const sum = (x, y, w, h) => pen.getImageData(x * k, y * k, w * k, h * k).data.reduce((a, b) => a + b, 0);
      face += sum(lio.left + lio.width * 0.35, lio.top + lio.height * 0.15, lio.width * 0.3, lio.height * 0.3);
      elsewhere += sum(0, 0, innerWidth, innerHeight);
    }
    return [face, elsewhere > 0];
  });
  assert.ok(painted[1]);
  assert.ok(painted[0] < 3000, `pe față: ${painted[0]}`); // cel mult marginea ștearsă a câtorva pixeli (o bucățică întreagă are peste 60000)
});

test("reluarea: ieșit la mijloc, copilul continuă în aceeași zi de unde a rămas sau de la capăt", async () => {
  const p = await page(PHONE);
  await openAt(p, "invata", "silabe-doua", 3);
  assert.equal(await p.locator("#restart").isVisible(), false);
  await p.click(".exit-btn");
  await p.click("[data-lesson=silabe-doua]");
  await p.waitForSelector("#area.mec-bate:not(.is-new)");
  assert.equal(await roundOf(p), 3);
  assert.equal(await p.locator("#restart").isVisible(), true);
  await watchCalm(p);
  assert.deepEqual(await layoutProblems(p), []);
  await p.click("#restart");
  await p.waitForSelector("#area.mec-ritual");
  assert.equal(await roundOf(p), 0);
  await p.click(".exit-btn");
  await p.evaluate(() => localStorage.setItem("iamlio-reluare", JSON.stringify({ "silabe-doua": { day: "2020-01-01", round: 3, mistakes: 0 } })));
  await p.click("[data-lesson=silabe-doua]");
  await p.waitForSelector("#area.mec-ritual"); // altă zi: de la început
  assert.deepEqual(p.problems, []);
});

test("bara de sus: titlul încape pe un rând la orice lecție, pe tabletă", async () => {
  const p = await page(SCREENS["tabletă"]);
  for (const id of ["silabe-capcane", "silabe-impreuna", "silabe-scurt-lung"]) {
    await openAt(p, "invata", id, 1);
    const box = await p.$eval("#game-title", (n) => [n.getBoundingClientRect().height / parseFloat(getComputedStyle(n).fontSize), n.scrollWidth <= n.clientWidth + 1]);
    assert.ok(box[0] < 1.6 && box[1], `${id}: ${box}`);
  }
});

test("cu vocile adevărate: Lio vorbește, laba bate pe silabe, iar copilul poate răspunde", async (t) => {
  const p = await page(PHONE, { fast: 1, clips: true });
  const at = CONTENT.pilot[0].ecrane.findIndex((s) => s.mec === "bate" && s.faza === "impreuna");
  const screen = CONTENT.pilot[0].ecrane[at];
  const manifest = json(BUILT, "assets/audio/manifeste/romana-3-4.json");
  if (!manifest.invata.feminin[`${screen.linie}.mp3`]) return t.skip("vocile nu sunt generate încă");
  if (!await p.evaluate(() => new Audio().canPlayType("audio/mpeg"))) return t.skip("browserul de test nu redă mp3");
  await p.goto(`${BASE}/confidentialitate.html`);
  await p.click("body", { position: { x: 5, y: 5 } });
  const moves = await p.evaluate(async (src) => { // un sunet simplu, fără nimic din site
    const a = new Audio(src);
    const error = await a.play().then(() => "", (e) => e.message);
    await new Promise((done) => setTimeout(done, 3000));
    return [a.currentTime, a.duration, error, a.error?.message];
  }, `assets/audio/invata/feminin/${screen.linie}.mp3`);
  t.diagnostic(`sunet simplu: ${moves}`);
  if (moves[0] < 1.5) return t.skip(`mașina de test nu redă sunet: ${moves}`);
  await p.addInitScript(() => {
    window.beats = [];
    window.sounds = []; // ce s-a întâmplat cu sunetul, dacă testul cade
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!this.urmarit) {
        this.urmarit = true;
        for (const type of ["playing", "ended", "error", "stalled", "pause"]) this.addEventListener(type, () => window.sounds.push([type, this.src.split("/").pop().slice(0, 24), this.currentTime, this.error?.message, Math.round(performance.now())]));
      }
      const started = play.call(this);
      started?.catch((e) => window.sounds.push([e.name, e.message]));
      return started;
    };
    addEventListener("DOMContentLoaded", () => new MutationObserver((list) => {
      if (list.some((m) => m.target.matches?.(".lio-bate.is-lipite"))) window.beats.push(Math.round(performance.now()));
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] }));
  });
  await p.goto(`${BASE}/invata/`);
  await p.click("body", { position: { x: 5, y: 5 } }); // prima atingere pornește sunetul
  await openAt(p, "invata", CONTENT.pilot[0].id, at + 1);
  await p.click("#ask"); // pagina nouă: o atingere, ca la un copil
  await p.waitForFunction((n) => window.beats.length >= n, screen.corect, { timeout: 25000 }).catch(async (e) => {
    throw new Error(`${e.message} ${JSON.stringify(await p.evaluate(() => [window.beats, window.sounds, document.querySelector("#ask").textContent, Joaca.isBlocked()]))}`);
  });
  assert.deepEqual(p.problems, []);
});
