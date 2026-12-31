// Prima pagină, jocurile (/jocuri/) și lecțiile (/invata/): totul se poate termina, încape pe ecran, are voce și e accesibil.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/jocuri.test.mjs
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test, watch } from "./cadere.mjs";
import { readContent } from "./continut.mjs";

const require = createRequire(import.meta.url);
const engine = require("playwright")[process.env.BROWSER || "chromium"];
const AXE = require.resolve("axe-core/axe.min.js");
const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build/site");
const PORT = 9290 + 100 * Number(process.env.LECTII || 0) + Math.floor(Math.random() * 100); // fiecare parte pe porturile ei: la publicare rulează două deodată
const BASE = `http://127.0.0.1:${PORT}`;
const GAMES = ["hraneste", "animale", "forme", "litere", "numara", "perechi", "cuvinte", "socoteste", "urmeaza"]; // dinaintea nivelurilor: adresele și stelele lor rămân
const read = (path) => JSON.parse(readFileSync(join(BUILT, path), "utf-8"));
// Toate jocurile scrise în assets/jocuri/<joc>.json (cele cu silabe sunt jucate în silabe.test.mjs)
const TILES = read("assets/jocuri/index.json").jocuri.filter((g) => !g.tehnica);
const TILES78 = read("assets/jocuri/index.json").jocuri.filter((g) => g.age === "7-8").map((g) => g.id);
const FILES = Object.fromEntries(TILES.map((g) => [g.id, read(`assets/jocuri/${g.fisier}.json`)]));
const roundsOf = (level) => level.runde.flatMap((r) => r.din && !r.mec ? r.din : [r]);
const contentOf = (id) => FILES[id.replace(/-\d$/, "")].jocuri[0].niveluri[(id.match(/-(\d)$/)?.[1] || 1) - 1];
const SCREENS = { "telefon mic": [320, 568], telefon: [390, 844], "telefon culcat": [667, 375], "telefon culcat, scund": [844, 340], "tabletă": [820, 1180], calculator: [1280, 800], "telefon cu bare": [390, 664], "telefon mic culcat": [568, 320] };

let server, browser, site;

before(async () => {
  site = mkdtempSync(join(tmpdir(), "iamlio-")); // o copie: serverul scrie date
  cpSync(BUILT, site, { recursive: true });
  writeFileSync(join(site, "gol.html"), "<!doctype html><title>gol</title>"); // pagina goală de unde se pornește un joc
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

// quick: vocea „se termină” imediat, iar replicile cerute se adună în window.spoken
async function page([width, height], quick = true) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", bypassCSP: true });
  const p = await context.newPage();
  p.problems = [];
  watch(p);
  p.on("pageerror", (e) => p.problems.push(e.message));
  if (quick) {
    await p.addInitScript(() => {
      window.spoken = [];
      const wait = window.setTimeout; // pauzele dintre runde, de zece ori mai scurte (nu și limita de descărcare)
      window.setTimeout = (f, ms, ...rest) => wait(f, ms >= 20000 ? ms : (ms || 0) / 10, ...rest);
      HTMLMediaElement.prototype.play = function () {
        window.spoken.push(this.src);
        setTimeout(() => this.onended && this.onended(), 20);
        return Promise.resolve();
      };
    });
  }
  return p;
}

// Pagina goală nu ține de site; Firefox rămâne uneori agățat la deschiderea ei, deci se mai încearcă de două ori.
async function blank(p) {
  for (let left = 2; ; left--) {
    try { return await p.goto(`${BASE}/gol.html`, { timeout: 10000 }); } catch (e) { if (!left || e.name !== "TimeoutError") throw e; }
  }
}

async function open(p, game, section = "jocuri") {
  await p.goto(`${BASE}/${section}/#${game}`);
  await p.waitForSelector("#area:not(.is-new) button"); // la început, atingerile duble nu se iau în seamă
}

// La fel, pornind de pe altă pagină: jocul de dinainte nu se mai vede deloc.
async function openFresh(p, game) {
  await blank(p);
  await open(p, game);
}

// Ce nu încape: butoanele, imaginile și titlul trebuie să fie întregi pe ecran, destul de mari și nesuprapuse.
const layoutProblems = (p) => p.evaluate(() => {
  const found = [];
  const boxes = [];
  for (const e of document.querySelectorAll("#game button, #area .sum, #area .sum-ajutor:not(:empty), #area .sequence, #area .slots, #area .lesson-picture, #area .order-done, #area .mec-urma, #area .ceas-cadran, #area .scena-tabla, #area .lab-tabla, #area .lab-sir, #area .lab-cuvant, #area .piata-pusculita, #area .ritm-semne, #area .ritm-prieten, #area .sufla-text, #area .sufla-desen, #area .degete-mana, #area .piata-marfa, #area .piata-tejghea, #area .taie-masa, #area .mec-jos p:not(:empty), #area .opt, #area .puzzle-tabla, #area .dif-cate, #area .salt-sir, #area .tren-sir, #area .strada-tabla, #area .strada-pasi, #area .strada-semafor, #area .strada-semn, #ask, #game-title")) {
    const r = e.getBoundingClientRect();
    if (!r.width || getComputedStyle(e).visibility === "hidden") continue;
    const name = `${e.className || e.id} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push(`iese din ecran: ${name}`);
    if (e.tagName === "BUTTON" && Math.min(r.width, r.height) < 44) found.push(`prea mic: ${name}`);
    // textul nu are voie să iasă din butonul lui
    if (e.tagName === "BUTTON" && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 2)) found.push(`textul nu încape: ${name} (${e.scrollWidth}x${e.scrollHeight} în ${e.clientWidth}x${e.clientHeight}) ${e.textContent}`);
    if (e.classList.contains("opt")) continue;
    for (const [other, o, node] of boxes) {
      if (!node.contains(e) && Math.min(r.right, o.right) - Math.max(r.left, o.left) > 4 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 4) {
        found.push(`suprapuse: ${name} / ${other}`);
      }
    }
    boxes.push([name, r, e]);
  }
  // la ordonat, textul stă întreg în locul lui, și nici nu atinge chenarul (locurile au de la început măsura celui mai lung)
  for (const text of document.querySelectorAll("#area .order-slot .opt")) {
    const t = text.getBoundingClientRect();
    const r = text.closest(".order-slot").getBoundingClientRect();
    if (t.left < r.left + 4 || t.right > r.right - 4 || t.top < r.top + 1 || t.bottom > r.bottom - 1 || text.scrollWidth > text.clientWidth + 1) {
      found.push(`nu încape în locul lui: ${text.textContent} ${Math.round(t.width)} în ${Math.round(r.width)}`);
    }
  }
  // căsuțele unui cuvânt și un șir se citesc pe un singur rând
  for (const row of document.querySelectorAll("#area .slots, #area .sequence")) {
    const middles = [...row.children].map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    if (Math.max(...middles) - Math.min(...middles) > 8) found.push(`pe două rânduri: ${row.className}`);
  }
  return found;
});

// Pașii făcuți (lăbuțele din bară). Stelele apar doar la final.
const stepsOf = (p) => p.locator("#progress .is-on").count();

// Runda de pe ecran, din fișierul jocului: numerele rundelor alese sunt ținute minte pentru reîncărcare.
const roundNow = (p, id) => p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")))
  .then((kept) => roundsOf(contentOf(id))[kept.more.runde[kept.round]]);

// Un „copil” care încearcă pe rând tot ce se poate atinge, până câștigă runda.
async function playRound(p, id) {
  await p.evaluate(async ({ r, solver, words, scenes, spotter, street }) => {
    const differenceSpots = new Function(`return ${spotter}`)();
    const all = (s) => [...document.querySelectorAll(`#area ${s}`)];
    const steps = () => document.querySelectorAll("#progress .is-on").length;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const start = steps();
    const done = () => steps() > start;
    all("button").forEach((b) => b.classList.add("is-old")); // runda următoare are butoane noi
    if (r.mec === "loc") {
      for (const piece of all(".piece")) for (const home of all(".nest")) {
        if (piece.disabled || done()) break;
        piece.click();
        home.click();
      }
    } else if (r.mec === "cutii") {
      for (const stage of [r.cutii, r.altfel].filter(Boolean)) {
        for (let i = 0; i < 40 && !all(".jucarie:not(:disabled)").length; i++) await wait(200); // jucăriile ies din nou
        for (const toy of all(".jucarie")) for (const box of all(".lada")) if (!toy.disabled) { toy.click(); box.click(); }
        if (all(".jucarie:not(:disabled)").length) throw new Error(`au rămas jucării pe jos: ${JSON.stringify(stage)}`);
      }
    } else if (r.mec === "puzzle") {
      for (const piece of all(".puzzle-piesa")) for (const place of all(".puzzle-loc")) if (!piece.disabled) { piece.click(); place.click(); }
    } else if (r.mec === "strada") {
      await new Function(`return ${street}`)()();
    } else if (r.mec === "salturi" && r.lipsa === undefined) {
      for (let n = r.de + r.pas; n <= r.pana; n += r.pas) document.querySelector(`#area [data-n="${n}"]`).click();
    } else if (r.mec === "salturi") {
      for (const tile of all(".salt-varianta")) if (!done()) tile.click();
    } else if (r.mec === "tren") {
      for (const word of [...r.fraza.slice(0, -1).split(" "), ...(r.finaluri ? [r.fraza.slice(-1)] : [])]) all(".tren-vagon:not(:disabled)").find((n) => n.dataset.cuvant === word).click();
    } else if (r.mec === "perechi" && (r.legate || r.sunet)) {
      const cards = all(".card").map((node) => [node, node.querySelector(".card-poza").textContent]);
      const speakers = cards.filter(([, pic]) => pic === "🔊"); // cuvântul se află doar atingând difuzorul
      for (const [node] of speakers) {
        node.click();
        const heard = Object.values(words).find((w) => w[1] === node.getAttribute("aria-label"));
        cards.find(([, pic]) => pic === heard[0])[0].click();
      }
      const pairs = speakers.length ? [] : r.legate ? r.legate.map((pair) => pair.map((id) => words[id][0])) : r.din.map((id) => [words[id][0], words[id][0]]);
      for (const [one, two] of pairs) {
        const a = cards.find(([, pic]) => pic === one), b = cards.findLast(([, pic]) => pic === two);
        if (a) { a[0].click(); b[0].click(); }
      }
    } else if (r.mec === "perechi") {
      const cards = all(".card");
      const letter = (n) => n.textContent.length === 1;
      for (const a of cards) for (const b of cards) {
        if (a === b || done() || a.classList.contains("is-pair") || b.classList.contains("is-pair")) continue;
        const twins = r.litere ? letter(a) !== letter(b) : a.textContent === b.textContent;
        if (!twins && (window.missed || r.litere)) continue; // copilul se uită la imagini: greșește o singură dată
        a.click();
        b.click();
        if (!b.classList.contains("is-pair")) { window.missed = true; await wait(1100); }
      }
    } else if (r.mec === "cuvant") {
      while (!done()) for (const node of all(".letter")) if (!node.disabled) node.click();
    } else if (r.mec === "urma") {
      for (let dot, i = 0; (dot = document.querySelector("#area .urma-punct")) && i < 80; i++) dot.click();
    } else if (r.mec === "ceas" && !r.variante && !r.ceasuri) {
      for (let i = 0; i < 12 && document.querySelector(".ceas-cadran [data-ceas], .ceas-cadran[data-ceas]")?.dataset.ceas !== r.ora; i++) all(".ceas-pas")[1].click();
      document.querySelector(".ceas-gata").click();
    } else if (r.mec === "scena") {
      document.querySelector(`#area [data-loc="${r.loc}"]`).click();
    } else if (r.mec === "labirint") {
      for (const _ of r.plan || []) all(".lab-sterge")[0].click();
      for (const c of new Function(`return ${solver}`)()(r)) document.querySelector(`#area [data-comanda="${c}"]`).click();
      document.querySelector("#area .lab-porneste")?.click();
    } else if (r.mec === "ritm") {
      for (const beat of r.ritm.replace(/-/g, "")) { // pauza se ține
        while (all(".e-asteapta").length) await wait(30);
        all(".ritm-toba")[beat === "t" && all(".ritm-toba").length > 1 ? 1 : 0].click();
      }
    } else if (r.mec === "degete") {
      const up = () => all('.deget-buton[aria-pressed="true"]').length;
      while (up() < r.tinta) all('.deget-buton[aria-pressed="false"]')[0].click();
      while (up() > r.tinta) all('.deget-buton[aria-pressed="true"]')[0].click();
      all(".mec-gata")[0].click();
    } else if (r.mec === "piata" && r.buget) {
      const goods = all(".piata-alege");
      const pick = (from, count, left) => !count ? (left ? null : []) : goods.slice(from).reduce((found, node, i) => {
        const rest = found || pick(from + i + 1, count - 1, left - node.dataset.lei);
        return found || rest && [node, ...rest];
      }, null);
      pick(0, r.cate, r.buget).forEach((node) => node.click());
      all(".mec-gata")[0].click();
    } else if (r.mec === "piata") {
      let left = Math.abs((r.platit || 0) - r.marfa.reduce((sum, [, lei]) => sum + lei, 0));
      for (const value of [...r.bani].reverse()) for (; left >= value; left -= value) all(`.piata-portofel [data-lei="${value}"]`)[0].click();
      all(".mec-gata")[0].click();
    } else if (r.mec === "taie") {
      while (all(".taie-turta").length) all(".taie-turta")[0].click();
      for (let i = 0; i < r.parti; i++) all(".taie-prieten")[i % r.prieteni.length].click();
    } else if (r.mec === "diferente") {
      const spots = differenceSpots(r, scenes[r.tablou]);
      const board = all(".dif-poza")[1].getBoundingClientRect();
      for (const [x, y] of Object.values(spots)) if (!done()) {
        all(".dif-poza")[1].dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: board.left + x * board.width / 600, clientY: board.top + y * board.height / 400 }));
      }
    } else if (r.mec === "cos") { // cât zboară un lucru spre coș, nu e nimic de luat
      const seen = () => document.querySelector(".piece-big:not(.is-gone)")?.textContent.replace(/\s/g, "");
      for (let left = r.groups.flatMap((g) => g.items).length; left; left--) {
        while (!seen()) await wait(20);
        const side = r.groups.findIndex((g) => g.items.some((x) => seen().endsWith(Imagini.parse(x).text.replace(/\s/g, ""))));
        all(".bin")[side].click();
      }
    } else {
      if (r.mec === "numara") all(".count-zece, .count-item").forEach((e) => e.click());
      for (const choice of all(".choice")) if (!done()) choice.click();
    }
    all("button").forEach((b) => b.classList.add("is-old")); // și bancnotele de pe tejghea sunt ale acestei runde
  }, { r: await roundNow(p, id), solver: mazeWay.toString(), words: FILES[id.replace(/-\d$/, "")].lucruri || {}, scenes: FILES[id.replace(/-\d$/, "")].tablouri || {}, spotter: differenceSpots.toString(), street: crossStreet.toString() });
}

// Lio și bunicul trec strada cum trebuie, uitându-se numai la ce arată tabla: mâna, oprirea, capcana, omulețul, privirile, mașina.
async function crossStreet() {
  const one = (s) => document.querySelector(`#area ${s}`);
  if (one(".e-numai")) return one(".strada-lio").click(); // aici doar îi dă mâna bunicului
  for (let i = 0, stopped = false; i < 40; i++) {
    const trouble = one(".strada-lio, .strada-loc, .strada-lucru:not(.e-minge)");
    const car = one(".strada-masina:not(.e-parcata):not(.e-oprita)");
    const looks = document.querySelectorAll("#area .strada-pasi .e-facut").length;
    if (trouble) trouble.click();
    else if (!stopped || car || /roșu|clipește/.test(one(".strada-semafor")?.getAttribute("aria-label"))) { one(".strada-stai").click(); stopped = true; }
    else if (looks < 3) one([".strada-stanga", ".strada-dreapta", ".strada-stanga"][looks]).click();
    else return one(".strada-mergi").click();
    await new Promise((ok) => setTimeout(ok, 20));
  }
  throw new Error("strada nu se trece");
}

// Locurile diferențelor: { lucru: [mijlocul x, y, lățimea, înălțimea] }, în unitățile tabloului (600 x 400).
function differenceSpots(r, scene) {
  return Object.fromEntries(Object.entries(r.altfel).map(([id, change]) => {
    const boxes = [scene.lucruri[id], ...(change ? [{ ...scene.lucruri[id], ...change }] : [])].map((x) => {
      const half = x.h * (x.lat || 1) / 2;
      return [x.x - half, x.y - x.h, x.x + half, x.y];
    });
    const left = Math.max(0, Math.min(...boxes.map((b) => b[0]))), top = Math.max(0, Math.min(...boxes.map((b) => b[1])));
    const right = Math.min(600, Math.max(...boxes.map((b) => b[2]))), bottom = Math.min(400, Math.max(...boxes.map((b) => b[3])));
    return [id, [(left + right) / 2, (top + bottom) / 2, right - left, bottom - top]];
  }));
}

// Un nivel întreg, de la prima rundă la stele.
async function playLevel(p, id, { sound = true } = {}) {
  for (let round = 0; round < 5; round++) {
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n && document.querySelector("#area:not(.is-new) button:not(:disabled):not(.is-old)"), round);
    assert.deepEqual(await layoutProblems(p), [], `${id}, runda ${round + 1}`);
    await playRound(p, id);
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length > n, round, { timeout: 8000 }).catch(() => assert.fail(`${id}: runda ${round + 1} nu s-a câștigat`));
  }
  await p.waitForSelector(".final-actions");
  assert.deepEqual(await layoutProblems(p), [], `${id}, final`);
  assert.deepEqual(p.problems, [], id);
  const spoken = await p.evaluate(() => window.spoken);
  for (const src of spoken) assert.ok(existsSync(join(BUILT, decodeURIComponent(new URL(src).pathname))), src);
  if (!sound) assert.deepEqual(spoken, []);
  assert.ok(await p.locator(".final-stars .is-on").count() >= 1);
}

for (const [name, size] of Object.entries(SCREENS)) {
  test(`jocuri, ${name}: fiecare nivel se termină și încape pe ecran`, { timeout: 600000 }, async () => {
    // DOAR=id,id: numai jocurile la care se lucrează (la publicare nu e pusă niciodată)
    await inTurn(TILES.filter((g) => !process.env.DOAR || process.env.DOAR.split(",").includes(g.id)), async (g) => {
      for (let level = 1; level <= 3; level++) {
        const p = await page(size);
        await open(p, `${g.id}-${level}`);
        await playLevel(p, `${g.id}-${level}`);
        assert.equal(await p.locator("#progress").isVisible(), false, "la final se văd doar stelele câștigate");
        const out = p.locator(".final-actions button", { hasText: "Alt joc" });
        if (await out.count()) await out.click(); // telefonul culcat are aici „Nivelul 2”; „Ieși” rămâne în bară
        else await p.click("#back");
        assert.equal(new URL(p.url()).hash, "");
        await p.context().close();
      }
    });
  });
}

// Câte patru deodată: și pe o mașină mică, fiecare pagină are timp să răspundă.
async function inTurn(list, work) {
  const left = [...list];
  const wrong = []; // toate greșelile, nu doar prima: un browser care nu e aici se încearcă greu de mai multe ori
  await Promise.all([1, 2, 3, 4].map(async () => { while (left.length) await work(left.shift()).catch((e) => wrong.push(e)); }));
  if (wrong.length > 1) throw new Error(wrong.map((e) => e.message).join("\n"));
  if (wrong.length) throw wrong[0];
}

// Un joc nou înseamnă doar conținut: unul inventat aici, numai din mecanici, trece prin aceeași pagină, fără niciun rând de cod.
const FAKE = { id: "proba", age: "3-4", title: "Joc de probă", icon: "🥁", scene: "lac", color: "#FFE0B8", niveluri: [
  { titlu: "Unu", runde: [{ mec: "urma", say: "Scrie litera I!", semn: "I" }, { mec: "ceas", say: "Arată ora trei și jumătate!", ora: "3:30", start: "3:00", pas: 15 },
    { mec: "scena", say: "Unde e patul? Atinge-l!", scena: "camera", loc: "pe-pat" }, { mec: "ritm", say: "Bate toba de două ori!", ritm: "TT" },
    { mec: "labirint", say: "Du-l pe Lio la casă!", harta: ["S..", ".#.", "..T"], semne: { T: "🏠" }, cum: "pasi" }] },
  { titlu: "Doi", runde: [{ cate: 2, din: [{ mec: "degete", say: "Arată trei degete!", tinta: 3, start: 0 }, { mec: "degete", say: "Arată cinci degete!", tinta: 5, start: 2 }, { mec: "degete", say: "Arată patru degete!", tinta: 4, start: 1 }] },
    { mec: "piata", say: "Mărul costă trei lei. Plătește!", marfa: [["🍎", 3]], bani: [1, 5] }, { mec: "taie", say: "Taie turta în două!", forma: "turta", parti: 2, prieteni: ["lio", "mia"] },
    { mec: "ceas", say: "Cât e ceasul?", ora: "4:00", variante: ["4:00", "5:00"] }] },
  { titlu: "Trei", runde: [1, 2, 3, 4, 5].map((n) => ({ mec: "sir", say: "urmeaza", sir: ["1", "2", "3", "4"], buna: "5", rele: ["6", String(n + 6)], gata: "Da! Cinci!" })) }] };

for (const name of ["telefon mic", "telefon cu bare", "telefon culcat, scund", "tabletă"]) {
  test(`jocuri, ${name}: un joc nou, numai din mecanici, merge fără cod`, async () => {
    FILES.proba = { jocuri: [FAKE] };
    const p = await page(SCREENS[name]);
    const index = read("assets/jocuri/index.json");
    index.jocuri.push({ ...FAKE, niveluri: 3, fisier: "proba" });
    await p.route("**/assets/jocuri/index.json*", (r) => r.fulfill({ json: index }));
    await p.route("**/assets/jocuri/proba.json*", (r) => r.fulfill({ json: { jocuri: [FAKE] } }));
    await p.route("**/manifeste/joc-proba.json*", (r) => r.fulfill({ json: { invata: {} } }));
    for (const n of [1, 2, 3]) {
      await open(p, `proba-${n}`);
      await playLevel(p, `proba-${n}`);
      if (n < 3) await blank(p);
    }
    assert.deepEqual(await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("iamlio-stele"))).sort()), ["proba-1", "proba-2", "proba-3"]);
    await p.context().close();
  });
}

test("jocuri: fiecare replică folosită are text; ce era înregistrat are și voce", () => {
  const moods = read("assets/jocuri-replici.json");
  const shared = new Set(Object.values(moods).flatMap((lines) => Object.keys(lines)));
  const code = ["jocuri.js", "runde.js", "mecanici.js"].map((f) => readFileSync(join(BUILT, "assets/js", f), "utf-8")).join("\n");
  const used = [...Array.from({ length: 20 }, (_, i) => `numar-${i + 1}`), ...[...code.matchAll(/\bJ\.(?:ask|show|say)\("([a-z-]+)"\)/g)].map((m) => m[1])];
  // replica unui singur fel de rundă stă în fișierul fiecărui joc care are asemenea runde
  const own = { "dif-indiciu": "diferente" };
  assert.deepEqual(used.filter((id) => !shared.has(id) && !own[id]), [], "în cod");
  for (const [id, mec] of Object.entries(own)) {
    const games = TILES.filter((g) => FILES[g.id].jocuri[0].niveluri.flatMap(roundsOf).some((r) => (r.mec || g.id) === mec));
    assert.ok(games.length && games.every((g) => FILES[g.id].replici?.[id]), id);
  }
  // o replică nouă primește voce abia la publicare (NORMAL=true); până atunci poate lipsi doar una pe care manifestul nu o știe
  const known = read("assets/audio/jocuri/manifest.json").feminin;
  for (const id of shared) if (process.env.NORMAL === "true" || known[`${id}.mp3`]) assert.ok(existsSync(join(BUILT, `assets/audio/jocuri/feminin/${id}.mp3`)), id);
  for (const g of TILES) {
    const file = FILES[g.id];
    const has = (id) => shared.has(id) || id in (file.replici || {});
    const calls = [...file.jocuri[0].niveluri.flatMap(roundsOf).flatMap((r) => [r.say, r.apoi, r.gata]), ...Object.values(file.lucruri || {}).map((x) => x[2]), ...(file.laude || [])];
    assert.deepEqual(calls.filter((x) => x && /^[a-z0-9-]+$/.test(x) && !has(x)), [], g.id);
  }
});

test("jocuri: mâncarea se poate trage cu degetul până la Lio, iar vocea se aude", async () => {
  const p = await page(SCREENS.telefon, false);
  const audio = [];
  p.on("response", (r) => { if (r.url().includes("/audio/jocuri/") && r.url().includes(".mp3")) audio.push(r.status()); });
  await p.goto(`${BASE}/jocuri/`);
  await p.click('.tile[data-game="hraneste"]');
  await p.waitForSelector("#area:not(.is-new) .food");
  const lio = await p.locator("#game-lio").boundingBox();
  for (let i = 0; i < 2 && !(await stepsOf(p)); i++) {
    const food = await p.locator(".food").nth(i).boundingBox();
    await p.mouse.move(food.x + food.width / 2, food.y + food.height / 2);
    await p.mouse.down();
    await p.mouse.move(lio.x + lio.width / 2, lio.y + lio.height / 2, { steps: 8 });
    await p.mouse.up();
  }
  assert.equal(await stepsOf(p), 1);
  await p.waitForFunction(() => document.querySelectorAll("#area .food:not(.is-eaten)").length === 2, null, { timeout: 12000 });
  // WebKit raportează și câte un răspuns intermediar cu starea 0, înaintea celui adevărat
  assert.ok(audio.some((s) => s === 200 || s === 206) && audio.every((s) => s < 400), String(audio));
  assert.deepEqual(p.problems, []);
  await p.goBack();
  await p.waitForSelector("#menu:not([hidden])");
});

// Deschide un tablou anume din „Găsește diferențele”, cu toate diferențele lui deodată (sau cu `count` dintre ele).
async function openDifferences(size, level, r, count) {
  const p = await page(size);
  const content = structuredClone(FILES.diferente);
  content.jocuri[0].niveluri[level].runde = [{ cate: 5, din: Array(5).fill({ ...r, cate: count || Object.keys(r.altfel).length }) }];
  await p.route("**/assets/jocuri/diferente.json*", (route) => route.fulfill({ json: content }));
  await openFresh(p, `diferente-${level + 1}`);
  await p.waitForFunction(() => [...document.querySelectorAll(".dif-tablou img")].every((i) => i.complete && i.naturalWidth));
  return p;
}

test("diferențe: pe cel mai mic telefon, fiecare se vede, are loc de 44 px, iar în rest pozele sunt la fel", { timeout: 300000 }, async () => {
  const levels = FILES.diferente.jocuri[0].niveluri;
  const wrong = [];
  await inTurn(levels.flatMap((level, n) => roundsOf(level).map((r) => [n, r])), async ([n, r]) => {
    for (const size of [SCREENS["telefon mic"], [568, 320]]) {
      const where = `${r.tablou}, nivelul ${n + 1}, ${size}`;
      const p = await openDifferences(size, n, r);
      const width = await p.$eval(".dif-poza", (b) => b.clientWidth);
      const spots = Object.entries(differenceSpots(r, FILES.diferente.tablouri[r.tablou])).map(([id, [x, y, w, h]]) => {
        const least = 44 * 600 / width; // în unități: cât e un deget
        return { id, x, y, w: Math.max(w, least) / 2, h: Math.max(h, least) / 2, shadow: Math.max(h / 2, least / 2) + 12 };
      });
      spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => {
        if (Math.abs(a.x - b.x) < a.w + b.w - 1 && Math.abs(a.y - b.y) < a.h + b.h - 1) wrong.push(`${where}: ${a.id} și ${b.id} se ating`);
      }));
      const shots = [];
      for (const i of [0, 1]) shots.push((await p.locator(".dif-tablou").nth(i).screenshot()).toString("base64"));
      const { seen, stray, blind } = await p.evaluate(async ({ shots, spots }) => {
        const [a, b] = await Promise.all(shots.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 300;
          canvas.height = 200; // cât poza de pe un telefon mic
          const pen = canvas.getContext("2d");
          pen.drawImage(image, 0, 0, 300, 200);
          return pen.getImageData(0, 0, 300, 200).data;
        }));
        // Cum văd cei care nu deosebesc roșul de verde (protanopie, deuteranopie; Machado, 2009), pe lumină liniară.
        const linear = Float32Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        const shown = (v) => 255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
        const EYES = { rosu: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
          verde: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]] };
        const seenBy = (eye, data, at) => eye.map((row) => shown(row.reduce((sum, share, k) => sum + share * linear[data[at + k]], 0)));
        const blind = Object.fromEntries(Object.keys(EYES).map((eye) => [eye, Object.fromEntries(spots.map((s) => [s.id, 0]))]));
        const seen = Object.fromEntries(spots.map((s) => [s.id, 0]));
        let stray = 0;
        for (let y = 5; y < 195; y++) for (let x = 5; x < 295; x++) { // marginea rotunjită nu contează
          const at = 4 * (y * 300 + x);
          if (Math.max(...[0, 1, 2].map((k) => Math.abs(a[at + k] - b[at + k]))) < 48) continue;
          const spot = spots.find((s) => Math.abs(2 * x - s.x) <= s.w + 6 && Math.abs(2 * y - s.y) <= s.shadow);
          if (!spot) { stray++; continue; }
          seen[spot.id]++;
          for (const [eye, matrix] of Object.entries(EYES)) {
            const [one, two] = [seenBy(matrix, a, at), seenBy(matrix, b, at)];
            if (Math.max(...one.map((v, k) => Math.abs(v - two[k]))) >= 48) blind[eye][spot.id]++;
          }
        }
        return { seen, stray, blind };
      }, { shots, spots });
      if (stray > 5) wrong.push(`${where}: ${stray} pixeli diferiți în afara diferențelor`);
      for (const [id, pixels] of Object.entries(seen)) if (pixels < 90) wrong.push(`${where}: „${id}” abia se vede (${pixels} pixeli)`);
      for (const [eye, all] of Object.entries(blind)) for (const [id, pixels] of Object.entries(all)) if (pixels < 90) wrong.push(`${where}: „${id}” abia se vede pentru cine nu vede ${eye} (${pixels} pixeli)`);
      await p.context().close();
    }
  });
  assert.deepEqual(wrong, []);
});

test("diferențe: atinsul greșit nu costă nimic, ajutorul vine blând, iar locul găsit se marchează în amândouă pozele", async () => {
  const [level, r] = [1, roundsOf(FILES.diferente.jocuri[0].niveluri[1])[0]];
  const p = await openDifferences(SCREENS.telefon, level, r);
  const tap = (i, [x, y]) => p.locator(".dif-poza").nth(i).boundingBox().then((b) => p.mouse.click(b.x + x * b.width / 600, b.y + y * b.height / 400));
  const spots = Object.values(differenceSpots(r, FILES.diferente.tablouri[r.tablou]));
  await tap(0, [320, 30]);
  assert.equal(await p.locator(".dif-indiciu").count(), 0);
  await tap(1, [320, 30]);
  assert.equal(await p.locator(".dif-indiciu").count(), 2, "după două căutări, locul strălucește în amândouă pozele");
  assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes), 0);
  await tap(0, spots[0]);
  await tap(1, spots[0]); // găsită deja: nu se numără din nou
  await tap(1, spots[1]);
  assert.equal(await p.locator(".dif-gasit").count(), 4);
  assert.equal(await p.locator(".dif-cate .is-on").count(), 2);
  assert.equal(await p.locator(".dif-indiciu").count(), 0);
  await p.click("#game-lio");
  assert.equal(await p.locator(".dif-indiciu").count(), 2, "copilul îl întreabă pe Lio");
  await p.context().close();
});

test("diferențe: reîncărcată în mijlocul rundei, chiar și al primei, pozele rămân aceleași, cu ce s-a găsit; ultima se mai poate găsi", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openFresh(p, "diferente-1");
  const look = () => p.evaluate(() => ({ poze: [...document.querySelectorAll(".dif-tablou")].map((n) => n.innerHTML.replace(/https?:\/\/[^/]*/g, "")),
    inele: [...document.querySelectorAll(".dif-gasit")].map((n) => n.style.cssText), buline: document.querySelectorAll(".dif-cate .is-on").length }));
  const state = () => p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).more.miez);
  const find = async () => { // următoarea diferență negăsită din runda de acum
    const { stare } = await state();
    const r = roundsOf(FILES.diferente.jocuri[0].niveluri[0]).find((x) => x.tablou === stare.tablou);
    const id = stare.alese.find((x) => !stare.gasite.includes(x));
    const [x, y] = differenceSpots({ ...r, altfel: { [id]: r.altfel[id] } }, FILES.diferente.tablouri[r.tablou])[id];
    const b = await p.locator(".dif-poza").first().boundingBox();
    await p.mouse.click(b.x + x * b.width / 600, b.y + y * b.height / 400);
  };
  for (const round of [0, 1]) {
    await p.waitForFunction((n) => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).more.miez?.n === n && !document.querySelector("#area.is-new"), round);
    for (const found of [1, 2]) {
      await find();
      const before = await look();
      assert.equal(before.buline, found);
      await p.reload();
      await p.waitForSelector("#area:not(.is-new) .dif-poza");
      assert.deepEqual(await look(), before);
    }
    await find();
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n, round + 1);
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("diferențe: inelul nu atinge ce s-a găsit și stă întreg în poză, oricât de mică e poza", async () => {
  for (const size of [SCREENS["telefon mic"], [844, 390]]) for (const r of roundsOf(FILES.diferente.jocuri[0].niveluri[2])) {
    const p = await openDifferences(size, 2, r);
    const box = await p.locator(".dif-poza").first().boundingBox();
    const spots = Object.entries(differenceSpots(r, FILES.diferente.tablouri[r.tablou]));
    for (const [id, [x, y, w, h]] of spots.slice(0, -1)) {
      await p.mouse.click(box.x + x * box.width / 600, box.y + y * box.height / 400);
      const ring = await p.locator(".dif-poza >> nth=0 >> .dif-gasit").last().boundingBox();
      const [left, top, right, bottom] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2].map((v) => v * box.width / 600);
      const [a, b, c, d] = [ring.x - box.x, ring.y - box.y, ring.x + ring.width - box.x, ring.y + ring.height - box.y];
      assert.ok(Math.min(a, b, box.width - c, box.height - d) > 1.9, `${r.tablou}, ${id}: inelul iese din poză`);
      for (const [room, edge] of [[left - a, a], [top - b, b], [c - right, box.width - c], [d - bottom, box.height - d]]) {
        assert.ok(room > 11 || edge < 3, `${r.tablou}, ${id}: inelul e la ${room} px`); // 3 px sunt inelul
      }
    }
    await p.context().close();
  }
});

test("diferențe: din tastatură, cu lupa mutată din săgeți; pozele nu trădează unde sunt", async () => {
  const [level, r] = [0, roundsOf(FILES.diferente.jocuri[0].niveluri[0])[0]];
  const p = await openDifferences(SCREENS.calculator, level, r);
  assert.equal(await p.locator("#area button").count(), 2);
  await p.locator(".dif-poza").first().focus();
  let at = [300, 200];
  for (const [x, y] of Object.values(differenceSpots(r, FILES.diferente.tablouri[r.tablou]))) {
    for (const [axis, goal, back, on] of [[0, x, "ArrowLeft", "ArrowRight"], [1, y, "ArrowUp", "ArrowDown"]]) {
      while (Math.abs(goal - at[axis]) > 25) {
        await p.keyboard.press(goal < at[axis] ? back : on);
        at[axis] = Math.max(25, Math.min([575, 375][axis], at[axis] + (goal < at[axis] ? -50 : 50)));
      }
    }
    assert.match(await p.textContent(".dif-joc .lab-spune"), /^Sub lupă: /);
    await p.keyboard.press("Enter");
  }
  await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("jocuri: în mână se ia doar obiectul, fără cartonaș; lăsat în altă parte, se întoarce lin acasă", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }); // cu animațiile pornite
  const p = await context.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(e.message));
  await p.goto(`${BASE}/jocuri/#hraneste`);
  await p.waitForSelector(".food .ico");
  await p.waitForTimeout(700);
  const lioX = (await p.locator("#game-lio").boundingBox()).x;
  const food = await p.locator(".food").first().boundingBox();
  await p.mouse.move(food.x + food.width / 2, food.y + food.height / 2);
  await p.mouse.down();
  await p.mouse.move(195, 330, { steps: 8 });
  await p.waitForTimeout(400);
  const held = await p.$eval(".luat", (n) => { const s = getComputedStyle(n), r = n.querySelector(".ico").getBoundingClientRect();
    return { background: s.backgroundColor + s.backgroundImage, shadow: s.boxShadow, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  assert.equal(held.background, "rgba(0, 0, 0, 0)none", "fără cartonaș");
  assert.equal(held.shadow, "none");
  assert.ok(Math.abs(held.x - 195) < 12 && Math.abs(held.y - 330) < 12, "obiectul e sub deget");
  assert.equal(await p.$eval(".food.is-lifted > *", (n) => getComputedStyle(n).visibility), "hidden", "nu se vede de două ori");
  await p.mouse.up();
  await p.waitForFunction(() => !document.querySelector(".luat, .is-lifted"));
  // răspunsul bun: Lio mănâncă, iar locul lui pe ecran nu se schimbă
  for (let i = 0; i < 2 && !(await stepsOf(p)); i++) {
    await p.locator(".food").nth(i).click();
    await p.waitForTimeout(1300);
  }
  assert.equal(await stepsOf(p), 1);
  assert.equal(await p.locator(".luat").count(), 0);
  assert.ok(Math.abs((await p.$eval("#game-lio", (n) => n.offsetLeft)) - lioX) < 2, "Lio stă pe loc");
  assert.deepEqual(problems, []);
  await context.close();
});

test("jocuri: vârsta aleasă se ține minte, iar de pe prima pagină se ajunge la jocuri", async () => {
  const p = await page(SCREENS.telefon);
  await p.goto(`${BASE}/`);
  await p.click("text=Jocurile lui Lio");
  await p.waitForSelector(".tile");
  await p.click('.age[data-age="7-8"]');
  await p.reload();
  assert.deepEqual(await p.$$eval(".tile", (t) => t.map((x) => x.dataset.game)), TILES78);
});

test("jocuri: accesibilitate (axe, WCAG 2.1 AA)", async () => {
  const pages = ["", "jocuri/", "invata/", ...TILES.flatMap((g) => [1, 2, 3].map((n) => `jocuri/#${g.id}-${n}`)), "invata/#opuse", "invata/#en-animale", "invata/#corect"];
  await inTurn(pages, async (path) => {
    const p = await page(SCREENS.telefon);
    await p.goto(`${BASE}/${path}`);
    await p.waitForSelector(path.includes("#") ? "#area button" : ".tile, .lesson, .sticker");
    await p.addScriptTag({ path: AXE });
    const bad = await p.evaluate(async () => (await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations
      .map((v) => `${v.id}: ${v.nodes[0].target}`));
    assert.deepEqual(bad, [], path || "acasă");
    await p.context().close();
  });
});

// ---------- ieșirea, finalul, atingerile duble, vocea ----------

// Deschide direct o anumită rundă, ca după o reîncărcare a paginii.
async function openAt(p, id, round, section = "jocuri") {
  await blank(p);
  await p.evaluate(([game, n]) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id: game, round: n, mistakes: 0,
    more: { order: [[0, 1, 2], [3, 4, 5]], again: [] } })), [id, round]);
  await open(p, id, section);
}

const rightAnimal = (p) => p.evaluate(() => {
  const says = { muuu: "vacă", ham: "câine", miau: "pisică", beee: "oaie", mac: "rață", cucurigu: "cocoș", groh: "porc", oac: "broască", "bâzzz": "albină", uhu: "bufniță" };
  const sound = Object.keys(says).find((s) => document.querySelector("#ask").textContent.includes(s));
  return `.choice[aria-label="${says[sound]}"]`;
});

const inMenu = (p) => p.waitForFunction(() => !document.querySelector("#menu").hidden && !location.hash);

test("ieșirea: „Ieși” și „înapoi” duc la meniu, apoi acasă, niciodată din nou în joc", async () => {
  const p = await page(SCREENS.telefon);
  for (const [section, item] of [["jocuri", '.tile[data-game="animale"]'], ["invata", '.lesson[data-lesson="opuse"]']]) {
    await p.goto(`${BASE}/`);
    await p.click(`.door-${section}`);
    await p.waitForURL(`**/${section}/`);
    for (const leave of [() => p.dblclick("#back"), () => p.goBack()]) { // și o atingere dublă pe „Ieși” face un singur pas
      await p.click(item);
      await p.waitForSelector("#game:not([hidden]) #area button");
      await leave();
      await inMenu(p);
    }
    await p.goBack();
    await p.waitForURL(`${BASE}/`);
  }
  // deschis direct din adresă: nu există un meniu în istoric, dar „Ieși” ajunge la el și „înapoi” nu reintră în joc
  await p.goto(`${BASE}/`);
  await open(p, "animale");
  await p.click("#back");
  await inMenu(p);
  await p.goBack();
  await p.waitForURL(`${BASE}/`);
  // de pe ecranul final
  await p.goto(`${BASE}/jocuri/`);
  await p.click('.tile[data-game="animale"]');
  for (let i = 0; i < 5; i++) {
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n && document.querySelector("#area:not(.is-new) .choice") && !document.querySelector(".is-right"), i);
    await p.click(await rightAnimal(p));
  }
  await p.click("text=Alt joc");
  await inMenu(p);
  assert.deepEqual(p.problems, []);
});

test("reîncărcarea paginii nu ia jocul sau lecția de la capăt", async () => {
  const p = await page(SCREENS.telefon);
  await open(p, "animale");
  await p.click(await rightAnimal(p));
  await p.waitForFunction(() => !document.querySelector(".is-right") && document.querySelectorAll("#progress .is-on").length === 1);
  await p.reload();
  await p.waitForSelector("#area .choice");
  assert.equal(await stepsOf(p), 1);
  await p.click("#back"); // ieșit din joc: data viitoare începe din nou
  await open(p, "animale");
  assert.equal(await stepsOf(p), 0);
  await open(p, "opuse", "invata");
  await p.click(".go");
  await p.waitForSelector("#area:not(.is-new) .go");
  const ask = await p.textContent("#ask");
  await p.reload();
  await p.waitForSelector("#area .go");
  assert.equal(await p.textContent("#ask"), ask);
});

test("stelele dinaintea nivelurilor sunt ale nivelului 1: nu se pierd și nu se numără de două ori", async () => {
  const p = await page(SCREENS.telefon);
  const old = { hraneste: 3, animale: 2, forme: 1, litere: 3, numara: 2, perechi: 3, cuvinte: 1, socoteste: 2, urmeaza: 3 };
  const total = Object.values(old).reduce((a, b) => a + b);
  await blank(p);
  await p.evaluate((stars) => localStorage.setItem("iamlio-stele", JSON.stringify(stars)), old);
  const album = async () => {
    await p.goto(`${BASE}/`);
    return [Number(await p.textContent("#total")), await p.locator(".sticker.is-mine").count()];
  };
  const before = await album();
  const steps = await p.evaluate(() => Iamlio.STICKERS.map((x) => x.stars));
  const stickers = (n) => steps.filter((x) => x <= n).length;
  assert.deepEqual(before, [total, stickers(total)]);
  await p.goto(`${BASE}/jocuri/`);
  for (const g of TILES) {
    await p.click(`.age[data-age="${g.age}"]`);
    assert.deepEqual(await p.$$eval(`[data-game="${g.id}"] .nivele-mici > span`, (n) => n.map((x) => x.className)), [g.vechi ? "e-facut" : "", "", ""], g.id);
  }
  for (const id of GAMES) {
    await open(p, id); // adresa veche: cine a mai jucat își alege nivelul, toate deschise
    await p.waitForSelector(".nivel");
    assert.deepEqual(await p.$$eval(".nivel", (n) => n.map((x) => [x.querySelectorAll(".is-on").length, x.disabled])), [[old[id], false], [0, false], [0, false]], id);
  }
  // nivelul 1 jucat din nou, mai slab: rămân stelele de atunci; mai bine: cresc, sub același nume
  for (const [mistakes, stars] of [[9, 2], [0, 3]]) {
    await blank(p);
    await p.evaluate((n) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id: "animale-1", round: 4, mistakes: n, more: { runde: [0, 1, 2, 3, 4] } })), mistakes);
    await open(p, "animale-1");
    await p.click(await rightAnimal(p));
    await p.waitForSelector(".final-stars");
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem("iamlio-stele"))), { ...old, animale: stars });
  }
  // nivelul 2 are stelele lui, care se adaugă
  await blank(p);
  await open(p, "animale-2");
  await playLevel(p, "animale-2");
  const now = await p.evaluate(() => JSON.parse(localStorage.getItem("iamlio-stele")));
  assert.deepEqual({ ...now, "animale-2": 0 }, { ...old, animale: 3, "animale-2": 0 });
  assert.ok(now["animale-2"] >= 1);
  const sum = total + 1 + now["animale-2"];
  assert.deepEqual(await album(), [sum, stickers(sum)]);
  await p.context().close();
});

test("reîncărcarea păstrează chiar runda: același conținut, la fiecare nivel; ieșirea nu lasă nimic în urmă", async () => {
  await inTurn(TILES, async (g) => {
    const p = await page(SCREENS.telefon);
    for (const n of [1, 2, 3]) {
      const id = `${g.id}-${n}`;
      await open(p, id);
      await playRound(p, id);
      await p.waitForFunction(() => document.querySelector("#area:not(.is-new) button:not(:disabled):not(.is-old)") && document.querySelectorAll("#progress .is-on").length === 1);
      const kept = () => p.evaluate(() => sessionStorage.getItem("iamlio-in-joc"));
      const before = [await kept(), await p.textContent("#ask")];
      await p.reload();
      await p.waitForSelector("#area:not(.is-new) button");
      assert.equal(await stepsOf(p), 1, id);
      assert.deepEqual([await kept(), await p.textContent("#ask")], before, id);
      await p.click("#back");
      await inMenu(p);
      assert.equal(await kept(), null, id);
      assert.equal(await p.locator("#area > *, .luat").count(), 0, `${id}: jocul a lăsat ceva în urmă`);
    }
    assert.deepEqual(p.problems, [], g.id);
    await p.context().close();
  });
});

test("jocuri: într-o partidă nicio rundă nu vine de două ori, iar partida următoare aduce altele", async () => {
  await inTurn(TILES, async (g) => {
    const p = await page(SCREENS.telefon);
    for (const n of [1, 2, 3]) {
      const seen = new Set();
      for (let i = 0; i < 4; i++) {
        await openFresh(p, `${g.id}-${n}`);
        const runde = await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).more.runde);
        assert.equal(new Set(runde).size, 5, `${g.id}-${n}: ${runde}`);
        seen.add(runde.join());
      }
      if (contentOf(`${g.id}-${n}`).runde.some((r) => r.din && !r.mec && r.din.length > 2)) assert.ok(seen.size > 1, `${g.id}-${n}: mereu aceleași runde`);
    }
    await p.context().close();
  });
});

test("jocuri: Lio cere două lucruri; primul rămâne mâncat, iar indiciul îl arată pe celălalt", async () => {
  const p = await page(SCREENS.telefon);
  await openFresh(p, "hraneste-3");
  const { vrea: [one, two], apoi } = await roundNow(p, "hraneste-3");
  const food = (id) => p.locator(`.food[aria-label="${FILES.hraneste.lucruri[id][1]}"]`);
  await food(two).click(); // ordinea nu contează
  assert.equal(await stepsOf(p), 0);
  assert.ok(await food(two).isDisabled());
  assert.equal(apoi, "hraneste-apoi");
  const wrong = p.locator(`.food:not(:disabled):not([aria-label="${FILES.hraneste.lucruri[one][1]}"])`);
  for (const i of [0, 1]) await wrong.nth(i).click();
  assert.match(await food(one).getAttribute("class"), /is-hint/);
  await food(one).click();
  assert.equal(await stepsOf(p), 1);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("jocuri: două greșeli aduc indiciul, la fiecare fel de rundă cu variante, iar greșeala nu încheie runda", async () => {
  const p = await page(SCREENS.telefon);
  for (const id of ["animale-2", "forme-3", "litere-3", "numara-3", "socoteste-3", "urmeaza-3"]) {
    await openFresh(p, id);
    const r = await roundNow(p, id);
    const word = FILES[id.slice(0, -2)].lucruri?.[r.buna];
    const [a, , b] = (r.calcul || "").split(" ");
    const right = word ? word[1] : r.buna || String(r.cate && r.ce ? r.cate : a * b);
    const wrong = await p.$$eval(".choice", (n, x) => n.map((c, i) => [(c.getAttribute("aria-label") || c.textContent), i]).filter(([t]) => t !== x).map(([, i]) => i), right);
    assert.ok(wrong.length >= 2, id);
    for (const i of wrong.slice(0, 2)) await p.locator(".choice").nth(i).click();
    assert.equal(await stepsOf(p), 0, id);
    assert.equal(await p.$eval(".choice.is-hint", (n) => n.getAttribute("aria-label") || n.textContent), right, id);
    if (r.calcul) assert.equal(await p.textContent(".sum-ajutor"), Array(Number(a)).fill(b).join(" + "));
  }
  await p.context().close();
});

test("jocuri: și numai din tastatură: mâncarea, formele, perechile, cuvântul, cutia plină și toba", async () => {
  const p = await page(SCREENS.telefon);
  const press = async (locator) => { await locator.focus(); await p.keyboard.press("Enter"); };
  const won = () => p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1);
  await openFresh(p, "hraneste-3");
  for (const id of (await roundNow(p, "hraneste-3")).vrea) await press(p.locator(`.food[aria-label="${FILES.hraneste.lucruri[id][1]}"]`));
  await won();
  await openFresh(p, "forme-2");
  for (const id of (await roundNow(p, "forme-2")).piese) {
    await press(p.locator(`.piece[aria-label="${FILES.forme.lucruri[id][1]}"]`));
    await press(p.locator(`.nest[data-key="${id}"]`));
  }
  await won();
  await openFresh(p, "perechi-3");
  const cards = await p.$$eval(".card", (n) => n.map((x) => x.textContent));
  const letters = Object.fromEntries(Object.values(FILES.perechi.lucruri).filter((x) => x[2]).map(([pic, name]) => [name[0].toUpperCase(), pic]));
  for (const [i, text] of cards.entries()) if (letters[text]) {
    await press(p.locator(".card").nth(i));
    await press(p.locator(".card").nth(cards.indexOf(letters[text])));
  }
  await won();
  await openFresh(p, "cuvinte-3");
  for (const letter of (await roundNow(p, "cuvinte-3")).cuvant) await press(p.locator(".letter:not(:disabled)", { hasText: letter }).first());
  await won();
  await openFresh(p, "numara-3");
  const { cate } = await roundNow(p, "numara-3");
  await press(p.locator(".count-zece"));
  assert.equal(await p.getAttribute(".count-zece", "aria-label"), "10");
  for (let i = 0; i < cate - 10; i++) await press(p.locator(".count-item").nth(i));
  assert.equal(await p.locator(".count-item").last().getAttribute("aria-label"), String(cate));
  await press(p.locator(".choice", { hasText: String(cate) }));
  await won();
  await openFresh(p, "toba-3");
  for (const beat of (await roundNow(p, "toba-3")).ritm.replace(/-/g, "")) {
    await p.waitForFunction(() => !document.querySelector("#area .e-asteapta"));
    await press(p.locator(".ritm-toba").nth(beat === "t" ? 1 : 0));
  }
  await won();
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("jocuri: fiecare joc merge până la capăt și cu sunetul oprit", async () => {
  await inTurn(TILES, async (g) => {
    const p = await page(SCREENS["telefon mic"]);
    await p.addInitScript(() => localStorage.setItem("iamlio-sunete", "0"));
    await openFresh(p, `${g.id}-3`);
    await playLevel(p, `${g.id}-3`, { sound: false });
    await p.context().close();
  });
});

// ---------- jocurile cu cutii, umbre, puzzle, cuvinte auzite, salturi și trenul propoziției ----------

// O anumită rundă (a câta din fișier), cu fereastra ei; sunetul e pornit, dar vocile se termină imediat.
async function openRound(p, id, n) {
  await blank(p);
  await p.evaluate(([key, k]) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id: key, round: 1, mistakes: 0, more: { runde: [0, k, 0, 0, 0] } })), [id, n]);
  await open(p, id);
  return roundsOf(contentOf(id))[n];
}
const oneMore = (p) => p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 2);
const mistakesOf = (p) => p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes);
async function dragTo(p, from, to) {
  const [a, b] = [await p.locator(from).first().boundingBox(), await p.locator(to).first().boundingBox()];
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await p.mouse.down();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
}

test("curățenie: jucăria se trage în cutie, iar la nivelul 3 aceleași jucării ies din nou și regula se schimbă", async () => {
  for (const size of ["telefon mic", "telefon culcat, scund", "telefon cu bare", "tabletă"]) {
    const p = await page(SCREENS[size]);
    const r = await openRound(p, "curatenie-3", 9);
    const name = (id) => FILES.curatenie.lucruri[id][1];
    const boxOf = (boxes, id) => `.lada[data-key="${boxes.find((b) => b.ce.includes(id)).ce.join(" ")}"]`;
    const toys = r.cutii.flatMap((b) => b.ce);
    const names = () => p.$$eval(".jucarie", (n) => n.map((x) => x.getAttribute("aria-label")).sort());
    const before = await names();
    await dragTo(p, `.jucarie[aria-label="${name(toys[0])}"]`, boxOf(r.cutii, toys[0]));
    await p.mouse.up();
    await p.waitForSelector(".lada .piesa-poza");
    // două greșeli cu aceeași jucărie: cutia ei strălucește, dar jucăria rămâne jos
    const wrong = boxOf(r.cutii, r.cutii[1].ce[0]);
    for (let i = 0; i < 2; i++) { await p.click(`.jucarie[aria-label="${name(toys[1])}"]`); await p.click(wrong); }
    assert.equal(await p.locator(".lada.is-hint").getAttribute("data-key"), r.cutii[0].ce.join(" "));
    for (const id of toys.slice(1)) for (const place of [`.jucarie[aria-label="${name(id)}"]`, boxOf(r.cutii, id)]) { await p.focus(place); await p.keyboard.press("Enter"); }
    assert.deepEqual(await layoutProblems(p), [], `${size}: cutiile pline`);
    await p.waitForFunction((n) => document.querySelectorAll("#area .jucarie:not(:disabled)").length === n, toys.length);
    assert.equal(await p.textContent("#ask"), r.apoi);
    assert.deepEqual(await names(), before, "aceleași jucării");
    assert.equal(await p.locator(".lada").count(), r.altfel.length);
    assert.equal(await stepsOf(p), 1, "runda nu s-a terminat");
    assert.deepEqual(await layoutProblems(p), [], `${size}: a doua regulă`);
    for (const id of toys) { await p.click(`.jucarie[aria-label="${name(id)}"]`); await p.click(boxOf(r.altfel, id)); }
    await oneMore(p);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("umbre: umbra e chiar iconița, fără culori; numele ei nu dă răspunsul, iar la reușită prinde culoare", async () => {
  const p = await page(SCREENS.telefon);
  const dark = (selector) => p.$$eval(selector, (n) => n.map((x) => getComputedStyle(x).filter));
  await openRound(p, "umbre-1", 0);
  assert.deepEqual(await dark(".lesson-picture .ico"), ["brightness(0)"]);
  assert.equal(await p.getAttribute(".lesson-picture", "aria-hidden"), "true");
  const n = roundsOf(contentOf("umbre-3")).findIndex((r) => r.umbra === "jos");
  const r = await openRound(p, "umbre-3", n);
  assert.deepEqual(await dark(".choice > *"), Array(r.cate).fill("brightness(0)"));
  assert.deepEqual(await p.$$eval(".choice", (x) => x.map((c) => c.getAttribute("aria-label"))), Array.from({ length: r.cate }, (_, i) => `Umbra ${i + 1}`));
  const right = `.choice:has-text("${FILES.umbre.lucruri[r.buna][0]}")`;
  for (const c of await p.locator(`.choice:not(:has-text("${FILES.umbre.lucruri[r.buna][0]}"))`).all()) await c.click();
  assert.match(await p.getAttribute(right, "class"), /is-hint/);
  await p.focus(right);
  await p.keyboard.press("Enter");
  assert.deepEqual(await dark(`${right} > *`), ["none"]);
  await oneMore(p);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ordinea numerelor: „10” e scris cât „5”, iar „I” cât celelalte cuvinte", async () => {
  for (const [id, size] of [["pana10", "telefon mic"], ["pana10", "telefon mic culcat"], ["pana31", "telefon mic"], ["pana31", "telefon mic culcat"], ["pana31", "tabletă"], ["en-cumparaturi", "telefon"]]) {
    const p = await page(SCREENS[size]);
    await openAt(p, id, 1, "invata");
    const sizes = await p.evaluate((lesson) => {
      document.querySelector("#area").innerHTML = "";
      Mecanici.run({ mec: "ordine", ask: lesson.order.ask, items: lesson.order.items }, { id: `${lesson.id}-final` });
      return [...document.querySelectorAll(".order-item .opt-text, .order-loc .opt-text")].map((x) => getComputedStyle(x).fontSize);
    }, CONTENT.lectii.find((l) => l.id === id));
    assert.deepEqual(await layoutProblems(p), []);
    assert.ok(sizes.length > 5 && new Set(sizes).size === 1, `${id}, ${size}: ${[...new Set(sizes)]}`);
    await p.context().close();
  }
});

test("puzzle: piesa se trage la locul ei, după două greșeli locul bun se vede, iar poza mică se poate arăta pe tablă", async () => {
  for (const size of ["telefon mic", "telefon culcat, scund", "tabletă"]) {
    const p = await page(SCREENS[size]);
    const pictures = [];
    p.on("response", (x) => { if (x.url().includes("/stories/")) pictures.push([x.status(), new URL(x.url()).pathname]); });
    const n = roundsOf(contentOf("puzzle-3")).findIndex((r) => r.randuri === 3);
    const r = await openRound(p, "puzzle-3", n);
    assert.equal(await p.locator(".puzzle-piesa").count(), 9);
    assert.ok(pictures.length && pictures.every(([status, path]) => status === 200 && path.endsWith("-mic.webp")), `poza mică: ${pictures}`);
    assert.ok(pictures.some(([, path]) => path === `/${r.poza.replace(".webp", "-mic.webp")}`));
    const seen = () => p.$eval(".e-model", (x) => getComputedStyle(x).visibility);
    assert.equal(await seen(), "hidden");
    await p.click(".puzzle-model");
    assert.equal(await seen(), "visible");
    await p.waitForFunction(() => getComputedStyle(document.querySelector("#area .e-model")).visibility === "hidden");
    await dragTo(p, '.puzzle-piesa[data-n="4"]', '.puzzle-loc[data-n="4"]');
    await p.waitForFunction(() => { // lângă locul ei, piesa se face mai mică decât el
      const a = document.querySelector(".luat .puzzle-parte").getBoundingClientRect(), b = document.querySelector('.puzzle-loc[data-n="4"]').getBoundingClientRect();
      return a.width < b.width * 0.9;
    });
    // în mână se vede aceeași bucată de poză ca acasă
    assert.deepEqual(...await p.evaluate(() => [".luat .puzzle-parte", '.puzzle-piesa[data-n="4"] .puzzle-parte'].map((q) => {
      const s = getComputedStyle(document.querySelector(q));
      return [s.backgroundImage, s.backgroundSize, s.backgroundPosition];
    })));
    await p.mouse.up();
    await p.waitForSelector('.puzzle-loc[data-n="4"].is-full');
    for (const wrong of [1, 2]) { await p.click('.puzzle-piesa[data-n="0"]'); await p.click(`.puzzle-loc[data-n="${wrong}"]`); }
    assert.equal(await p.locator(".puzzle-loc.is-hint").getAttribute("data-n"), "0");
    for (const k of [0, 1, 2, 3, 5, 6, 7, 8]) for (const place of [`.puzzle-piesa[data-n="${k}"]`, `.puzzle-loc[data-n="${k}"]`]) { await p.focus(place); await p.keyboard.press("Enter"); }
    await oneMore(p);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("ureche: difuzorul spune cuvântul, iar cu sunetul oprit arată lucrul; rimele se aud una după alta", async () => {
  const p = await page(SCREENS["telefon mic"]);
  const word = (id) => FILES.ureche.lucruri[id];
  await openRound(p, "ureche-1", 0);
  const speaker = p.locator(".card").nth(await p.$$eval(".card", (all) => all.findIndex((c) => c.getAttribute("aria-label") === "Difuzor")));
  assert.equal((await speaker.textContent()).trim(), "🔊", "nu se vede ce e");
  await speaker.click();
  assert.equal((await speaker.textContent()).trim(), "🔊", "nici după ce a vorbit");
  await p.click(".sound-btn");
  await openRound(p, "ureche-1", 0);
  const quiet = p.locator('.card[aria-label="Difuzor"]').first();
  assert.notEqual(await quiet.locator(".card-poza").textContent(), "🔊", "fără sunet, difuzorul arată chiar lucrul");
  await p.click(".sound-btn");
  const r = await openRound(p, "ureche-2", 0);
  const shown = await p.$$eval(".card", (n) => n.map((x) => x.getAttribute("aria-label")));
  assert.equal(shown.length, 4, "pe față: fiecare cartonaș are numele lui");
  const pairs = r.legate.map((pair) => pair.map((id) => word(id)[1])).filter((pair) => shown.includes(pair[0]));
  await p.click(`.card[aria-label="${pairs[0][0]}"]`);
  await p.click(`.card[aria-label="${pairs[1][0]}"]`);
  await p.waitForFunction(() => !document.querySelector("#area .is-open"));
  assert.equal(await mistakesOf(p), 0, "o pereche nepotrivită nu e o greșeală");
  for (const pair of pairs) for (const name of pair) { await p.focus(`.card[aria-label="${name}"]`); await p.keyboard.press("Enter"); }
  assert.match(await p.textContent("#ask"), new RegExp(pairs[1].join(".+"), "i"));
  await oneMore(p);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ureche: cartonașele de pe față arată doar imaginea și numele, fără spatele cartonașului; difuzorul nu își spune cuvântul în scris", async () => {
  const p = await page(SCREENS["telefon mic"]);
  for (const game of ["ureche-1", "ureche-2", "ureche-3"]) {
    await openFresh(p, game);
    assert.equal(await p.locator(".pe-fata").count(), 1, game);
    assert.deepEqual(await p.$$eval(".card", (all) => all.map((c) => getComputedStyle(c, "::before").display).filter((d) => d !== "none")), [], game);
  }
  await openFresh(p, "ureche-1");
  const speakers = p.locator('.card[aria-label="Difuzor"]');
  assert.equal(await speakers.count(), 2);
  assert.equal((await speakers.first().textContent()).trim(), "🔊");
  await p.context().close();
});

test("salturi: Lio se trage pe piatra lui sau se atinge piatra; după două greșeli piatra bună strălucește; merge din tastatură", async () => {
  for (const size of ["telefon mic", "telefon culcat", "telefon culcat, scund", "tabletă"]) {
    const p = await page(SCREENS[size]);
    const r = await openRound(p, "salturi-2", 3); // din patru în patru, până la douăzeci
    const stone = (n) => `.salt-piatra[data-n="${n}"]`;
    const lio = () => p.$eval(".salt-lio", (n) => Number(n.parentNode.querySelector("button").dataset.n));
    assert.equal(await lio(), r.de);
    await p.click(stone(r.pas - 1));
    assert.equal(await lio(), r.de, "piatra greșită nu îl mută");
    await p.click(stone(r.pas + 1));
    assert.match(await p.getAttribute(stone(r.pas), "class"), /is-hint/);
    await dragTo(p, ".salt-lio", stone(r.pas));
    await p.mouse.up();
    assert.equal(await lio(), r.pas);
    assert.equal(await p.locator("#area .is-hint").count(), 0);
    assert.deepEqual(await layoutProblems(p), [], size);
    for (let n = 2 * r.pas; n <= r.pana; n += r.pas) { await p.focus(stone(n)); await p.keyboard.press("Enter"); }
    await oneMore(p);
    const gap = await openRound(p, "salturi-3", 0);
    await dragTo(p, `.salt-varianta:text-is("${gap.lipsa}")`, ".salt-numar.e-gol");
    await p.mouse.up();
    await oneMore(p);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

// ---------- strada ----------
const roundWith = (level, want) => roundsOf(contentOf(level)).findIndex((r) => Object.entries(want).every(([k, v]) => r[k] === v));
const crossing = {
  press: (p, ...names) => names.reduce((before, name) => before.then(() => p.click(`.strada-${name}`)), Promise.resolve()),
  looks: (p) => p.locator(".strada-pasi .e-facut").count(),
  said: (p) => p.locator("#ask").textContent(),
};
const NEXT = ".strada-joc .is-hint";
const kept = (p) => p.waitForFunction(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).round === 2); // greșelile se scriu când începe runda următoare

test("strada: nu se trece fără oprit și privit în ordine; greșeala e blândă, iar după două strălucește ce urmează", async () => {
  const p = await page(SCREENS.telefon);
  const { press, looks, said } = crossing;
  await openRound(p, "strada-2", 0);
  const at = () => p.$eval(".strada-pereche", (n) => n.style.top);
  await press(p, "mergi");
  assert.match(await said(p), /ne oprim/);
  await press(p, "stanga");
  assert.equal(await looks(p), 0);
  assert.match(await p.getAttribute(NEXT, "class"), /strada-stai/);
  await press(p, "stai");
  assert.equal(await p.locator(NEXT).count(), 0);
  const curb = await at();
  await press(p, "dreapta");
  assert.match(await said(p), /Întâi la stânga/);
  await press(p, "stanga", "stanga", "stai"); // privitul în plus și așteptatul nu sunt greșeli
  assert.equal(await looks(p), 1);
  await press(p, "mergi", "dreapta", "mergi");
  assert.match(await said(p), /Încă nu ne-am uitat bine/);
  assert.equal(await at(), curb, "la greșeală rămân pe trotuar");
  await press(p, "stanga", "mergi");
  await kept(p);
  assert.equal(await mistakesOf(p), 5, "privitul în plus și așteptatul nu se numără");
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("strada: mașina trebuie să se oprească de tot, apoi privim iar; cea care nu oprește trece prima", async () => {
  const p = await page(SCREENS.tabletă);
  const { press, looks, said } = crossing;
  await openRound(p, "strada-2", roundWith("strada-2", { vine: "dreapta", cum: "incetineste" }));
  await press(p, "stai", "stanga", "dreapta", "mergi");
  assert.match(await said(p), /Vine o mașină/);
  await press(p, "stai", "mergi");
  assert.match(await said(p), /încă se mișcă/);
  assert.equal(await p.locator(".strada-masina.e-oprita").count(), 0);
  await press(p, "stai");
  assert.equal(await p.locator(".strada-masina.e-oprita").count(), 1);
  assert.equal(await looks(p), 0);
  await press(p, "mergi", "stanga", "dreapta", "stanga", "mergi");
  await oneMore(p);
  await openRound(p, "strada-2", roundWith("strada-2", { cum: "trece" }));
  await press(p, "stai", "stanga", "dreapta", "stai");
  await p.waitForFunction(() => !document.querySelector(".strada-masina"));
  assert.equal(await looks(p), 0);
  await openRound(p, "strada-2", roundWith("strada-2", { vine: "iar" })); // apare abia la a doua privire spre stânga
  await press(p, "stai", "stanga", "dreapta");
  assert.equal(await p.locator(".strada-masina").count(), 0);
  await press(p, "stanga");
  assert.equal(await p.locator(".strada-masina.e-stanga").count(), 1);
  await press(p, "mergi");
  assert.equal(await stepsOf(p), 1);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("strada: la roșu și la verdele care clipește se așteaptă; nici la verde nu se trece fără privit; omulețul are nume", async () => {
  const p = await page(SCREENS.telefon);
  const { press, said } = crossing;
  const lamp = () => p.getAttribute(".strada-semafor", "aria-label");
  await openRound(p, "strada", roundWith("strada", { semafor: "clipeste" }));
  assert.match(await lamp(), /clipește/);
  await press(p, "stai", "mergi");
  assert.match(await said(p), /Nu mai pornim/);
  await press(p, "stai");
  assert.match(await lamp(), /roșu, care stă/);
  await press(p, "mergi");
  assert.match(await said(p), /Omulețul roșu stă/);
  await press(p, "stai");
  assert.match(await lamp(), /verde, care merge/);
  assert.match(await said(p), /tot ne uităm/);
  await press(p, "mergi");
  assert.equal(await stepsOf(p), 1);
  await press(p, "stanga", "dreapta", "stanga", "mergi");
  await kept(p);
  assert.equal(await mistakesOf(p), 3);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("strada: capcanele se rezolvă tras și atins; după minge nu se fuge", async () => {
  const p = await page(SCREENS["telefon mic"]);
  const { press, said } = crossing;
  await openRound(p, "strada-3", roundWith("strada-3", { capcana: "minge" }));
  await p.click(".strada-lucru.e-minge");
  assert.match(await said(p), /nu fugim/);
  await press(p, "stai");
  assert.equal(await p.locator(".strada-lucru.e-minge").isDisabled(), true);
  for (const trap of ["telefon", "casti"]) for (const drag of [true, false]) {
    await openRound(p, "strada-3", roundWith("strada-3", { capcana: trap }));
    await press(p, "stai", "stanga");
    assert.equal(await crossing.looks(p), 0, trap);
    const thing = `.strada-lucru.e-${trap}`;
    if (drag) {
      await dragTo(p, thing, ".strada-bunic");
      const lifted = await p.$eval(thing, (n) => { const s = getComputedStyle(n); return [s.boxShadow, s.backgroundColor, s.animationName, n.className]; });
      assert.deepEqual(lifted.slice(0, 3), ["none", "rgba(0, 0, 0, 0)", "none"], `cât e în mână, locul nu e aprins: ${lifted[3]}`);
      await p.mouse.up();
    } else await p.locator(thing).press("Enter");
    await p.waitForSelector(thing, { state: "detached" });
    await press(p, "stanga");
    assert.equal(await crossing.looks(p), 1, trap);
  }
  for (const drag of [true, false]) {
    await openRound(p, "strada-3", roundWith("strada-3", { capcana: "parcata" }));
    await press(p, "mergi");
    assert.match(await said(p), /ascunde drumul/);
    if (drag) { await dragTo(p, ".strada-pereche", ".strada-loc"); await p.mouse.up(); } else await p.click(".strada-loc");
    await p.waitForSelector(".strada-loc", { state: "detached" });
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("strada: Lio, lăsat din mână deasupra străzii, nu ajunge niciodată pe ea și nu e o reușită; lângă bunic, pe trotuar, da", async () => {
  const lesson = CONTENT.obisnuite.find((l) => l.id === "strada-mana");
  for (const [name, size] of Object.entries(SCREENS)) for (const n of [0, 1]) {
    FILES.proba = { jocuri: [{ ...FAKE, niveluri: [{ titlu: "Unu", runde: Array(5).fill(lesson.practica[n]) }] }] };
    const p = await page(size);
    const index = read("assets/jocuri/index.json");
    index.jocuri.push({ ...FAKE, niveluri: 3, fisier: "proba" });
    await p.route("**/assets/jocuri/index.json*", (r) => r.fulfill({ json: index }));
    await p.route("**/assets/jocuri/proba.json*", (r) => r.fulfill({ json: { jocuri: [{ ...FAKE, niveluri: [...FILES.proba.jocuri[0].niveluri, ...FAKE.niveluri.slice(1)] }] } }));
    await p.route("**/manifeste/joc-proba.json*", (r) => r.fulfill({ json: { invata: {} } }));
    await open(p, "proba-1");
    const board = await p.locator(".strada-tabla").boundingBox();
    const unit = board.width / 600;
    const drop = async (x, y) => { // în unitățile tablei; întoarce unde a ajuns de jos Lio, cât e în mână
      const b = await p.locator(".strada-lio").boundingBox();
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await p.mouse.down();
      await p.mouse.move(board.x + x * unit, board.y + y * unit, { steps: 6 });
      await p.waitForTimeout(250);
      const feet = await p.$eval(".luat", (g) => g.getBoundingClientRect().bottom);
      await p.mouse.up();
      return (feet - board.y) / unit;
    };
    for (const [x, y] of [[200, 300], [300, 300], [350, 300], [400, 300], [300, 240], [340, 240], [340, 390], [250, 390], [500, 350], [30, 380], [340, 100]]) {
      const at = `${name}, ${n}: ${x},${y}`;
      assert.ok(await drop(x, y) > 480, `${at}: Lio a ieșit de pe trotuar`);
      await p.waitForFunction(() => !document.querySelector(".luat"));
      assert.equal(await p.locator(".strada-lio").count(), 1, at);
      assert.equal(await p.locator("#ask").textContent(), "Întâi îi dăm mâna bunicului.", at);
      assert.equal(await stepsOf(p), 0, at);
    }
    assert.match(await p.getAttribute(".strada-lio", "class"), /is-hint/);
    await drop(250, 440);
    await p.waitForSelector(".strada-lio", { state: "detached" });
    if (n === 0) await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("strada: cine apasă iar și iar săgețile când trebuie așteptat vede strălucind palma", async () => {
  const p = await page(SCREENS.telefon);
  const { press } = crossing;
  const palm = () => p.$eval(".strada-stai", (n) => n.classList.contains("is-hint"));
  for (const color of ["rosu", "clipeste"]) {
    await openRound(p, "strada", roundWith("strada", { semafor: color }));
    await press(p, "stai", "stanga");
    assert.equal(await palm(), false, color);
    await press(p, "dreapta");
    assert.equal(await palm(), true, color);
    await press(p, "stai");
    assert.equal(await palm(), false, color);
  }
  await openRound(p, "strada-2", roundWith("strada-2", { vine: "stanga" })); // la fel când vine o mașină
  await press(p, "stai", "stanga", "stanga", "stanga");
  assert.equal(await palm(), true);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("strada: merge numai din tastatură și numai tras", async () => {
  const p = await page(SCREENS.calculator);
  await openRound(p, "strada-2", 0);
  await p.focus(".strada-stai");
  for (const key of ["ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft"]) await p.keyboard.press(key);
  assert.equal(await crossing.looks(p), 3);
  assert.match(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), /la stânga/);
  await p.keyboard.press("ArrowUp");
  await oneMore(p);
  await openRound(p, "strada-2", 1);
  const pull = async (dx, dy) => {
    const b = await p.locator(".strada-pereche").boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 5 });
    await p.mouse.up();
  };
  for (const [dx, dy] of [[0, 60], [-60, 0], [60, 0], [-60, 0], [0, -80]]) await pull(dx, dy);
  await oneMore(p);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

for (const [name, size] of Object.entries(SCREENS)) test(`strada, ${name}: fiecare variantă încape, la fiecare pas; ce se atinge are cel puțin 44 px`, async () => {
  const p = await page(size);
  for (const level of ["strada", "strada-2", "strada-3"]) for (const [n, r] of roundsOf(contentOf(level)).entries()) {
    await openRound(p, level, n);
    assert.deepEqual(await layoutProblems(p), [], `${level}, ${n}`);
    await p.click(".strada-stai");
    const thing = p.locator(".strada-lucru:not(:disabled), .strada-loc");
    if (await thing.count()) { assert.deepEqual(await layoutProblems(p), [], `${level}, ${n}, capcana`); await thing.click(); }
    for (let i = 0; i < 2 && r.semafor && !/care merge/.test(await p.getAttribute(".strada-semafor", "aria-label")); i++) await p.click(".strada-stai");
    for (const side of ["stanga", "dreapta", "stanga"]) {
      await p.click(`.strada-${side}`);
      if (await p.locator(".strada-masina:not(.e-parcata)").count()) break;
    }
    assert.equal(await p.locator(".strada-masina:not(.e-parcata)").count(), r.vine ? 1 : 0, `${level}, ${n}`);
    assert.deepEqual(await layoutProblems(p), [], `${level}, ${n}, după privit`);
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("trenul propoziției: fiecare propoziție încape întreagă pe ecran, cu toate vagoanele la locul lor", async () => {
  for (const size of ["telefon mic", "telefon culcat", "telefon culcat, scund", "telefon cu bare"]) {
    const p = await page(SCREENS[size]);
    for (const level of [1, 2, 3]) for (const [n, r] of roundsOf(contentOf(`trenul-frazei-${level}`)).entries()) {
      await openRound(p, `trenul-frazei-${level}`, n);
      const words = [...r.fraza.slice(0, -1).split(" "), ...(r.finaluri ? [r.fraza.slice(-1)] : [])];
      for (const word of words.slice(0, -1)) await p.click(`.tren-vagon[data-cuvant="${word}"]:not(:disabled)`);
      assert.deepEqual(await layoutProblems(p), [], `${size}: ${r.fraza}`);
      assert.equal(await stepsOf(p), 1);
      // propoziția gata rămâne pe ecran cât e măsurată: pe o mașină lentă, jocul trecea între timp la runda următoare
      await p.evaluate(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...rest) => later(f, ms >= 500 ? ms + 10000 : ms, ...rest); });
      await p.click(`.tren-vagon[data-cuvant="${words.at(-1)}"]`);
      assert.equal(await p.$$eval(".tren-loc", (x) => x.map((y) => y.textContent).join(" ").replace(/ ([.?!])$/, "$1")), r.fraza);
      assert.deepEqual(await layoutProblems(p), [], `${size}: ${r.fraza}`);
    }
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("trenul propoziției: vagonul greșit se întoarce, indiciul îl arată pe cel bun, iar altă ordine corectă se primește", async () => {
  const p = await page(SCREENS.telefon);
  const file = structuredClone(FILES["trenul-frazei"]);
  file.jocuri[0].niveluri[0].runde[0] = { mec: "tren", say: "tren-ordine", fraza: "Azi Mia desenează acasă.", altele: ["Azi desenează Mia acasă."], gata: "Azi Mia desenează acasă. Bravo!" };
  await p.route("**/assets/jocuri/trenul-frazei.json*", (x) => x.fulfill({ json: file }));
  await openFresh(p, "trenul-frazei-1");
  const wagon = (w) => `.tren-vagon[data-cuvant="${w}"]`;
  await p.click(wagon("acasă"));
  await p.click(wagon("Mia"));
  assert.match(await p.getAttribute(wagon("Azi"), "class"), /is-hint/);
  assert.equal(await p.locator(".tren-loc.is-full").count(), 0);
  await dragTo(p, wagon("acasă"), '.tren-loc[data-loc="3"]'); // și un cuvânt din mijloc se poate pune direct la locul lui
  await p.mouse.up();
  await p.waitForSelector('.tren-loc[data-loc="3"].is-full');
  for (const w of ["Azi", "desenează", "Mia"]) { await p.focus(wagon(w)); await p.keyboard.press("Enter"); }
  assert.match(await p.textContent("#ask"), /^(?!.*Azi Mia)/, "lauda nu spune altă ordine decât cea de pe ecran");
  await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1);
  const sign = await openRound(p, "trenul-frazei-3", 0);
  for (const w of sign.fraza.slice(0, -1).split(" ")) await p.click(wagon(w));
  await p.click(wagon("!"));
  assert.equal(await stepsOf(p), 1, "semnul greșit nu termină propoziția");
  await p.click(wagon("?"));
  await oneMore(p);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("o atingere dublă pe „Am înțeles” nu sare peste o explicație și nu alege un răspuns", async () => {
  const p = await page(SCREENS.telefon, false);
  await p.goto(`${BASE}/invata/#opuse`);
  await p.waitForSelector("#area:not(.is-new) .go");
  const step = () => p.getAttribute("#progress", "aria-label");
  const go = await p.locator(".go").boundingBox();
  const twice = async () => {
    for (let i = 0; i < 2; i++) {
      await p.mouse.click(go.x + go.width / 2, go.y + go.height / 2);
      if (!i) await p.waitForTimeout(60);
    }
  };
  for (const n of [1, 2, 3]) {
    await p.waitForSelector("#area:not(.is-new) .go");
    await twice();
    assert.match(await step(), new RegExp(`^Pasul ${n} `));
  }
  await p.waitForSelector("#area:not(.is-new) .choice");
  assert.equal(await p.locator(".choice:disabled, .choice.is-right").count(), 0, "a doua atingere nu a răspuns la întrebare");
});

for (const [name, size] of Object.entries(SCREENS)) {
  test(`final, ${name}: stele mari, pe mijloc, iar Lio sare de două ori fără să le acopere`, async () => {
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] } }); // cu animații
    const p = await context.newPage();
    await openAt(p, "animale", 4);
    await p.evaluate(() => localStorage.setItem("iamlio-stele", '{"animale":3}')); // fără abțibild: se vede Lio
    await p.click(await rightAnimal(p));
    await p.waitForSelector(".final-stars", { timeout: 20000 });
    const seen = await p.evaluate(async () => {
      const lio = document.querySelector(".final-lio img");
      const stars = [...document.querySelectorAll(".final-stars > span")];
      const result = { times: getComputedStyle(lio).animationIterationCount, over: 0 };
      for (const end = performance.now() + 4500; performance.now() < end;) {
        const bottom = Math.max(...stars.map((s) => s.getBoundingClientRect().bottom));
        result.over = Math.max(result.over, bottom - lio.getBoundingClientRect().top);
        await new Promise(requestAnimationFrame);
      }
      const boxes = stars.map((s) => s.getBoundingClientRect());
      const area = document.querySelector("#area").getBoundingClientRect();
      result.size = Math.min(...boxes.map((b) => b.width));
      result.off = Math.abs((boxes[0].left + boxes[2].right) / 2 - (area.left + area.right) / 2);
      result.outside = Math.max(...boxes.map((b) => b.right)) > innerWidth || Math.min(...boxes.map((b) => b.top)) < 0;
      return result;
    });
    assert.equal(seen.times, "2");
    assert.ok(seen.over <= 0, `Lio acoperă stelele cu ${seen.over}px`);
    assert.ok(seen.size >= 56, `stelele au doar ${seen.size}px`);
    assert.ok(seen.off < 2 && !seen.outside);
    await context.close();
  });
}

test("vocea: după o greșeală se repetă întrebarea; în liniște, Lio o mai spune de cel mult două ori", async () => {
  const p = await page(SCREENS.telefon);
  await open(p, "animale");
  const said = () => p.evaluate(() => window.spoken.map((s) => s.match(/([^/]+)\.mp3/)[1]));
  await p.waitForFunction(() => /cine-\w+\.mp3/.test(window.spoken[window.spoken.length - 1])); // întâi, numele jocului
  const question = (await said()).pop();
  // de la atingere încolo: pe un browser lent, Lio poate repeta întrebarea chiar înainte de ea
  await p.evaluate((wrong) => { window.spoken.splice(0, window.spoken.length - 1); document.querySelector(wrong).click(); }, `.choice:not(${(await rightAnimal(p)).slice(7)})`);
  await p.waitForFunction(() => window.spoken.length >= 3);
  const after = await said();
  assert.match(after[1], /^incearca-/);
  assert.equal(after[2], question);
  await p.waitForFunction(() => window.spoken.length >= 5); // pauzele sunt de zece ori mai scurte în teste
  await p.waitForTimeout(3000);
  assert.deepEqual((await said()).slice(3), [question, question]);
  await p.click("#ask"); // și balonul se poate atinge
  assert.equal((await said()).pop(), question);
});

test("vocea: la întoarcerea din fundal, jocul continuă imediat", async () => {
  const p = await page(SCREENS.telefon, false);
  await p.addInitScript(() => {
    window.starts = 0;
    HTMLMediaElement.prototype.play = function () { window.starts++; window.voice = this; return Promise.resolve(); }; // o replică lungă
    window.away = (hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
  });
  await open(p, "animale");
  await p.click(await rightAnimal(p));
  const starts = await p.evaluate(() => { window.away(true); return window.starts; });
  await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => window.starts), starts, "cât pagina e ascunsă nu se aude nimic");
  assert.equal(await p.evaluate(() => { window.away(false); return window.starts; }), starts + 1, "replica întreruptă continuă");
  await p.evaluate(() => window.voice.onended());
  await p.waitForFunction(() => !document.querySelector(".is-right"), null, { timeout: 5000 });
});

test("sunetul se poate opri și din joc: același buton, mutat în bară", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await open(p, "numara");
  await p.click(".game-bar .sound-btn");
  assert.equal(await p.locator(".sound-btn").count(), 1);
  await p.click("#back");
  await p.waitForSelector('#menu .sound-btn[aria-pressed="false"]');
});

test("ordinea numerelor: locurile goale nu arată cifre, dar se pot citi", async () => {
  const p = await page(SCREENS.telefon);
  await openAt(p, "adunare", 12, "invata"); // ultimul pas al lecției
  const slots = () => p.$$eval(".order-slot", (s) => s.map((x) => [x.innerText.trim(), x.getAttribute("aria-label")]));
  assert.deepEqual(await slots(), [["", "Locul 1"], ["", "Locul 2"], ["", "Locul 3"], ["", "Locul 4"]]);
  await p.click('.order-item[data-item="2"]');
  await p.waitForSelector(".order-slot.is-full");
  assert.deepEqual((await slots()).slice(0, 2), [["2", null], ["", "Locul 2"]], "locul umplut se citește după număr");
});

test("ce urmează: se văd destule piese ca șirul să aibă un singur răspuns", async () => {
  const p = await page(SCREENS.telefon);
  for (const round of [0, 1, 2, 3, 4]) for (let i = 0; i < 4; i++) {
    await openAt(p, "urmeaza", round);
    assert.equal(await p.locator(".sequence .cell:not(.gap)").count(), 5, `runda ${round + 1}`);
  }
});

test("cuvintele legate cu cratimă rămân pe același rând, iar textul nu se schimbă", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openAt(p, "adunare", 0, "invata");
  const lines = CONTENT;
  const texts = JSON.stringify(lines).match(/"(teach|ask)":"[^"]*[a-zăâîșț]-[a-zăâîșț][^"]*"/gi).map((x) => JSON.parse(`{${x}}`)).map((x) => x.teach || x.ask);
  assert.ok(texts.length > 5);
  for (const text of texts) {
    const seen = await p.evaluate((t) => {
      const ask = document.querySelector("#ask");
      Joaca.show("", t);
      return { text: ask.textContent, rows: [...ask.querySelectorAll(".legat")].map((x) => x.getClientRects().length), 
        wide: Math.max(...[...ask.querySelectorAll(".legat")].map((x) => x.getBoundingClientRect().right)) - ask.getBoundingClientRect().right + parseFloat(getComputedStyle(ask).paddingRight) };
    }, text);
    assert.equal(seen.text, text);
    assert.ok(seen.rows.length && seen.rows.every((n) => n === 1), text);
    assert.ok(seen.wide < 1, `textul iese din balon: ${text}`);
  }
});

for (const width of [320, 390, 601, 640, 667, 740, 844]) {
  test(`meniul la ${width} px: „I am Lio” pe un singur rând, nimic suprapus sau tăiat`, async () => {
    const p = await page([width, width < 500 ? 664 : 375]);
    for (const path of ["jocuri/", "invata/", "povesti/"]) {
      await p.goto(`${BASE}/${path}`);
      await p.waitForSelector("#sunete .sound-btn");
      assert.deepEqual(await p.evaluate(() => {
        const found = [];
        const name = document.querySelector(".brand span");
        if (name.offsetHeight > 1.8 * parseFloat(getComputedStyle(name).fontSize)) found.push("numele e pe două rânduri");
        const boxes = [...document.querySelectorAll(".brand, .site-nav a, #sunete .sound-btn")].map((e) => [e.textContent.trim() || e.className, e.getBoundingClientRect()]);
        boxes.forEach(([a, r], i) => {
          if (r.left < 0 || r.right > innerWidth) found.push(`iese: ${a}`);
          for (const [b, q] of boxes.slice(i + 1)) if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) found.push(`${a} peste ${b}`);
        });
        return found;
      }), [], path);
    }
  });
}

test("culori și forme: nicio piesă nu stă chiar sub locul ei", async () => {
  const p = await page(SCREENS.telefon);
  for (let i = 0; i < 20; i++) {
    await openAt(p, `forme-${1 + i % 2}`, i % 5);
    const [homes, pieces] = await p.evaluate(() => [[...document.querySelectorAll(".nest")].map((n) => n.getAttribute("aria-label").replace("Locul pentru ", "")),
      [...document.querySelectorAll(".piece")].map((n) => n.getAttribute("aria-label"))]);
    assert.ok(homes.every((h, n) => h !== pieces[n]), `${homes} / ${pieces}`);
  }
});

// ---------- lecțiile ----------

const CONTENT = readContent(BUILT); // lecțiile cu silabe (cele cu „ecrane”) sunt jucate în silabe.test.mjs

// Cel mai scurt șir de comenzi pentru un ecran „labirint”, socotit separat de codul paginii. „pasi”: 0–3 = sus, dreapta, jos,
// stânga pe hartă; altfel „stanga”/„dreapta” = se întoarce pe loc spre partea LUI, „inainte” = un pătrat.
function mazeWay({ harta, cum, spre = "sus", aduna = "" }) {
  const wanted = aduna.toLowerCase();
  const at = (x, y) => harta[y]?.[x] ?? "#";
  const y0 = harta.findIndex((row) => row.includes("S"));
  const queue = [[harta[y0].indexOf("S"), y0, { sus: [0, -1], dreapta: [1, 0], jos: [0, 1], stanga: [-1, 0] }[spre], [], 0]];
  const seen = new Set();
  for (const [x, y, [dx, dy], path, had] of queue) {
    const got = had + (had < wanted.length && at(x, y) === wanted[had] ? 1 : 0); // literele strânse, în ordine
    if (at(x, y) === "T") return path;
    if (seen.has(`${x},${y},${dx},${dy},${got}`)) continue;
    seen.add(`${x},${y},${dx},${dy},${got}`);
    const open = (c) => c === "T" ? got === wanted.length : /[.Sa-z]/.test(c);
    const go = (d, name) => { if (open(at(x + d[0], y + d[1]))) queue.push([x + d[0], y + d[1], d, [...path, name], got]); };
    if (cum === "pasi") [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach((d, i) => go(d, i));
    else { // y crește în jos: la dreapta lui, (dx, dy) devine (-dy, dx)
      go([dx, dy], "inainte");
      queue.push([x, y, [-dy, dx], [...path, "dreapta"], got], [x, y, [dy, -dx], [...path, "stanga"], got]);
    }
  }
}

// Difuzorul din colțul balonului („ascultă din nou”) e întreg pe ecran.
const speakerFits = (p) => p.evaluate(() => {
  const ask = document.querySelector("#ask");
  return ask.getBoundingClientRect().bottom - Math.min(0, parseFloat(getComputedStyle(ask, "::after").bottom)) <= innerHeight + 1;
});

// Parcurge o lecție întreagă; `mistakes`: greșește o dată la prima întrebare. Întoarce câte ecrane au fost.
async function playLesson(p, lesson, mistakes) {
  await open(p, lesson.id, "invata");
  let steps = 0;
  for (; steps < 25; steps++) {
    await p.waitForSelector("#area .final-actions, #area:not(.is-new):not(:has(.is-right)) button:not(:disabled):not(.is-old)");
    if (await p.locator(".final-actions").count()) break;
    assert.deepEqual(await layoutProblems(p), [], `${lesson.id}, ecranul ${steps + 1}`);
    assert.ok(await speakerFits(p), `${lesson.id}, ecranul ${steps + 1}: difuzorul balonului e tăiat`);
    // CAPTURI_LECTII=<folder>: fiecare ecran al fiecărei lecții, pentru cine le privește înainte de publicare
    const shot = async (part) => process.env.CAPTURI_LECTII && p.screenshot({ path: join(process.env.CAPTURI_LECTII, `${lesson.id}-${String(steps + 1).padStart(2, "0")}${part}.jpg`), type: "jpeg", quality: 80 });
    await shot("");
    if (await p.locator(".citeste-joc").count()) { // ecranul are două părți: vagoanele sau „Am spus!”, apoi variantele
      for (const b of await p.locator(".tren-vagon, .citeste-gata").all()) await b.click();
      await p.waitForSelector(".choice, .citeste-gata");
      await settled(p);
      assert.deepEqual(await layoutProblems(p), [], `${lesson.id}, ecranul ${steps + 1}, după citit`);
      await shot("b");
    }
    await p.evaluate(async ({ content, wrong, solver, street }) => {
      const way = new Function(`return ${solver}`)();
      const all = (s) => [...document.querySelectorAll(`#area ${s}`)];
      const ask = document.querySelector("#ask").textContent;
      all("button").forEach((b) => b.classList.add("is-old")); // ecranul următor are butoane noi
      const label = (n) => n.querySelector("[data-ceas]")?.dataset.ceas ?? n.querySelector("[data-bani]")?.dataset.bani ?? n.textContent.trim(); // un ceas: ora pe care o arată
      const flat = (o) => o.replace(/^@\w+ /, "").replace(/ /g, "");
      const go = document.querySelector("#area .go");
      if (go) return go.click();
      // ecranele cu mecanică: scrisul din atingeri, punct cu punct; acul mare mutat din butoane
      for (let dot, i = 0; (dot = document.querySelector("#area .urma-punct")); i++) {
        if (i > 80) throw new Error("scrisul nu se termină");
        dot.click();
      }
      if (all(".mec-urma").length) return;
      if (all(".ceas-joc").length) {
        const { ora } = content.practica.find((s) => ask.startsWith(s.say));
        for (let i = 0; i < 12 && label(document.querySelector(".ceas-cadran")) !== ora; i++) all(".ceas-pas")[1].click();
        return document.querySelector(".ceas-gata").click();
      }
      const screen = (content.practica || []).find((s) => s.say === ask || s.en && ask === `${s.say} „${s.en}”`);
      if (all(".scena-loc").length) return document.querySelector(`#area [data-loc="${screen.loc}"]`).click();
      if (all(".mec-labirint").length) {
        for (const c of way(screen)) document.querySelector(`#area [data-comanda="${c}"]`).click();
        return document.querySelector("#area .lab-porneste")?.click();
      }
      const pause = (ms) => new Promise((r) => setTimeout(r, ms));
      if (screen?.mec === "ritm") { // bătaia prietenului se așteaptă
        const beats = screen.ritm.replace(/-/g, "");
        if (screen.prieten) all(".ritm-toba")[0].click();
        for (const [i, beat] of [...beats].entries()) {
          if (beat === ".") continue;
          for (let k = 0; k < 400 && all(".ritm-semn.is-done:not(.e-pauza)").length < i; k++) await pause(100);
          all(".ritm-toba")[beat === "t" && all(".ritm-toba").length > 1 ? 1 : 0].click();
        }
        return;
      }
      if (screen?.mec === "sufla") return all(".sufla-desen")[0].click();
      if (screen?.mec === "degete") {
        const up = () => all('.deget-buton[aria-pressed="true"]').length;
        while (up() < screen.tinta) all('.deget-buton[aria-pressed="false"]')[0].click();
        while (up() > screen.tinta) all('.deget-buton[aria-pressed="true"]')[0].click();
        return all(".mec-gata")[0].click();
      }
      if (screen?.mec === "piata") {
        const price = screen.marfa.reduce((sum, [, lei]) => sum + lei, 0);
        let left = screen.platit ? screen.platit - price : price;
        for (const value of [...screen.bani].reverse()) for (; left >= value; left -= value) all(`.piata-portofel [data-lei="${value}"]`)[0].click();
        all(".mec-gata")[0].click();
        return all("button").forEach((b) => b.classList.add("is-old")); // și bancnotele de pe tejghea sunt ale ecranului acesta
      }
      if (screen?.mec === "strada") return new Function(`return ${street}`)()();
      if (screen?.mec === "salturi") {
        for (const n of screen.lipsa === undefined ? all(".salt-piatra").map((b) => Number(b.dataset.n)).filter((n) => n > screen.de && !((n - screen.de) % screen.pas)) : []) document.querySelector(`#area [data-n="${n}"]`).click();
        return all(".salt-varianta").find((b) => b.textContent === String(screen.lipsa))?.click();
      }
      if (screen?.mec === "citeste") return (all(".choice").find((b) => screen.variante[0].endsWith(b.getAttribute("aria-label") ?? label(b))) || all(".citeste-gata")[0]).click();
      if (screen?.mec === "tren") {
        for (const w of [...screen.fraza.slice(0, -1).split(" "), ...(screen.finaluri ? [screen.fraza.slice(-1)] : [])]) all(".tren-vagon:not(:disabled)").find((b) => b.dataset.cuvant === w).click();
        return;
      }
      if (screen?.mec === "cantar") return all(".cantar-taler").find((b) => b.getAttribute("aria-label") === screen.greu[1]).click();
      if (screen?.mec === "perechi") { // indicatorul, apoi înțelesul lui
        const card = (name) => all(".card").find((b) => b.getAttribute("aria-label") === name);
        return screen.intelesuri.forEach(([, meaning, look]) => { card(look).click(); card(meaning).click(); });
      }
      if (screen?.mec === "taie") {
        while (all(".taie-turta").length) all(".taie-turta")[0].click();
        for (let i = 0; i < screen.parti; i++) all(".taie-prieten")[i % screen.prieteni.length].click();
        return;
      }
      if (all(".bin").length) {
        for (let i = content.sort.groups.flatMap((g) => g.items).length; i > 0; i--) {
          const item = label(document.querySelector(".piece-big"));
          const side = content.sort.groups.findIndex((g) => g.items.some((x) => flat(x) === item.replace(/ /g, "")));
          all(".bin")[side].click();
        }
        // în coș rămân imaginile, și cele desenate („@medicamente sirop”), nu cuvintele lor
        for (const x of content.sort.groups.flatMap((g) => g.items).filter((i) => i.startsWith("@"))) {
          const word = x.split(" ").slice(1).join(" ");
          if (word && all(".bin-items > span").some((n) => n.textContent === word)) throw new Error(`„${word}” e scris în coș, nu desenat`);
        }
        return;
      }
      if (all(".order-item").length) {
        content.order.items.forEach((x) => all(".order-item").find((b) => b.dataset.item === x).click());
        return;
      }
      const read = (content.practica || []).find((s) => s.variante && s.say === ask);
      if (read) return all(".choice").find((b) => label(b).replace(/ /g, "") === flat(read.variante[0])).click();
      const same = (f) => f.options.map(flat).sort().join() === all(".choice").map((b) => label(b).replace(/ /g, "")).sort().join();
      const fact = (content.facts || []).find((f) => f.ask === ask && same(f)); // aceeași întrebare poate veni de două ori, cu alte variante
      const word = (content.words || []).find((w) => ask.includes(`„${w.scris || w.en}”`) || ask.includes(`„${w.ro}”`));
      const right = fact ? flat(fact.options[0]) : null;
      // „ki_i” își păstrează locul gol: „_” micșorează doar o imagine
      const pic = fact?.askPic;
      if (pic && !/[@|~]/.test(pic) && document.querySelector(".lesson-picture").textContent !== pic.replace(/_(?=\p{Extended_Pictographic})/gu, "")) throw new Error(`imaginea arată altceva decât „${pic}”`);
      const isRight = (b) => fact ? label(b).replace(/ /g, "") === right : word.pic[0] === "@" && !label(b) ? b.innerHTML.includes(`/${word.pic.slice(1)}.webp`) : [flat(word.scris || word.en), flat(word.pic)].includes(label(b).replace(/ /g, ""));
      if (wrong) all(".choice").find((b) => !isRight(b)).click();
      all(".choice").find(isRight).click();
    }, { content: lesson, wrong: mistakes && steps === 3, solver: mazeWay.toString(), street: crossStreet.toString() });
  }
  await p.waitForSelector(".final-actions");
  assert.deepEqual(await layoutProblems(p), [], `${lesson.id}, final`);
  assert.deepEqual(p.problems, [], lesson.id);
  for (const src of await p.evaluate(() => window.spoken)) {
    assert.ok(existsSync(join(BUILT, decodeURIComponent(new URL(src).pathname))), src);
  }
  return steps;
}

// LECTII: la publicare, ecranele se împart pe trei mașini (1, 2, 3; 0 = niciunul aici); fără ea, toate
const PLAYED = Object.entries(SCREENS).filter((_, i) => !process.env.LECTII || i % 3 + 1 === Number(process.env.LECTII));
for (const [name, size] of PLAYED) {
  test(`lecții, ${name}: toate se termină și încap pe ecran`, { timeout: 780000 }, async () => {
    // DOAR=id,id: numai lecțiile la care se lucrează (la publicare nu e pusă niciodată)
    const queue = CONTENT.obisnuite.filter((l) => !process.env.DOAR || process.env.DOAR.split(",").includes(l.id));
    const failed = []; // toate greșelile dintr-o dată, cu numele lecției
    await Promise.all(Array.from({ length: 10 }, async () => {
      for (let lesson = queue.shift(); lesson; lesson = queue.shift()) {
        const p = await page(size);
        const challenge = (lesson.sort || lesson.order ? 1 : 0) + (lesson.practica || []).length;
        try {
          assert.equal(await playLesson(p, lesson, false), 2 * (lesson.facts || lesson.words).length + challenge, lesson.id);
          assert.equal(await p.locator(".final-stars .is-on").count(), 3, lesson.id);
        } catch (e) {
          const ask = await p.textContent("#ask").catch(() => "");
          failed.push(`${lesson.id} („${ask}”): ${e.message.slice(0, 500)}`);
        }
        await p.context().close();
      }
    }));
    assert.deepEqual(failed, []);
  });
}

test("lecțiile de siguranță: „Faceți lecția împreună” la final, cu numerele scrise, nu de apăsat", async () => {
  const safe = CONTENT.lectii.filter((l) => l.parinti);
  assert.deepEqual(safe.map((l) => l.id).sort(), ["capcane-strada", "corpul-meu", "ecrane", "foc-cutremur", "ma-pierd", "semafor", "strada-mana", "sun-112", "trecere"]);
  for (const [id, size] of [["corpul-meu", SCREENS["telefon mic"]], ["sun-112", SCREENS["telefon mic culcat"]]]) {
    const p = await page(size);
    await playLesson(p, CONTENT.lectii.find((l) => l.id === id), false);
    if (process.env.CAPTURI_LECTII) await p.screenshot({ path: join(process.env.CAPTURI_LECTII, `${id}-final.jpg`), type: "jpeg" });
    await p.click(".buton-parinti");
    if (process.env.CAPTURI_LECTII) await p.screenshot({ path: join(process.env.CAPTURI_LECTII, `${id}-parinti.jpg`), type: "jpeg" });
    const { vorbiti, numere } = CONTENT.lectii.find((l) => l.id === id).parinti;
    const text = (await p.textContent(".pentru-parinti")).replace("116 111", "116111");
    for (const part of ["Faceți lecția împreună", ...vorbiti, ...numere]) assert.ok(text.includes(part), part);
    assert.ok(!text.includes("undefined"));
    assert.equal(await p.locator("a[href^='tel:']").count(), 0);
    assert.ok(await p.evaluate(() => { const s = document.querySelector(".pentru-parinti"); s.scrollTop = 9999; const r = s.querySelector("ul:last-of-type").getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && s.scrollWidth <= s.clientWidth; }));
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => document.querySelector(".pentru-parinti").contains(document.activeElement)));
    await p.keyboard.press("Escape");
    assert.ok(await p.evaluate(() => document.activeElement.classList.contains("buton-parinti")));
    await p.context().close();
  }
});

test("lecții: ce a greșit copilul se explică din nou și se mai întreabă o dată", async () => {
  const lesson = CONTENT.lectii.find((l) => l.id === "ferma");
  const p = await page(SCREENS.telefon);
  assert.equal(await playLesson(p, lesson, true), 14);
  // cu ecrane „practica”, întrebarea repetată vine tot înaintea lor
  assert.equal(await playLesson(p, CONTENT.lectii.find((l) => l.id === "ceas-jumatate"), true), 17);
});

// ---------- mecanicile: scrisul cu degetul și acele ceasului ----------

// Deschide direct al n-lea ecran „practica” al unei lecții, ca după o reîncărcare a paginii.
async function openPractice(p, id, n) {
  await openAt(p, id, 12 + n - 1, "invata");
  await settled(p);
}

// Ecranul s-a așezat: fonturile au venit, animația de intrare s-a terminat și panoul nu se mai mută (altfel locurile măsurate nu mai sunt sub deget).
const settled = (p) => p.evaluate(async () => {
  await document.fonts.ready;
  const place = () => { const r = document.querySelector("#area > *").getBoundingClientRect(); return [r.x, r.y, r.width, r.height].join(); };
  for (let same = 0, last = ""; same < 5;) {
    await new Promise(requestAnimationFrame);
    const now = place();
    same = now === last ? same + 1 : 0;
    last = now;
  }
});

const barOf = (p) => p.getAttribute("#progress", "aria-label");

// Ecranul s-a terminat: bara a înaintat (următorul apare imediat după aceea).
const stepAfter = (p, before) => p.waitForFunction((old) => document.querySelector("#progress").getAttribute("aria-label") !== old, before, { timeout: 5000 });

// Drumul unei trăsături (a `stroke`-a), în pixeli pe ecran, din doi în doi; shake: cât tremură degetul, în pixeli.
const pathOf = (p, stroke, shake = 0) => p.evaluate(([i, wobble]) => {
  const path = document.querySelectorAll(".urma-drum path")[i];
  const m = path.getScreenCTM();
  return Array.from({ length: 60 }, (_, k) => {
    const q = path.getPointAtLength(path.getTotalLength() * k / 59).matrixTransform(m);
    return [q.x + wobble * Math.sin(k * 1.7), q.y + wobble * Math.cos(k * 2.3)];
  });
}, [stroke, shake]);

// Cât din trăsătura i e colorat (0–1).
const filled = (p, i) => p.evaluate((n) => {
  const s = document.querySelectorAll(".urma-umplut path")[n];
  if (s.style.visibility === "hidden") return 0;
  return s.style.strokeDasharray === "none" ? 1 : parseFloat(s.style.strokeDasharray) / s.getTotalLength();
}, i);

async function drag(p, points) {
  await p.mouse.move(...points[0]);
  await p.mouse.down();
  for (const point of points.slice(1)) await p.mouse.move(...point);
  await p.mouse.up();
}

test("urmă: litera se scrie cu un deget tremurat, ridicat la mijloc și pus la loc", async () => {
  const p = await page(SCREENS.telefon);
  await openPractice(p, "litere-1", 1);
  const before = await barOf(p);
  const first = await pathOf(p, 0, 9);
  await drag(p, first.slice().reverse()); // de jos în sus: nu ăsta e sensul
  assert.ok(await filled(p, 0) < 0.3, "invers nu se umple");
  assert.equal(await p.locator("#area .is-wrong").count(), 0, "fără reproș");
  await drag(p, first.slice(0, 30));
  const half = await filled(p, 0);
  assert.ok(half > 0.35 && half < 0.65, `jumătate de linie: ${half}`);
  await drag(p, [[5, 300], [30, 320], [60, 300]]); // o zgârietură în altă parte nu strică nimic
  assert.equal(await filled(p, 0), half);
  await drag(p, first.slice(27)); // de unde a rămas
  assert.equal(await filled(p, 0), 1);
  for (const i of [1, 2]) await drag(p, await pathOf(p, i, 9));
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("urmă: fiecare semn din lecții se poate scrie dintr-o mișcare iute pe fiecare trăsătură, și două câte două", async () => {
  for (const size of ["telefon mic", "calculator"]) { // pe rând: în Firefox, paginile au un singur mouse și își iau una alteia trasul
    for (const lesson of CONTENT.obisnuite) for (const [i, screen] of (lesson.practica || []).entries()) {
      if (screen.mec !== "urma") continue;
      const p = await page(SCREENS[size]); // pagină nouă: după zeci de deschideri la rând, WebKit-ul de test cade
      await openPractice(p, lesson.id, i + 1);
      const before = await barOf(p);
      const count = await p.locator(".urma-drum path").count();
      for (let k = 0; k < count; k++) {
        assert.ok(await filled(p, k) < 0.2, `${screen.semn}, linia ${k + 1}: încă nescrisă`); // la L, colțul e al amândurora
        await drag(p, (await pathOf(p, k, 4)).filter((_, n) => n % 3 === 0 || n === 59)); // un deget iute lasă puncte rare
        if (k < count - 1) { // Firefox duce mișcările mouse-ului în pagină cu puțină întârziere
          for (let i = 0; i < 20 && await filled(p, k) < 1; i++) await p.waitForTimeout(50);
          assert.equal(await filled(p, k), 1, `${size}: ${screen.semn}, linia ${k + 1}`);
        }
      }
      await stepAfter(p, before).catch(() => assert.fail(`${size}: ${screen.semn} nu s-a terminat`));
      assert.deepEqual(p.problems, []);
      await p.context().close();
    }
  }
});

test("urmă: mâzgăleala nu scrie litera, oricât de deasă, dar un deget care tremură mult o termină", async () => {
  const p = await page(SCREENS.telefon);
  const all = CONTENT.obisnuite.flatMap((l) => (l.practica || []).map((s, i) => [s.semn, l.id, i + 1]));
  for (const sign of "ILSCȘ") {
    const [, id, n] = all.find(([s]) => s === sign);
    // zigzag dintr-o singură mișcare peste tot panoul, cu rânduri rare și dese, pornit din stânga sau din dreapta
    for (const rows of [6, 9, 13, 20, 32, 50]) for (const side of [0, 1]) {
      await openPractice(p, id, n);
      const before = await barOf(p);
      await p.evaluate(({ rows, side }) => { // trimis din pagină: sute de mișcări, una câte una, ar dura minute întregi
        const panel = document.querySelector(".mec-urma"), b = panel.getBoundingClientRect(), last = rows * 8;
        for (let k = 0; k <= last; k++) {
          const [row, part] = [Math.floor(k / 8), (k % 8) / 8];
          const x = b.x + 8 + (b.width - 16) * ((row + side) % 2 ? 1 - part : part), y = b.y + 8 + (b.height - 16) * k / last;
          const send = (type) => panel.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, isPrimary: true, bubbles: true }));
          send(k ? "pointermove" : "pointerdown");
          if (k === last) send("pointerup");
        }
      }, { rows, side });
      await p.waitForTimeout(150);
      assert.equal(await barOf(p), before, `${sign}: ${rows} rânduri`);
      assert.equal(await p.locator(".mec-urma.e-gata").count(), 0, `${sign}: ${rows} rânduri`);
      assert.equal(await p.locator(".urma-punct").count(), 1);
    }
    await openPractice(p, id, n); // tremurat: 13 px într-o parte și în alta
    const before = await barOf(p);
    for (let k = 0, count = await p.locator(".urma-drum path").count(); k < count; k++) await drag(p, await pathOf(p, k, 13));
    await stepAfter(p, before);
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("urmă: după ce degetul iese cu mult din drum, urma se reia de unde a rămas, nu de mai departe", async () => {
  const p = await page(SCREENS.telefon);
  const [id, n] = CONTENT.obisnuite.flatMap((l) => (l.practica || []).map((s, i) => [s.semn, l.id, i + 1])).find(([s]) => s === "I").slice(1);
  for (const back of [true, false]) {
    await openPractice(p, id, n);
    const before = await barOf(p);
    const path = await pathOf(p, 0);
    const [half, later] = [Math.floor(path.length / 2), Math.floor(path.length * 0.8)];
    const out = [path[half][0] + 110, path[half][1]];
    await drag(p, [...path.slice(0, half), out, ...path.slice(back ? Math.max(0, half - 3) : later)]);
    if (back) await stepAfter(p, before);
    else {
      await p.waitForTimeout(150);
      assert.equal(await barOf(p), before);
    }
  }
  await p.context().close();
});

test("urmă: orice trăsătură oprită oriunde, mai ales la colț sau puțin înainte, se reia din punctul verde", { timeout: 600000 }, async () => {
  for (const size of [SCREENS["telefon cu bare"], SCREENS["tabletă"]]) {
    const p = await page(size);
    await openPractice(p, "litere-1", 1);
    const { bad, corners, tried } = await p.evaluate(() => {
      const bad = [], corners = [];
      let tried = 0;
      for (const [sign, strokes] of Object.entries(Mecanici.SIGNS)) strokes.forEach((_, k) => {
        let ends = false;
        const fresh = () => {
          Joaca.area.textContent = "";
          ends = false;
          Mecanici.play({ mec: "urma", semn: sign }, {}, () => { ends = true; });
          const box = document.querySelector(".mec-urma"), path = box.querySelectorAll(".urma-drum path")[k];
          return { box, path, m: path.getScreenCTM(), long: path.getTotalLength() };
        };
        const { path, long } = fresh();
        const at = (u) => path.getPointAtLength(Math.max(0, Math.min(long, u)));
        const turn = (u) => { // cât se întoarce drumul în locul u, în grade
          const [a, b, c] = [at(u - 3), at(u), at(u + 3)];
          const d = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)) * 180 / Math.PI;
          return Math.min(d, 360 - d);
        };
        const stops = [];
        for (let u = 4; u < long - 4; u++) if (turn(u) > 40 && turn(u) >= turn(u - 1) && turn(u) > turn(u + 1)) {
          corners.push(sign + (k + 1));
          for (const early of [0, 2, 3, 4, 5, 6]) for (const beside of [0, 8, -8]) stops.push([u - early, beside]);
        }
        for (let u = 25; u < long - 12; u += 25) stops.push([u, 0]); // și în rest, din loc în loc
        for (const [stop, beside] of stops) {
          const { box, path: way, m } = fresh();
          const send = (type, [x, y]) => box.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, isPrimary: true, bubbles: true }));
          const walk = (path, from, to, aside) => { // de-a lungul drumului, la aside pixeli de el
            const points = [];
            for (let u = from; ; u = Math.min(to, u + 3)) {
              const [a, b, q] = [Math.max(0, u - 1), Math.min(long, u + 1), u].map((v) => path.getPointAtLength(v).matrixTransform(m));
              const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              points.push([q.x - (b.y - a.y) / d * aside, q.y + (b.x - a.x) / d * aside]);
              if (u >= to) break;
            }
            points.forEach((q, i) => send(i ? "pointermove" : "pointerdown", q));
            send("pointerup", points[points.length - 1]);
          };
          const fills = [...box.querySelectorAll(".urma-umplut path")]; // trăsăturile dinainte, din atingeri
          for (let before = 0; before < k; before++) while (fills[before].style.strokeDasharray !== "none") box.querySelector(".urma-punct").click();
          walk(way, 0, stop, 0);
          const s = box.querySelectorAll(".urma-umplut path")[k].style;
          const part = () => s.visibility === "hidden" ? 0 : s.strokeDasharray === "none" ? 1 : parseFloat(s.strokeDasharray) / long;
          walk(way, part() * long, long, beside); // punctul verde e unde s-a oprit culoarea
          tried++;
          if (part() < 1) bad.push(`${sign}, linia ${k + 1}, oprit la ${stop} din ${Math.round(long)}, abatere ${beside}: ${part().toFixed(2)}`);
        }
      });
      return { bad, corners, tried };
    });
    assert.deepEqual(bad, [], `${size}, din ${tried} încercări`);
    for (const known of ["V1", "11", "41", "71", "21"]) assert.ok(corners.includes(known), `colțul lui ${known} e încercat: ${corners}`);
    await p.context().close();
  }
});

// O mecanică singură, pe o pagină de joc, fără runde: `won` spune dacă s-a terminat.
async function alone(size, screen) {
  const p = await page(size);
  await open(p, "drumulet-1");
  await p.evaluate((r) => {
    Joaca.area.textContent = "";
    window.won = false;
    window.tools = { options: Imagini.options, picture: Imagini.picture };
    Mecanici.play(r, window.tools, () => { window.won = true; });
  }, screen);
  await settled(p);
  return p;
}
const won = (p) => p.evaluate(() => window.won);

test("drumuri: fiecare se parcurge dintr-o mișcare de deget, iar cine merge ajunge la capăt", async () => {
  for (const size of ["telefon mic", "tabletă"]) {
    const p = await alone(SCREENS[size], { mec: "urma", drum: "drept", cine: "🐝", spre: "🌸" });
    const roads = await p.evaluate(() => Object.keys(Mecanici.ROADS));
    await p.context().close();
    for (const drum of roads) for (const lat of [true, false]) {
      const p = await alone(SCREENS[size], { mec: "urma", drum, lat, cine: "🐝", spre: "🌸", intors: true });
      assert.equal(await p.locator("#area text").count(), 0, "la drumuri nu e nimic de citit");
      await drag(p, (await pathOf(p, 0, 5)).filter((_, n) => n % 2 === 0 || n === 59));
      assert.ok(await won(p), `${size}: ${drum}`);
      assert.deepEqual(p.problems, []);
      await p.context().close();
    }
  }
});

test("urmă, din memorie: litera se ascunde la scris, iar după două încercări fără spor se arată cu tot ajutorul", async () => {
  const p = await alone(SCREENS.telefon, { mec: "urma", semn: "L", ajutor: "memorie" });
  const hidden = () => p.locator(".mec-urma.e-ascuns").count();
  assert.equal(await p.locator("#area .urma-sageata, #area text").count(), 0, "fără săgeată și numere");
  assert.equal(await hidden(), 0, "la început, litera se vede");
  const stem = await pathOf(p, 0);
  await drag(p, stem.slice(0, 25));
  assert.equal(await hidden(), 1);
  await p.evaluate(() => { window.tools.again(); }); // copilul l-a atins pe Lio
  assert.equal(await hidden(), 0, "se mai uită o dată");
  await drag(p, stem.slice(23, 40));
  assert.equal(await hidden(), 1);
  const away = [[60, 700], [120, 690], [180, 700]];
  await drag(p, away);
  assert.equal(await hidden(), 1);
  await drag(p, away);
  assert.equal(await hidden(), 0, "a doua oară, litera se arată");
  assert.ok(await p.locator("#area .urma-sageata").count(), "cu săgeată");
  assert.equal(await p.locator("#area .is-wrong").count(), 0, "fără reproș");
  await drag(p, stem.slice(37));
  assert.equal(await hidden(), 1, "a doua trăsătură, iar din memorie");
  await drag(p, await pathOf(p, 1));
  assert.ok(await won(p));
  await p.context().close();
});

test("urmă, din memorie: Lio, atins, arată iar litera ascunsă; când repetă singur, nu", async () => {
  for (const lio of ["#game-lio", "#ask"]) {
    const p = await page(SCREENS.telefon);
    const file = structuredClone(FILES["urme-litere"]);
    file.jocuri[0].niveluri[2].runde[0].say = "alege-nivelul"; // o replică înregistrată sigur, ca să se vadă că a fost spusă
    await p.route("**/assets/jocuri/urme-litere.json*", (x) => x.fulfill({ json: file }));
    await open(p, "urme-litere-3");
    await settled(p);
    const hidden = () => p.locator(".mec-urma.e-ascuns").count();
    const stem = await pathOf(p, 0);
    await drag(p, stem.slice(0, 25));
    assert.equal(await hidden(), 1);
    if (lio === "#ask") {
      await p.click("#game .sound-btn");
      const before = await p.evaluate(() => window.spoken.length);
      await p.click("#game .sound-btn"); // la pornirea sunetului, Lio repetă singur, cu aceeași funcție ca în liniște
      await p.waitForFunction((n) => window.spoken.length > n, before);
      await p.waitForTimeout(300);
      assert.equal(await hidden(), 1, "Lio a repetat singur: litera rămâne ascunsă");
    }
    await p.click(lio);
    assert.equal(await hidden(), 0, `${lio}: litera se vede`);
    await drag(p, stem.slice(23, 40));
    assert.equal(await hidden(), 1, "scrie iar din memorie");
    await p.context().close();
  }
});

test("labirint: sosirea se deschide abia după literele strânse în ordine", async () => {
  const p = await alone(SCREENS.telefon, { mec: "labirint", cum: "pasi", cine: "pufi", harta: ["l.i", "#S#", "#T#"], semne: { T: "⭐" }, aduna: "LI" });
  const go = async (...ways) => { for (const way of ways) await p.click(`[data-comanda="${way}"]`); };
  const got = () => p.locator(".lab-cuvant .e-gasita").count();
  await go(2);
  assert.equal(await won(p), false, "încă închisă");
  const calls = () => p.$$eval("#area .e-cheama", (all) => all.map((n) => n.textContent));
  await go(2, 2);
  assert.deepEqual(await calls(), ["L", "L"], "pulsează litera care urmează, în cuvânt și pe hartă");
  assert.equal(await p.locator("#area .is-wrong, #area .is-hint").count(), 0, "nu e o greșeală");
  assert.equal(await p.locator(".lab-pion").getAttribute("data-loc"), "1,1");
  await go(0, 1);
  assert.equal(await got(), 0, "I vine după L");
  await go(3, 3);
  assert.equal(await got(), 1);
  assert.deepEqual(await calls(), [], "a pornit: nu mai pulsează nimic");
  await go(1, 1, 3, 2, 2);
  assert.ok(await won(p));
  await p.context().close();
});

test("labirint: planul greșit se pornește fără să fie o greșeală a copilului, apoi se repară", async () => {
  const p = await alone(SCREENS.telefon, { mec: "labirint", cum: "comenzi", spre: "sus", harta: ["#.T", "#S#", "###"], semne: { T: "⭐" }, locuri: 4, plan: ["inainte", "stanga", "inainte"] });
  const slots = () => p.locator(".lab-sir .e-plin").count();
  assert.equal(await slots(), 3);
  await p.click(".lab-porneste");
  await p.waitForSelector(".lab-sir .e-gresit");
  assert.equal(await p.evaluate(() => [...document.querySelectorAll(".lab-sir li")].findIndex((n) => n.classList.contains("e-gresit"))), 2, "unde s-a oprit");
  assert.equal(await p.evaluate(() => window.spoken.some((s) => s.includes("incearca"))), false);
  await p.waitForFunction(() => document.querySelector(".lab-pion").dataset.loc === "1,1,sus");
  await p.waitForTimeout(150);
  await p.click(".lab-sterge");
  await p.click(".lab-sterge");
  assert.equal(await slots(), 1);
  await p.click('[data-comanda="dreapta"]');
  await p.click('[data-comanda="inainte"]');
  await p.click(".lab-porneste");
  await p.waitForFunction(() => window.won);
  await p.context().close();
});

test("litera lipsă: după răspunsul bun se vede cuvântul întreg", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await open(p, "burta-turta-2");
  assert.equal(await p.textContent("#area .e-cuvant"), "?omboană");
  assert.ok(!(await p.textContent("#ask")).toLowerCase().includes("bomboană"));
  await p.locator("#area .choice", { hasText: "b" }).click();
  await p.waitForFunction(() => document.querySelector("#area .e-cuvant")?.textContent === "bomboană");
  await p.context().close();
});

test("piața cu buget: coșul plin nu mai primește, suma se vede după o greșeală, iar indiciul arată produsele bune", async () => {
  const p = await alone(SCREENS["telefon mic"], { mec: "piata", buget: 10, cate: 2, marfa: [["🥕", 3, "morcovi"], ["🍋", 4, "lămâi"], ["🍐", 6, "pere"], ["🍍", 8, "ananas"]] });
  const good = (n) => p.locator(".piata-alege").nth(n);
  assert.equal(await good(0).getAttribute("aria-label"), "morcovi, 3 lei");
  for (const n of [0, 1, 3]) await good(n).click();
  assert.equal(await p.locator('.piata-alege[aria-pressed="true"]').count(), 2, "al treilea nu mai încape");
  await p.click(".mec-gata");
  assert.equal(await p.textContent(".piata-suma"), "Ai ales de 7 lei");
  await p.click(".mec-gata");
  assert.deepEqual(await p.$$eval(".piata-alege", (all) => all.map((n) => n.classList.contains("is-hint"))), [false, true, true, false]);
  assert.deepEqual(await layoutProblems(p), []);
  await good(0).click();
  await good(2).click();
  await p.click(".mec-gata");
  assert.ok(await won(p));
  await p.context().close();
});

test("urmă: un deget lent care iese din drum și se întoarce termină linia fără să fie ridicat", async () => {
  const p = await page(SCREENS["telefon cu bare"]);
  const [id, n] = CONTENT.obisnuite.flatMap((l) => (l.practica || []).map((s, i) => [s.semn, l.id, i + 1])).find(([s]) => s === "I").slice(1);
  for (const [trips, far, step] of [[1, 90, 2], [3, 90, 2], [10, 160, 20]]) { // la prea multe plimbări punctul verde pulsează; o clipă lângă el și urma merge mai departe
    await openPractice(p, id, n);
    const before = await barOf(p);
    const path = await pathOf(p, 0);
    const half = path.length / 2;
    const [x, y] = path[half];
    await p.mouse.move(...path[0]);
    await p.mouse.down();
    for (const q of path.slice(1, half + 1)) await p.mouse.move(...q);
    for (let t = 0; t < trips; t++) {
      for (let d = step; d <= far; d += step) await p.mouse.move(x + d, y);
      for (let d = far - step; d >= 0; d -= step) await p.mouse.move(x + d, y);
    }
    if (trips === 10) {
      assert.equal(await p.locator(".mec-urma.e-asteapta").count(), 1, "punctul verde cheamă degetul");
      await p.waitForTimeout(300);
    }
    for (const q of path.slice(half)) await p.mouse.move(...q);
    await p.mouse.up();
    await stepAfter(p, before);
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("urmă: merge și din atingeri, punct cu punct, și numai din tastatură; pagina nu se derulează", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, reducedMotion: "reduce", bypassCSP: true });
  const p = await context.newPage();
  await openPractice(p, "litere-2", 3); // R: trei trăsături
  assert.equal(await p.$eval(".mec-urma", (n) => getComputedStyle(n).touchAction), "none");
  assert.equal(await p.getAttribute(".urma-punct", "aria-label"), "Punctul 1 din 3, linia 1 din 3");
  let taps = 0;
  for (; taps < 60 && await p.locator(".urma-punct").count(); taps++) {
    const dot = await p.locator(".urma-punct").boundingBox();
    await p.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2); // o atingere = un singur punct
  }
  assert.equal(await p.locator(".mec-urma.e-gata").count(), 1);
  assert.ok(taps >= 9 && taps < 20, `${taps} atingeri`);
  // degetul care desenează (evenimente touch adevărate în Chromium): linia se umple, pagina stă pe loc
  await openPractice(p, "litere-3", 3); // S
  const path = await pathOf(p, 0, 5);
  const before = await barOf(p);
  if ((process.env.BROWSER || "chromium") === "chromium") {
    const cdp = await context.newCDPSession(p);
    const touch = (type, point) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [{ x: point[0], y: point[1] }] : [] });
    await touch("touchStart", path[0]);
    for (const point of path.slice(1)) await touch("touchMove", point);
    await touch("touchEnd");
  } else {
    await p.evaluate((points) => points.forEach(([clientX, clientY], i) => document.querySelector(".mec-urma").dispatchEvent(new PointerEvent(
      i === 0 ? "pointerdown" : i === points.length - 1 ? "pointerup" : "pointermove", { clientX, clientY, pointerId: 7, pointerType: "touch", bubbles: true, cancelable: true }))), [...path, path[59]]);
  }
  await stepAfter(p, before);
  assert.equal(await p.evaluate(() => scrollY), 0);
  await context.close();

  const k = await page(SCREENS.calculator);
  await openPractice(k, "cifre-urme", 1);
  const start = await barOf(k);
  await k.focus(".urma-punct");
  for (let i = 0; i < 40 && await barOf(k) === start; i++) await k.keyboard.press(i % 2 ? "Enter" : "Space");
  await stepAfter(k, start);
  await k.context().close();
});

const handsOf = (p) => p.evaluate(() => ["mic", "mare"].map((x) => parseFloat(document.querySelector(`.ceas-cadran .ac-${x}`).getAttribute("transform").slice(7))));

test("ceas: acul mare se trage, acul mic vine singur, puțin câte puțin; se așază la pas și trece peste ora douăsprezece", async () => {
  const p = await page(SCREENS.telefon);
  await openPractice(p, "ceas-jumatate", 1); // de la 3:00 la 3:30
  assert.deepEqual(await handsOf(p), [90, 0]);
  const c = await p.locator(".ceas-cadran .ceas-fata").boundingBox();
  const at = (minute, r = 0.36) => [c.x + c.width / 2 + c.width * r * Math.sin(minute * Math.PI / 30), c.y + c.height / 2 - c.height * r * Math.cos(minute * Math.PI / 30)];
  await p.mouse.move(...at(0));
  await p.mouse.down();
  for (let m = 0; m <= 21; m += 3) await p.mouse.move(...at(m));
  let [small, big] = await handsOf(p);
  assert.ok(Math.abs(big - 21 * 6) < 2 && Math.abs(small - (90 + 10.5)) < 0.3, `în timpul mișcării: ${small}, ${big}`);
  await p.mouse.up();
  assert.deepEqual(await handsOf(p), [97.5, 90], "se așază la și un sfert");
  await p.click(".ceas-gata");
  assert.equal(await p.locator(".ceas-indiciu path").count(), 0);
  await p.click(".ceas-gata");
  assert.equal(await p.locator(".ceas-indiciu path").count(), 2, "după două încercări se văd acele căutate");
  await p.click(".ceas-pas >> nth=1");
  assert.deepEqual(await handsOf(p), [105, 180], "la trei și jumătate, acul mic e între trei și patru");
  const before = await barOf(p);
  await p.click(".ceas-gata");
  await stepAfter(p, before);
  // tastatura, cu trecere peste douăsprezece înainte și înapoi
  await openPractice(p, "ceas-jumatate", 4); // de la 12:00 la 12:30
  await p.focus(".ceas-cadran");
  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowUp"]) await p.keyboard.press(key);
  assert.equal(await p.getAttribute(".ceas-cadran", "aria-valuetext"), "ora douăsprezece și 15 minute");
  assert.deepEqual(await handsOf(p), [7.5, 90]);
  await p.keyboard.press("ArrowRight");
  const last = await barOf(p);
  await p.click(".ceas-gata");
  await stepAfter(p, last);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ceas: după o atingere pe cadran, acul mare vine acolo; în engleză se aude și cuvântul", async () => {
  const p = await page(SCREENS["telefon mic"]);
  // pe fiecare ecran de potrivit, o singură atingere pe minutul bun (chiar și cam pe lângă) duce la ora cerută
  let screens = 0;
  for (const lesson of CONTENT.obisnuite) for (const [i, { mec, start, ora }] of (lesson.practica || []).entries()) {
    if (mec !== "ceas" || !start) continue;
    for (const beside of [-1, 0, 1]) {
      await openPractice(p, lesson.id, i + 1);
      const c = await p.locator(".ceas-cadran").boundingBox();
      const angle = (Number(ora.split(":")[1]) + beside) * Math.PI / 30;
      await p.mouse.click(c.x + c.width / 2 + c.width * 0.36 * Math.sin(angle), c.y + c.height / 2 - c.height * 0.36 * Math.cos(angle));
      assert.equal(await p.getAttribute(".ceas-cadran [data-ceas]", "data-ceas"), ora, `${lesson.id}, practica ${i + 1}, de la ${start}`);
    }
    screens++;
  }
  assert.equal(screens, 13);
  await openPractice(p, "en-ora", 1);
  assert.match(await p.textContent("#ask"), /„three o'clock”$/);
  await p.context().close();
});

test("dinții: periuța lasă spumă pe unde trece, colțurile curate rămân cu spumă, iar cele patru fac ocolul gurii", async () => {
  const lesson = CONTENT.lectii.find((l) => l.id === "spal-dinti");
  assert.deepEqual(lesson.practica.map((s) => s.drum), ["coltunu", "coltdoi", "colttrei", "coltpatru"]);
  for (const size of [[320, 568], [568, 320]]) for (const [n, screen] of lesson.practica.entries()) {
    const p = await alone(size, screen);
    const foam = () => p.locator(".urma-bula:not(.e-ascunsa)").count();
    assert.equal(await foam(), n * 14, "colțurile dinainte au spumă, cel de acum nu");
    const way = await pathOf(p, 0, 4);
    await drag(p, way.slice(0, 30));
    const half = await foam();
    assert.ok(half > n * 14 + 3 && half < n * 14 + 12, `pe la jumătate: ${half}`);
    await drag(p, way.slice(28));
    assert.ok(await won(p), `${size} ${screen.drum}`);
    assert.equal(await foam(), n * 14 + 14);
    assert.equal(await p.locator(".mec-urma text").count(), 0, "nimic de citit");
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("balanța: greșeala o clatină și, la a doua, arată partea bună; ce e mai greu coboară și rămâne jos, tot pe ecran", async () => {
  for (const [size, keys] of [[[320, 568], false], [[568, 320], true]]) for (const screen of CONTENT.lectii.find((l) => l.id === "greu-usor").practica) {
    const p = await alone(size, screen);
    const pan = (name) => p.locator(`.cantar-taler[aria-label="${name}"]`);
    const heavy = pan(screen.greu[1]), light = pan(screen.usor[1]);
    const low = async (what) => { const b = await what.boundingBox(); return b.y + b.height; };
    assert.ok(Math.abs(await low(heavy) - await low(light)) < 1, "la început stă dreaptă");
    await light.click();
    assert.equal(await p.locator(".cantar .is-hint").count(), 0);
    await light.click();
    assert.equal(await p.locator(".cantar .is-hint").getAttribute("aria-label"), screen.greu[1]);
    assert.equal(await won(p), false);
    if (keys) { await heavy.focus(); await p.keyboard.press("Enter"); } else await heavy.click();
    await p.waitForTimeout(1200);
    assert.ok(await won(p));
    assert.ok(await low(heavy) > await low(light) + 20, "ce e greu a coborât");
    assert.deepEqual(await layoutProblems(p), []);
    assert.match(await p.textContent(".cantar-joc .lab-spune"), new RegExp(screen.greu[1]));
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("în mână: locul gol nu mai strălucește după ajutor, iar peste coșuri se ia doar imaginea", async () => {
  const drag = async (p, node, look) => { // ce e în mână, la mijlocul drumului
    const box = await node.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 40, { steps: 5 });
    const seen = await p.evaluate(look);
    await p.mouse.up();
    return seen;
  };
  const missing = CONTENT.lectii.find((l) => l.id === "doi-cate-doi").practica.find((s) => s.lipsa !== undefined);
  const p = await alone([320, 568], missing);
  const wrong = p.locator(".salt-varianta").filter({ hasNotText: new RegExp(`^${missing.lipsa}$`) });
  await wrong.nth(0).click();
  await wrong.nth(1).click();
  const lit = p.locator(".salt-varianta.is-hint");
  assert.equal(await lit.count(), 1);
  assert.doesNotMatch(await drag(p, lit, () => { const s = getComputedStyle(document.querySelector(".is-lifted")); return s.boxShadow + s.animationName; }), /0px 0px 0px 8px|glow/);
  await p.context().close();

  const q = await page(SCREENS["telefon mic"]);
  await openPractice(q, "dinti", 1);
  await q.evaluate(() => { const kept = JSON.parse(sessionStorage.getItem("iamlio-in-joc")); sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ ...kept, round: 99 })); });
  await q.reload();
  await q.waitForSelector("#area:not(.is-new) .piece-big");
  const inHand = await drag(q, q.locator(".piece-big"), () => { const held = document.querySelector(".luat");
    return [getComputedStyle(held.querySelector(".opt-text")).visibility, getComputedStyle(held.querySelector(".opt-icon")).visibility]; });
  assert.deepEqual(inHand, ["hidden", "visible"]);
  await q.context().close();
});

test("indicatoarele: perechea greșită nu costă nimic, la a doua cea bună strălucește; merge și din tastatură, iar numele nu dă răspunsul", async () => {
  const screen = CONTENT.lectii.find((l) => l.id === "semne-rutiere").practica[0];
  const p = await alone(SCREENS["telefon mic"], screen);
  const card = (name) => p.locator(`.card[aria-label="${name}"]`);
  const [first, second] = screen.intelesuri;
  assert.equal(await p.locator(".card .card-face .ico").count(), 3, "trei indicatoare desenate");
  assert.equal((await card(first[2]).textContent()).trim(), "", "sub indicator nu scrie ce înseamnă");
  for (let i = 0; i < 2; i++) {
    await card(first[2]).click();
    await card(second[1]).click();
    await p.waitForFunction(() => !document.querySelector(".card.is-open"));
  }
  assert.equal(await won(p), false);
  await card(first[2]).click();
  assert.equal(await p.locator(".card.is-hint").getAttribute("aria-label"), first[1]);
  await card(first[1]).click();
  for (const [, meaning, look] of screen.intelesuri.slice(1)) for (const name of [look, meaning]) {
    await card(name).focus();
    await p.keyboard.press("Enter");
  }
  assert.ok(await won(p));
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

// ---------- mecanicile: scena și labirintul ----------

// Ca openPractice, dar socotind câte noțiuni are lecția (la 3–4 ani sunt patru).
async function openScreen(p, id, n) {
  const lesson = CONTENT.lectii.find((l) => l.id === id);
  const count = (lesson.facts || lesson.words).length;
  const half = Math.ceil(count / 2);
  const all = Array.from({ length: count }, (_, i) => i);
  await blank(p);
  await p.evaluate(([lessonId, round, order]) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id: lessonId, round, mistakes: 0, more: { order, again: [] } })),
    [id, 2 * count + n - 1, [all.slice(0, half), all.slice(half)]]);
  await open(p, id, "invata");
  return lesson.practica?.[n - 1];
}

const pawn = (p) => p.getAttribute(".lab-pion", "data-loc");

test("scenă: atingerea greșită nu termină, la a doua locul bun pulsează, iar Lio apare unde i s-a cerut, ascuns de mobilă", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openScreen(p, "unde-e", 1);
  const before = await barOf(p);
  assert.equal(await p.locator(".scena-loc").count(), 6);
  await p.click('[data-loc="pe-pat"]');
  assert.equal(await p.locator(".scena-loc.is-hint").count(), 0);
  await p.click('[data-loc="in-cutie"]');
  assert.deepEqual(await p.$$eval(".scena-loc.is-hint", (n) => n.map((x) => x.dataset.loc)), ["sub-pat"]);
  assert.equal(await barOf(p), before);
  assert.equal(await p.locator(".scena-cine").count(), 0);
  // vocea „ține” puțin, ca să se vadă ecranul câștigat
  await p.evaluate(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); document.querySelector('[data-loc="sub-pat"]').click(); });
  const [who, bed] = await p.$$eval(".scena-cine, .scena-strat.e-fata", (n) => n.map((x) => Number(getComputedStyle(x).zIndex)).sort());
  assert.ok(who < bed, "Lio e în spatele stratului din față");
  assert.notEqual(await barOf(p), before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("scenă: fiecare loc cerut e chiar sub deget, se poate atinge pe ecrane mici și merge și din tastatură", async () => {
  for (const size of ["telefon mic", "telefon culcat, scund"]) {
    for (const lesson of CONTENT.obisnuite) for (const [i, screen] of (lesson.practica || []).entries()) {
      if (screen.mec !== "scena") continue;
      const p = await page(SCREENS[size]);
      await openScreen(p, lesson.id, i + 1);
      const spots = await p.$$eval(".scena-loc", (nodes) => nodes.map((n) => {
        const r = n.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { loc: n.dataset.loc, label: n.getAttribute("aria-label"), size: Math.min(r.width, r.height), over: top === n };
      }));
      assert.ok(spots.every((s) => s.size >= 44 && s.over && s.label), `${size}, ${lesson.id}: ${JSON.stringify(spots)}`);
      const before = await barOf(p);
      await p.locator(`[data-loc="${screen.loc}"]`).last().focus();
      await p.keyboard.press(i % 2 ? "Enter" : "Space");
      await stepAfter(p, before);
      assert.deepEqual(p.problems, []);
      await p.context().close();
    }
  }
});

test("scenă: stânga lui Lio e în stânga noastră când îl vedem din spate și în dreapta când ne privește", async () => {
  const p = await page(SCREENS.telefon);
  const x = (part) => p.$eval(`[data-loc="${part}"]`, (n) => n.getBoundingClientRect().left);
  await openScreen(p, "stanga-dreapta", 1);
  for (const part of ["laba", "ureche"]) assert.ok(await x(`${part}-stanga`) < await x(`${part}-dreapta`), `din spate: ${part}`);
  await openScreen(p, "stanga-dreapta", 2);
  for (const part of ["laba", "ureche"]) assert.ok(await x(`${part}-stanga`) > await x(`${part}-dreapta`), `din față: ${part}`);
  await p.context().close();
});

// Toate locurile din toate scenele, puse pe rând într-o lecție adevărată.
const SPOTS = [...readFileSync(new URL("../../public/assets/js/mecanici.js", import.meta.url), "utf8").split("var SCENES = {")[1].split("\n  };")[0]
  .matchAll(/^    "?([a-z-]+)"?: \{ w: (.*?)^    \} \}/gms)].flatMap(([, scene, body]) => [...body.matchAll(/^      "([a-z-]+)": \[/gm)].map(([, loc]) => [scene, loc]));

test("scenă: numele apare pe locul găsit sau lipit de inelul lui, întreg în imagine și niciodată pe fața lui Lio", async () => {
  assert.ok(SPOTS.length > 35);
  const p = await page(SCREENS["telefon mic"]);
  let now;
  await p.route(/lectii\/viata-5-6\.json/, async (route) => {
    const json = await (await route.fetch()).json();
    Object.assign(json.lectii.find((l) => l.id === "stanga-dreapta").practica[0], { scena: now[0], loc: now[1] });
    await route.fulfill({ json });
  });
  for (now of SPOTS.filter(([scene]) => !["camera", "odaie", "curte"].includes(scene))) {
    await openScreen(p, "stanga-dreapta", 1);
    for (const n of (await p.$$(`[data-loc="${now[1]}"]`)).keys()) {
      if (n) await openScreen(p, "stanga-dreapta", 1);
      const seen = await p.evaluate(([loc, i]) => {
        HTMLMediaElement.prototype.play = () => Promise.resolve();
        const node = document.querySelectorAll(`[data-loc="${loc}"]`)[i];
        node.click();
        const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
        const board = box(document.querySelector(".scena-tabla"));
        const spot = box(node), name = box(document.querySelector(".scena-nume"));
        const gap = Math.max(name[0] - spot[2], spot[0] - name[2], name[1] - spot[3], spot[1] - name[3]);
        const unit = (board[2] - board[0]) / 560;
        const face = [215, 150, 355, 290].map((v, k) => board[k % 2] + v * unit);
        return { gap, text: document.querySelector(".scena-nume").textContent, ring: getComputedStyle(node).visibility,
          inside: name[0] >= board[0] && name[1] >= board[1] && name[2] <= board[2] && name[3] <= board[3],
          face: name[0] < face[2] && name[2] > face[0] && name[1] < face[3] && name[3] > face[1] };
      }, [now[1], n]);
      assert.ok(seen.gap <= 0 && seen.inside && seen.ring === "visible", `${now}: ${JSON.stringify(seen)}`);
      if (now[0] === "lio-fata") {
        assert.equal(seen.face, false, `${now}`);
        assert.match(seen.text, now[1].endsWith("stanga") ? /stângă$/ : /dreaptă$/);
      }
    }
  }
  await p.context().close();
});

test("scenă: o parte pe care o avem de două ori se poate atinge în oricare loc", async () => {
  const p = await page(SCREENS.telefon);
  for (const [id, n, loc] of [["parti-corp", 2, "umar"], ["parti-corp", 3, "mana"], ["en-corp-2", 1, "umeri"]]) for (const side of [0, 1]) {
    await openScreen(p, id, n);
    const nodes = p.locator(`[data-loc="${loc}"]`);
    assert.equal(await nodes.count(), 2);
    assert.notEqual(await nodes.first().getAttribute("aria-label"), await nodes.last().getAttribute("aria-label"));
    const before = await barOf(p);
    await nodes.nth(side).click();
    await stepAfter(p, before);
  }
  await p.context().close();
});

test("labirint: indiciul se mută odată cu Lio, iar semnul greșelii dispare la prima mutare bună", async () => {
  const p = await page(SCREENS.telefon);
  await openScreen(p, "gradinita-parc", 2); // ##T# / #..# / #.## / #SA#
  const hinted = () => p.$$eval(".is-hint", (n) => n.map((x) => x.getAttribute("aria-label")));
  await p.click('.lab-patrat[aria-label="Drum, rândul 1, coloana 3"]'); // prea departe
  assert.deepEqual(await hinted(), ["Drum, rândul 3, coloana 2", "Sus"]);
  await p.click('[data-comanda="1"]'); // un copac
  assert.equal(await p.locator(".lab-pion.is-wrong").count(), 1);
  await p.click('[data-comanda="0"]');
  assert.equal(await p.locator(".lab-pion.is-wrong").count(), 0);
  assert.deepEqual(await hinted(), ["Drum, rândul 2, coloana 2", "Sus"]);
  await p.click('[data-comanda="0"]');
  assert.deepEqual(await hinted(), ["Drum, rândul 2, coloana 3", "La dreapta"]);
  await p.context().close();
});

test("labirint: Lio merge atingând pătratul vecin; un pătrat îndepărtat arată doar pasul următor; copacii opresc", async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, reducedMotion: "reduce", bypassCSP: true });
  const p = await context.newPage();
  await openScreen(p, "gradinita-parc", 2); // ##T# / #..# / #.## / #SA#
  const tap = (column, row) => p.locator(`.lab-patrat[aria-label="Drum, rândul ${row}, coloana ${column}"]`).tap();
  assert.equal(await pawn(p), "1,3");
  await tap(3, 1); // direct la parc
  assert.equal(await pawn(p), "1,3");
  assert.equal(await p.locator(".lab-patrat.is-hint").getAttribute("aria-label"), "Drum, rândul 3, coloana 2");
  await tap(2, 3);
  assert.equal(await pawn(p), "1,2");
  await p.locator('[data-comanda="1"]').tap(); // spre dreapta e un copac
  assert.equal(await pawn(p), "1,2");
  await tap(2, 2);
  await tap(3, 2);
  const before = await barOf(p);
  await tap(3, 1);
  await stepAfter(p, before);
  await context.close();
});

test("labirint: la stânga și la dreapta sunt ale lui Lio, oricum ar sta pe hartă; capătul greșit îl aduce înapoi", async () => {
  const p = await page(SCREENS.telefon);
  const turned = () => p.$eval(".lab-intors", (n) => n.style.transform);
  await openScreen(p, "stanga-dreapta", 5); // Lio coboară: stânga lui e în dreapta hărții
  assert.equal(await pawn(p), "1,0,jos");
  assert.equal(await turned(), "rotate(180deg)");
  const click = async (...commands) => { for (const c of commands) await p.click(`[data-comanda="${c}"]`); };
  await click("inainte", "inainte", "dreapta");
  assert.equal(await pawn(p), "1,2,stanga");
  assert.equal(await turned(), "rotate(270deg)");
  const before = await barOf(p);
  await click("inainte"); // capătul celălalt
  assert.equal(await pawn(p), "0,2,stanga");
  assert.equal(await p.locator(".cu-semne").count(), 2, "după o greșeală, părțile lui Lio au culoarea butoanelor");
  await p.waitForFunction(() => document.querySelector(".lab-pion").dataset.loc === "1,0,jos");
  assert.equal(await barOf(p), before);
  await click("inainte", "inainte", "stanga");
  assert.equal(await pawn(p), "1,2,dreapta");
  await click("inainte");
  await stepAfter(p, before);
  // patru întoarceri la rând: imaginea se rotește mereu în aceeași parte, nu dă înapoi
  await openScreen(p, "stanga-dreapta-harta", 1);
  await click("stanga", "stanga", "stanga", "stanga");
  assert.equal(await pawn(p), "1,2,sus");
  assert.equal(await turned(), "rotate(-360deg)");
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("labirint: din tastatură, cu ce vede Lio spus în cuvinte; Tab nu trece prin fiecare pătrat", async () => {
  const p = await page(SCREENS.calculator);
  await openScreen(p, "stanga-dreapta-harta", 3); // Lio coboară; circul e în stânga lui
  assert.match(await p.textContent(".mec-labirint > .lab-spune"), /^Lio e pe rândul 1, coloana 2, cu fața în jos\. În față e drum\. Trebuie să ajungă pe rândul 3, coloana 4\.$/);
  const before = await barOf(p);
  await p.focus('[data-comanda="inainte"]');
  for (const key of ["ArrowUp", "ArrowUp", "ArrowLeft", "ArrowUp", "ArrowUp"]) await p.keyboard.press(key);
  await stepAfter(p, before);
  await openScreen(p, "gradinita-parc", 1);
  const bar = await barOf(p);
  await p.focus('[data-comanda="0"]');
  assert.equal(await p.locator("button.lab-patrat:not([tabindex='-1'])").count(), 0);
  for (const key of ["ArrowRight", "ArrowRight", "ArrowUp"]) await p.keyboard.press(key);
  await stepAfter(p, bar);
  await p.context().close();
});

test("labirint: șirul de comenzi se corectează, pornește, se oprește la greșeală și o ia de la plecare", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openScreen(p, "en-directii", 4); // #.T# / #.## / #S##
  assert.match(await p.textContent("#ask"), /„stop”$/);
  assert.equal(await p.getAttribute('[data-comanda="inainte"]', "aria-label"), "straight on");
  const before = await barOf(p);
  const filledSlots = () => p.$$eval(".lab-sir .e-plin", (n) => n.map((x) => x.textContent));
  await p.click(".lab-porneste"); // un șir gol nu pornește și nu e o greșeală
  assert.equal(await pawn(p), "1,2,sus");
  const put = async (...commands) => { for (const c of commands) await p.click(`[data-comanda="${c}"]`); };
  await put("inainte", "stanga", "inainte");
  assert.deepEqual(await filledSlots(), ["straight on", "left", "straight on"]);
  assert.equal(await pawn(p), "1,2,sus", "se pune la rând, nu pleacă");
  for (let i = 1; i <= 2; i++) {
    await p.click(".lab-porneste");
    await p.waitForSelector(".lab-sir .e-gresit");
    assert.equal(await p.locator(".lab-sir li").nth(2).getAttribute("class").then((c) => c.includes("e-gresit")), true, "se vede care comandă nu a mers");
    await p.waitForFunction(() => document.querySelector(".lab-pion").dataset.loc === "1,2,sus");
    await p.waitForTimeout(150);
  }
  assert.equal(await p.locator(".lab-sterge.is-hint").count(), 1, "după două încercări, Lio arată ce e de făcut");
  assert.equal((await filledSlots()).length, 3, "comenzile rămân, ca să le poată corecta");
  // indiciile, urmate pe rând, duc la capăt
  for (let i = 0; i < 12 && !(await p.locator(".lab-porneste.is-hint").count()); i++) await p.click(".lab-buton.is-hint");
  assert.deepEqual(await filledSlots(), ["straight on", "straight on", "right", "straight on"]);
  await p.click(".lab-porneste");
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("scenă și labirint: ecranul rămâne după reîncărcare, iar accesibilitatea e bună (axe), și cu indiciile pornite", async () => {
  const p = await page(SCREENS.telefon);
  for (const [id, n] of [["unde-e", 1], ["en-unde", 2], ["europa", 1], ["parti-corp", 4], ["stanga-dreapta", 1], ["stanga-dreapta", 4], ["gradinita-parc", 3], ["en-directii", 4]]) {
    const screen = await openScreen(p, id, n);
    const before = [await barOf(p), await p.textContent("#ask")];
    await p.reload();
    await p.waitForSelector("#area:not(.is-new) button");
    assert.deepEqual([await barOf(p), await p.textContent("#ask")], before);
    // greșeli făcute dinadins, ca să apară și indiciile
    if (screen.mec === "scena") for (const i of [0, 1]) await p.locator(`.scena-loc:not([data-loc="${screen.loc}"])`).nth(i).click();
    else await p.evaluate(() => { const c = [...document.querySelectorAll("[data-comanda]")]; c[2].click(); c[2].click(); });
    await p.addScriptTag({ path: AXE });
    const bad = await p.evaluate(async () => (await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations
      .map((v) => `${v.id}: ${v.nodes[0].target}`));
    assert.deepEqual(bad, [], id);
  }
  await p.context().close();
});

// ---------- mecanicile: ritmul, respirația, degetele, piața și turta ----------

const count = (p, selector) => p.locator(`#area ${selector}`).count();
const noReproach = async (p) => assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes), 0, "fără greșeli notate");

test("ritm: Lio îl arată și cu sunetul oprit; toba nepotrivită nu e o greșeală, ci o arată pe cealaltă", async () => {
  const p = await page(SCREENS.telefon);
  await p.addInitScript(() => {
    localStorage.setItem("iamlio-sunete", "0");
    window.lit = [];
    document.addEventListener("DOMContentLoaded", () => new MutationObserver((list) => list.forEach((m) => {
      if (m.target.matches?.(".ritm-semn.is-on") && m.target !== window.last) window.lit.push((window.last = m.target) &&m.target.className.match(/e-\w+/)[0]);
    })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true }));
  });
  await openPractice(p, "tare-incet", 4); // încet, încet, tare
  await p.waitForFunction(() => window.lit.length >= 3 && !document.querySelector(".ritm-semn.is-on"));
  assert.deepEqual(await p.evaluate(() => window.lit), ["e-incet", "e-incet", "e-tare"]);
  assert.deepEqual(await p.evaluate(() => window.spoken), [], "nu se aude nimic");
  const [big, small] = [".ritm-toba >> nth=0", ".ritm-toba >> nth=1"];
  await p.click(big);
  assert.equal(await count(p, ".is-done"), 0);
  assert.equal(await count(p, ".e-mica.is-hint"), 1);
  await p.click(small);
  assert.equal(await count(p, ".is-hint"), 0);
  await p.evaluate(() => { window.lit.length = 0; window.last = null; });
  await p.click("#game-lio"); // Lio arată din nou, iar ce a bătut copilul rămâne
  await p.waitForFunction(() => window.lit.length >= 3);
  assert.equal(await count(p, ".is-done"), 1);
  await p.focus(small);
  await p.keyboard.press("Space");
  const before = await barOf(p);
  await noReproach(p);
  await p.focus(big);
  await p.keyboard.press("Enter");
  await stepAfter(p, before);
  assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("iamlio-in-joc")).mistakes), 0);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ritm: pauza trece singură, numerele se aud, iar la rând copilul nu poate bate înaintea prietenului", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openPractice(p, "tare-incet", 3); // două bătăi, pauză, una
  await p.click(".ritm-toba");
  await p.click(".ritm-toba");
  assert.equal(await count(p, ".e-pauza.is-done"), 1);
  await openPractice(p, "pana10-cant", 1);
  const start = await barOf(p);
  await p.evaluate(() => { window.spoken.length = 0; });
  for (let i = 0; i < 5; i++) await p.click(".ritm-toba");
  await stepAfter(p, start);
  assert.deepEqual((await p.evaluate(() => window.spoken)).filter((s) => s.includes("numar-")).map((s) => s.match(/(numar-\d+)/)[1]), [1, 2, 3, 4, 5].map((n) => `numar-${n}`));
  await openPractice(p, "astept-randul", 3); // Pufi bate de cinci ori
  const before = await barOf(p);
  const [was, is] = await p.evaluate(() => { // numărate pe loc: între timp, prietenul bate mai departe
    const done = () => document.querySelectorAll("#area .is-done").length;
    const first = done();
    for (let i = 0; i < 9; i++) document.querySelector(".ritm-toba").click();
    return [first, done()];
  });
  assert.equal(is, was, "încă nu e rândul copilului");
  assert.ok(was < 5, "prietenul mai are de bătut");
  await p.waitForFunction(() => document.querySelectorAll(".e-asteptat.is-done").length === 5 && !document.querySelector(".e-asteapta"));
  assert.equal(await barOf(p), before, "bătaia copilului se așteaptă oricât");
  await noReproach(p);
  await p.click(".ritm-toba");
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("toba cu pauză: atingerile grăbite nu câștigă, pauza doar se luminează; după tăcere, jocul merge mai departe", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openFresh(p, "toba-3");
  const { ritm } = await roundNow(p, "toba-3"); // „T-T”
  assert.equal(ritm, "T-T");
  await p.evaluate(() => { for (let i = 0; i < 12; i++) document.querySelector("#area .ritm-toba").click(); });
  assert.equal(await count(p, ".ritm-semn.is-done"), 1, "în pauză nu se numără nicio bătaie");
  await p.waitForSelector(".e-pauza.is-done");
  assert.equal(await count(p, ".ritm-semn.is-done"), 2);
  assert.equal(await count(p, ".is-hint"), 0, "nu e o greșeală");
  await p.click(".ritm-toba");
  await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("literele lui Lio: cuvântul se aude, dar nu se poate copia de pe ecran", async () => {
  for (const game of ["litere", "litere-2", "litere-3"]) {
    for (const r of contentOf(game).runde.flatMap((x) => x.din || [x])) assert.match(r.scrie, /^Cu ce literă (începe|se termină)\?$/);
  }
  const p = await page(SCREENS.telefon);
  await openFresh(p, "litere");
  assert.equal(await p.textContent("#ask"), "Cu ce literă începe?");
  await p.context().close();
});

test("suflă: trei respirații, expirul mai lung decât inspirul; se poate trece mai departe oricând", async () => {
  const p = await page(SCREENS.telefon);
  await openPractice(p, "respir-leu", 1);
  const before = await barOf(p);
  await p.evaluate(() => {
    window.phases = [];
    const text = document.querySelector(".sufla-text");
    new MutationObserver(() => window.phases.push([text.textContent.replace(/^\P{L}+/u, ""), performance.now()])).observe(text, { childList: true });
  });
  await p.focus(".sufla-desen");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Enter"); // a doua apăsare nu pornește altă numărătoare
  await stepAfter(p, before);
  const phases = (await p.evaluate(() => window.phases)).filter(([x], i, all) => !i || all[i - 1][0] !== x);
  assert.deepEqual(phases.map(([x]) => x), Array(3).fill(["Trage aer", "Suflă încet", "Bine!"]).flat());
  assert.ok(phases[2][1] - phases[1][1] > phases[1][1] - phases[0][1], "suflatul durează mai mult");
  // și fără nicio respirație, sau în mijlocul uneia
  for (const started of [false, true]) {
    await openPractice(p, "respir-leu", 2);
    const bar = await barOf(p);
    if (started) await p.click(".sufla-desen");
    await p.click(".sufla-gata");
    await stepAfter(p, bar);
    await p.waitForSelector("#area .order-item");
    await p.waitForTimeout(400);
    assert.equal(await count(p, ".order-item"), 3, "respirația întreruptă nu sare peste ecranul următor");
    await noReproach(p);
  }
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("degete: se ridică și se culcă la atingere și din tastatură; după o greșeală se vede câte sunt sus și jos", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openPractice(p, "zece-degete", 2); // toate sus, de culcat patru
  const up = () => count(p, '.deget-buton[aria-pressed="true"]');
  const drawn = () => p.evaluate(() => [...document.querySelectorAll(".mana-culcat")].filter((g) => g.style.display === "none").length);
  assert.deepEqual([await up(), await drawn()], [10, 10]);
  assert.equal(await p.textContent(".degete-cate"), "");
  await p.click(".deget-buton >> nth=0");
  await p.click(".mec-gata");
  assert.equal(await p.textContent(".degete-cate"), "9 sus, 1 jos");
  assert.equal(await count(p, ".is-hint"), 0);
  await p.click(".mec-gata");
  assert.equal(await count(p, '.deget-buton.is-hint[aria-pressed="true"]'), 1, "după două greșeli se arată un deget de culcat");
  await p.focus(".deget-buton >> nth=5");
  for (const key of ["Space", "Tab", "Enter", "Tab", "Space", "Space", "Space"]) await p.keyboard.press(key);
  assert.deepEqual([await up(), await drawn(), await p.textContent(".degete-cate")], [6, 6, "6 sus, 4 jos"]);
  const before = await barOf(p);
  await p.click(".mec-gata");
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("piața: sume greșite, bani luați înapoi, tejghea plină, bancnota trasă cu degetul și restul", async () => {
  const p = await page(SCREENS.telefon);
  const purse = (value) => p.click(`.piata-portofel [data-lei="${value}"]`);
  await openPractice(p, "bani-1", 1); // mărul: 3 lei, cu bancnote de 1 și 5
  await purse(5);
  await p.click(".mec-gata");
  assert.equal(await p.textContent(".piata-suma"), "Ai pus 5 lei");
  await p.click(".mec-gata");
  assert.equal(await count(p, ".piata-tejghea .is-hint"), 1, "prea mult: se arată ce se ia înapoi");
  await p.focus(".piata-tejghea .piata-ban");
  await p.keyboard.press("Enter");
  assert.equal(await p.textContent(".piata-suma"), "Ai pus 0 lei");
  assert.equal(await p.evaluate(() => document.activeElement.dataset.lei), "1", "tastatura nu se pierde");
  for (let i = 0; i < 12; i++) await purse(1);
  assert.equal(await count(p, ".piata-tejghea .piata-ban"), 8, "mai multe nu încap");
  assert.deepEqual(await layoutProblems(p), []);
  for (let i = 0; i < 6; i++) await p.click(".piata-tejghea .piata-ban >> nth=0");
  await p.click(".mec-gata");
  assert.equal(await count(p, '.piata-portofel .is-hint[data-lei="1"]'), 1, "prea puțin: se arată bancnota potrivită");
  const from = await p.locator('.piata-portofel [data-lei="1"]').boundingBox();
  const to = await p.locator(".piata-tejghea").boundingBox();
  await p.mouse.move(from.x + 20, from.y + 20);
  await p.mouse.down();
  await p.mouse.move(to.x + to.width - 30, to.y + 40, { steps: 6 });
  await p.mouse.up();
  assert.equal(await p.textContent(".piata-suma"), "Ai pus 3 lei");
  assert.equal(await p.locator(".luat, .is-lifted").count(), 0);
  let before = await barOf(p);
  await p.click(".mec-gata");
  await stepAfter(p, before);
  await openPractice(p, "bani-rest", 2); // mingea: 13 lei, plătită cu 20
  await purse(10);
  await purse(1);
  await purse(1);
  await purse(1); // prețul nu e restul
  await p.click(".mec-gata");
  assert.equal(await p.textContent(".piata-suma"), "Ai pus 13 lei");
  await p.click('.piata-tejghea [data-lei="10"]');
  await p.click('.piata-tejghea [data-lei="1"]');
  await purse(5);
  before = await barOf(p);
  await p.click(".mec-gata");
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("taie: pe linie cu degetul sau dintr-o atingere; nimeni nu primește două bucăți cât altul n-are niciuna", async () => {
  const p = await page(SCREENS.telefon);
  await openPractice(p, "impart", 3); // patru bucăți, doi prieteni
  await p.click(".taie-prieten >> nth=0");
  assert.equal(await count(p, ".taie-primita"), 0, "întâi se taie");
  const c = await p.locator(".taie-turta").boundingBox();
  const x = c.x + c.width / 2, y = c.y + c.height / 2;
  const line = () => p.getAttribute(".taie-turta", "aria-label");
  await drag(p, [[x, c.y + 8], [x, c.y + 20], [x, c.y + 40]]); // o zgârietură scurtă e o atingere: taie linia de acum
  assert.match(await line(), /2 din 2/);
  await drag(p, Array.from({ length: 12 }, (_, i) => [c.x + 8 + i * (c.width - 16) / 11, y + 4 * Math.sin(i)]));
  assert.equal(await count(p, ".taie-bucata"), 4);
  assert.deepEqual(await layoutProblems(p), []);
  const areas = await p.$$eval(".taie-bucata", (all) => all.map((b) => Math.round(b.getBoundingClientRect().width * b.getBoundingClientRect().height)));
  assert.ok(Math.max(...areas) - Math.min(...areas) < 200, `bucăți egale: ${areas}`);
  const piece = await p.locator(".taie-bucata:not(:disabled) >> nth=0").boundingBox();
  const friend = await p.locator(".taie-prieten >> nth=1").boundingBox();
  await drag(p, [[piece.x + piece.width / 2, piece.y + piece.height / 2], [piece.x + 60, piece.y + 90], [friend.x + friend.width / 2, friend.y + friend.height / 2]]);
  assert.equal(await p.getAttribute(".taie-prieten >> nth=1", "aria-label"), "Hopi: o bucată");
  await p.click(".taie-prieten >> nth=1");
  await p.click(".taie-prieten >> nth=1"); // a treia pentru Hopi: nu
  assert.equal(await p.getAttribute(".taie-prieten >> nth=1", "aria-label"), "Hopi: două bucăți");
  assert.equal(await count(p, ".taie-prieten.is-hint"), 1, "se vede cine mai are de primit");
  await p.click(".taie-prieten >> nth=0");
  let before = await barOf(p);
  await p.click(".taie-bucata:not(:disabled)"); // atinsă, bucata merge la cine are mai puține
  await stepAfter(p, before);
  // numai din tastatură
  await openPractice(p, "impart", 2);
  before = await barOf(p);
  await p.focus(".taie-turta");
  for (const key of ["Enter", "Space", "Enter", "Space", "Enter", "Space"]) await p.keyboard.press(key); // două tăieturi, patru felii
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

// Ce s-a cerut să se audă, fără adresă și versiune: „sunete-casa-p1”, „sunet-usa”…
const clips = (p) => p.evaluate(() => window.spoken.map((s) => s.match(/([^/]+)\.mp3/)[1]));

// Replicile noi primesc voce abia la publicare; aici, redarea e oricum înlocuită, deci ajunge ca manifestul să le știe.
const withVoices = (p, id) => p.route(/manifeste\/romana-3-4\.json/, async (route) => {
  const json = await (await route.fetch()).json();
  for (let n = 1; n <= 5; n++) for (const name of [`${id}-${n}`, `${id}-${n}-q`, `${id}-p${n}`, `${id}-p${n}-d`]) json.invata.feminin[`${name}.mp3`] ||= "0000000000";
  await route.fulfill({ json });
});

test("ascultă: sunetul vine după replică, se aude din nou oricând și după o greșeală; merge și din tastatură", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await withVoices(p, "sunete-casa");
  await openScreen(p, "sunete-casa", 1); // cineva bate la ușă
  await p.waitForFunction(() => window.spoken.length >= 2);
  assert.deepEqual((await clips(p)).slice(-2), ["sunete-casa-p1", "sunet-usa"]);
  assert.equal((await p.textContent(".difuzor")).trim(), "🔊", "difuzorul nu arată răspunsul");
  assert.doesNotMatch(await p.textContent("#ask"), /ușă|bătaia/, "nici balonul");
  for (const press of [() => p.click(".difuzor"), async () => { await p.focus(".difuzor"); await p.keyboard.press("Enter"); }]) {
    await p.evaluate(() => { window.spoken.length = 0; });
    await press();
    await p.waitForFunction(() => window.spoken.length === 1);
    assert.deepEqual(await clips(p), ["sunet-usa"]);
  }
  await p.evaluate(() => { window.spoken.length = 0; });
  await p.click("#game-lio");
  await p.waitForFunction(() => window.spoken.length === 2);
  assert.deepEqual(await clips(p), ["sunete-casa-p1", "sunet-usa"], "Lio, atins, spune și sunetul");
  await p.evaluate(() => { window.spoken.length = 0; });
  await p.click('.choice:has-text("pasărea")');
  await p.waitForFunction(() => window.spoken.length === 3);
  assert.deepEqual((await clips(p)).slice(1), ["sunete-casa-p1", "sunet-usa"]);
  const before = await barOf(p);
  await p.focus('.choice:has-text("bătaia")');
  await p.keyboard.press("Space");
  assert.equal(await p.textContent("#ask"), "Da, cineva bate la ușă!", "după răspuns, Lio spune ce a fost");
  await stepAfter(p, before);
  // explicația: întâi Lio, apoi sunetul, cu butonul lui
  await openScreen(p, "sunete-casa", -7);
  await p.waitForFunction(() => window.spoken.some((s) => s.includes("/sunete/")));
  await p.evaluate(() => { window.spoken.length = 0; });
  await p.click(".sunet-iar");
  assert.match((await clips(p))[0], /^sunet-/);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ascultă: cu sunetul oprit, difuzorul arată lucrul (și pe loc, când se oprește), deci se poate merge cinstit mai departe", async () => {
  const p = await page(SCREENS.telefon);
  await openScreen(p, "sunete-casa", 1);
  await p.click(".sound-btn");
  assert.equal((await p.textContent(".difuzor")).trim(), "🚪");
  assert.match(await p.getAttribute(".difuzor", "aria-label"), /bătaia în ușă/);
  await p.click(".sound-btn");
  assert.equal((await p.textContent(".difuzor")).trim(), "🔊");
  await p.click(".sound-btn");
  await p.evaluate(() => { window.spoken.length = 0; });
  for (const { variante } of CONTENT.lectii.find((l) => l.id === "sunete-casa").practica) {
    const before = await barOf(p);
    const pic = (await p.textContent(".difuzor")).trim();
    assert.equal(pic, variante[0].split(" ")[0]);
    await p.locator(".choice", { hasText: pic }).click();
    await stepAfter(p, before);
    await p.waitForFunction((old) => !document.querySelector(".is-right") && document.querySelector(".difuzor")?.textContent.trim() !== old, pic);
  }
  assert.deepEqual(await p.evaluate(() => window.spoken), [], "nu se aude nimic");
  await openAt(p, "en-sunete", 14, "invata");
  assert.equal(await p.textContent(".difuzor"), "🍟", "la un cuvânt englezesc, imaginea lui");
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ascultă: dacă sunetul nu vine de pe internet, difuzorul arată lucrul, ca la sunet oprit; când vine, e iar difuzor", async () => {
  const p = await page(SCREENS.telefon, false);
  let offline = true;
  await p.route(/sunet-usa\.mp3/, (route) => offline ? route.abort() : route.continue());
  await openScreen(p, "sunete-casa", 1);
  await p.click(".difuzor"); // fără să aștepte replica
  await p.waitForFunction(() => document.querySelector(".difuzor").textContent.trim() === "🚪");
  assert.match(await p.getAttribute(".difuzor", "aria-label"), /bătaia în ușă/);
  assert.equal(await p.locator("#area .choice:disabled").count(), 0);
  offline = false;
  await p.click(".difuzor");
  await p.waitForFunction(() => document.querySelector(".difuzor").textContent.trim() === "🔊");
  await p.waitForSelector(".difuzor.e-suna");
  await p.context().close();
});

test("ascultă: la explicație, butonul sunetului dispare cu sunetul oprit și se întoarce cu el", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await openScreen(p, "sunete-casa", -7);
  assert.ok(await p.isVisible(".sunet-iar"));
  await p.click(".sound-btn");
  assert.ok(!await p.isVisible(".sunet-iar"));
  await p.click(".sound-btn");
  assert.ok(await p.isVisible(".sunet-iar"));
  await p.context().close();
});

test("engleză: la „Sh, ch, th” Lio spune ce au în comun cuvintele, iar la sortare spune fiecare cuvânt", async () => {
  const p = await page(SCREENS.telefon);
  const lesson = CONTENT.lectii.find((l) => l.id === "en-sunete");
  await openScreen(p, "en-sunete", -11);
  const word = (await p.textContent(".word")).trim();
  const entry = lesson.words.find((w) => w.en === word);
  assert.equal(await p.textContent(".word .grup"), entry.grup);
  await p.waitForFunction((nota) => document.querySelector("#ask").textContent === nota, entry.nota);
  await openScreen(p, "en-sunete", 5);
  assert.equal(await p.textContent("#ask"), lesson.sort.scris);
  for (let i = 0; i < 5; i++) {
    const item = (await p.textContent(".piece-big .opt-text")).trim();
    await p.waitForFunction((clip) => window.spoken.at(-1)?.includes(clip), `/en-${item}.mp3`);
    const side = lesson.sort.groups.findIndex((g) => g.items.some((x) => x.endsWith(` ${item}`)));
    await p.locator(".bin").nth(side).click();
    if (i < 4) await p.waitForFunction((old) => { const now = document.querySelector(".piece-big:not(.is-gone) .opt-text"); return now && now.textContent.trim() !== old; }, item);
  }
  await p.waitForSelector(".final-actions");
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("ordonare: locurile nu se mută și nu își schimbă mărimea cât se umplu, nici cu cele mai lungi cuvinte", async () => {
  for (const size of [[320, 568], [360, 640], [568, 320], [768, 1024], [1280, 800]]) {
    const p = await page(size);
    for (const id of ["en-zile", "en-luni", "en-numere-20", "spal-dinti", "en-clasa", "copacul"]) {
      const lesson = CONTENT.lectii.find((l) => l.id === id);
      await openScreen(p, id, (lesson.practica || []).length + 1);
      await settled(p);
      const boxes = () => p.$$eval(".order-slot", (all) => all.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }));
      const before = await boxes();
      assert.deepEqual(await layoutProblems(p), [], `${id} ${size}`);
      for (const item of lesson.order.items.slice(0, -1)) {
        await p.evaluate((x) => [...document.querySelectorAll(".order-item")].find((b) => b.dataset.item === x).click(), item);
        assert.deepEqual(await boxes(), before, `${id} ${size}, după ${item}`);
      }
      await settled(p);
      assert.deepEqual(await layoutProblems(p), [], `${id} ${size}, plin`);
    }
    await p.context().close();
  }
});

test("lauda: cuvântul englezesc și lauda au punct între ele", async () => {
  const p = await page(SCREENS.telefon);
  await openScreen(p, "en-sunete", 1);
  await p.locator(".choice", { hasText: /^ship$/ }).click();
  assert.match(await p.textContent("#ask"), /^ship\. \p{Lu}.*!$/u);
  await p.context().close();
});

test("ascultă: cuvântul englezesc se aude, dar nu se scrie în balon", async () => {
  const p = await page(SCREENS.telefon);
  await openAt(p, "en-sunete", 13, "invata");
  assert.doesNotMatch(await p.textContent("#ask"), /three/);
  assert.equal(await p.getAttribute(".choices", "lang"), "en");
  assert.deepEqual((await p.$$eval(".choice", (all) => all.map((n) => n.textContent))).sort(), ["she", "three", "tree"]);
  await p.context().close();
});

test("ascultă: vocea și sunetul adevărat nu se suprapun (un singur element audio), iar Lio nu dă din gură la sunet", async () => {
  const p = await page(SCREENS.telefon, false);
  await p.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.players = (window.players || new Set()).add(this); return play.call(this); };
  });
  await openScreen(p, "sunete-casa", 1);
  await p.click(".difuzor");
  await p.waitForSelector(".difuzor.e-suna");
  assert.equal(await p.locator("#game-lio.is-talking").count(), 0);
  assert.equal(await p.evaluate(() => { // replica taie sunetul pe loc
    document.querySelector("#game-lio").click();
    return document.querySelectorAll(".e-suna").length;
  }), 0);
  assert.equal(await p.evaluate(() => window.players.size), 1);
  await p.context().close();
});

test("sunete: fiecare fișier se aude, nu e distorsionat și diferă clar de celelalte", async () => {
  const p = await page(SCREENS.telefon);
  await blank(p);
  const files = readdirSync(join(BUILT, "assets/audio/sunete/feminin"));
  assert.ok(files.length >= 9);
  const heard = await p.evaluate(async (names) => {
    const BANDS = [150, 300, 600, 1200, 2400, 4800];
    const out = {};
    for (const name of names) {
      const bytes = await (await fetch(`assets/audio/sunete/feminin/${name}`)).arrayBuffer();
      const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes);
      const render = async (type, frequency) => {
        const context = new OfflineAudioContext(1, sound.length, 44100);
        const source = new AudioBufferSourceNode(context, { buffer: sound });
        source.connect(new BiquadFilterNode(context, { type, frequency, Q: 1.4 })).connect(context.destination);
        source.start();
        return (await context.startRendering()).getChannelData(0);
      };
      const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
      const x = sound.getChannelData(0).slice(); // copie: Firefox ia datele înapoi când sunetul pornește
      const step = 441 * 2;
      const levels = Array.from({ length: Math.floor(x.length / step) }, (_, i) => rms(x, i * step, (i + 1) * step));
      const top = Math.max(...levels);
      const bands = [];
      for (const f of BANDS) bands.push(rms(await render("bandpass", f)));
      const phone = rms(await render("highpass", 450));
      const sum = Math.hypot(...bands);
      out[name.slice(6, -4)] = {
        seconds: sound.duration, peak: x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), start: x.findIndex((v) => Math.abs(v) > 0.02) / 44100,
        top, phone, clipped: x.reduce((n, v) => n + (Math.abs(v) > 0.985), 0), dc: Math.abs(x.reduce((s, v) => s + v, 0) / x.length),
        // semnătura: cum e împărțită energia pe înălțimi, cât timp sună și câte bătăi are pe secundă
        mark: [...bands.map((b) => b / sum), levels.filter((l) => l > top / 8).length / levels.length,
          levels.filter((l, i) => l > top / 4 && l > 2 * (levels[i - 1] || 0)).length / sound.duration / 4],
      };
    }
    return out;
  }, files);
  for (const [name, s] of Object.entries(heard)) {
    const told = `${name}: ${JSON.stringify(s)}`;
    assert.ok(s.seconds > 1.5 && s.seconds < 5.5, told);
    assert.ok(s.start > 0.4 && s.start < 0.75, `joaca.js sare peste primele 0,4 secunde; ${told}`);
    assert.ok(s.top > 0.1 && s.phone > 0.03, `prea încet; ${told}`);
    assert.ok(s.peak < 0.985 && !s.clipped && s.dc < 0.005, `distorsionat; ${told}`);
  }
  const names = Object.keys(heard);
  const near = names.flatMap((a, i) => names.slice(i + 1).map((b) => [Math.hypot(...heard[a].mark.map((v, k) => v - heard[b].mark[k])), a, b])).sort((a, b) => a[0] - b[0]);
  if (process.env.SUNETE) console.log(heard, near.slice(0, 8));
  assert.ok(near[0][0] > 0.25, `se aseamănă: ${near[0]}`);
  await p.context().close();
});

test("engleză: variantele care sunt doar imagini au nume pentru cititoarele de ecran, care nu se văd; propozițiile încep cu literă mare", async () => {
  const p = await page(SCREENS.telefon);
  for (const [id, round, wanted] of [["en-mancare", 3, /^(măr|pâine|lapte|ou|brânză|banană)$/], ["en-cate", 3, / (pere|portocale|lămâi)$/], ["en-animale", 3, /^[a-zăâîșț]+$/]]) {
    await openAt(p, id, round, "invata");
    const names = await p.$$eval(".choice", (all) => all.map((n) => n.getAttribute("aria-label")));
    assert.equal(new Set(names).size, 3, id);
    for (const name of names) {
      assert.match(name || "", wanted, id);
      assert.ok(!(await p.locator("#game").innerText()).includes(name), "nu se vede");
    }
    assert.deepEqual(await p.$$eval(".choice [title], .choice[title]", (all) => all.length), 0);
  }
  await openAt(p, "en-prezint", 0, "invata");
  assert.match(await p.textContent(".word"), /^(How are you\?|I am fine|I am seven)$/);
  for (const lesson of CONTENT.obisnuite) for (const w of lesson.words || []) if (/^\p{Lu}/u.test(w.ro)) assert.match(w.scris || w.en, /^[A-Z]/, w.en);
  await p.context().close();
});

test("mecanici: ecranul de acum rămâne după reîncărcare, iar accesibilitatea e bună (axe)", async () => {
  const p = await page(SCREENS.telefon);
  for (const [id, n] of [["litere-1", 2], ["ceas-fix", 1], ["ceas-fix", 3], ["en-ora", 1],
    ["tare-incet", 2], ["astept-randul", 1], ["furios-respir", 1], ["respir-leu", 1], ["zece-degete", 1], ["bani-1", 3], ["bani-rest", 4], ["impart", 2], ["en-sunete", 2], ["en-sunete", 4], ["citesc-doua", 3],
    ["spal-dinti", 2], ["semne-rutiere", 1], ["greu-usor", 1], ["doi-cate-doi", 1], ["tabla-2", 2], ["semne", 1]]) {
    await openScreen(p, id, n);
    const before = [await barOf(p), await p.textContent("#ask")];
    await p.reload();
    await p.waitForSelector("#area:not(.is-new) button");
    assert.deepEqual([await barOf(p), await p.textContent("#ask")], before);
    await p.addScriptTag({ path: AXE });
    const bad = await p.evaluate(async () => (await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations
      .map((v) => `${v.id}: ${v.nodes[0].target}`));
    assert.deepEqual(bad, [], id);
  }
  await p.context().close();
});

test("citește: vagonul se trage sau se atinge la rând, vocea spune cuvântul abia după răspuns, iar greșeala nu îl dă de gol", async () => {
  for (const size of [SCREENS["telefon mic"], [568, 320], [844, 390], SCREENS["tabletă"]]) {
    const p = await page(size);
    await openPractice(p, "citesc-trei", 2); // R-A-C
    const said = () => p.evaluate(() => document.querySelector("#ask").textContent);
    const linked = () => p.locator(".citeste-tren .is-full").count();
    const before = await barOf(p);
    assert.deepEqual(await layoutProblems(p), []);
    await p.locator(".tren-vagon").nth(2).click(); // nu e la rând: nu se leagă și nu e o greșeală
    assert.equal(await linked(), 0);
    assert.equal(await p.locator(".is-wrong").count(), 0);
    const [from, to] = await p.evaluate(() => [".tren-vagon", ".citeste-tren"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
    await drag(p, [from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], to]);
    assert.equal(await linked(), 1);
    await p.locator(".tren-vagon").nth(1).click();
    assert.equal(await p.locator(".choice").count(), 0, "variantele vin după ce trenul e întreg");
    await p.locator(".tren-vagon").nth(2).click();
    await p.waitForSelector(".choice");
    await settled(p);
    assert.deepEqual(await layoutProblems(p), []);
    assert.equal(await p.getAttribute(".citeste-tren", "aria-label"), "Trenul: RAC");
    assert.equal(await p.textContent("#area .choices").then((t) => /[a-z]/i.test(t)), false, "numele imaginilor nu se văd");
    assert.ok(await p.evaluate(() => Joaca.textOf("acum-alege")), "îndemnul care vine odată cu variantele are text");
    await p.locator('.choice[aria-label="rață"]').click();
    assert.doesNotMatch(await said(), /rac/i);
    assert.equal(await barOf(p), before);
    await p.locator('.choice[aria-label="rac"]').click();
    await p.waitForFunction(() => /^Rac!/.test(document.querySelector("#ask").textContent));
    await stepAfter(p, before);
    assert.deepEqual(p.problems, []);
    await p.context().close();
  }
});

test("răspunsul bun, când se mărește, rămâne pe ecran, oricare ar fi locul lui, și pe telefonul drept, și culcat", async () => {
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [844, 340], [820, 1180]]) for (const id of ["trecere", "semafor", "capitale"]) {
    const p = await page([width, height]);
    await open(p, id, "invata");
    while (!(await p.locator(".choice").count())) {
      await p.locator("#area button:not(:disabled):not(.is-old)").first().click();
      await p.waitForSelector("#area:not(.is-new) button:not(:disabled):not(.is-old)");
    }
    const out = await p.evaluate(() => [...document.querySelectorAll(".choice")].map((c) => {
      c.classList.add("is-right");
      c.style.animation = c.style.transition = "none";
      const r = c.getBoundingClientRect();
      c.classList.remove("is-right");
      return r.left < 0 || r.right > innerWidth ? `${c.textContent}: ${Math.round(r.left)}–${Math.round(r.right)}` : "";
    }).filter(Boolean));
    assert.deepEqual(out, [], `${id}, ${width}x${height}`);
    await p.context().close();
  }
});

test("lecțiile de citit încap întregi și pe telefonul mic culcat (568 × 320), cu difuzorul balonului", { timeout: 200000 }, async () => {
  for (const id of ["citesc-doua", "citesc-silabe", "citesc-trei", "citesc-mama", "b-d-cuvinte", "raspund-propozitie"]) {
    const p = await page([568, 320]);
    await playLesson(p, CONTENT.lectii.find((l) => l.id === id), false);
    await p.context().close();
  }
});

test("telefon culcat: orice explicație, întrebare sau replică a unei lecții încape în balon, cu difuzorul lui, sub bara de sus", async () => {
  const lines = CONTENT.lectii.flatMap((l) => [
    ...(l.facts || []).flatMap((f, i) => [[`${l.id}-${i + 1}`, f.teach], [`${l.id}-${i + 1}-q`, f.ask], [`${l.id}-${i + 1}-d`, f.gata]]),
    ...(l.practica || []).flatMap((s, i) => [[`${l.id}-p${i + 1}`, s.say], [`${l.id}-p${i + 1}-d`, s.gata]]),
    ...(l.words || []).map((w, i) => [`${l.id}-${i + 1}`, w.nota]),
    [`${l.id}-final`, (l.sort || l.order || {}).scris || (l.sort || l.order || {}).ask],
  ]).filter(([, text]) => text);
  assert.ok(lines.length > 1000, `doar ${lines.length} replici`);
  const wrong = [];
  for (const size of [[568, 320], [640, 360], SCREENS["telefon culcat"], [664, 390], SCREENS["telefon culcat, scund"]]) {
    const p = await page(size);
    await open(p, "ferma", "invata");
    await settled(p);
    wrong.push(...await p.evaluate(async (all) => {
      const ask = document.querySelector("#ask");
      const lio = document.querySelector(".game-lio");
      const bar = document.querySelector(".game-bar").getBoundingClientRect().bottom;
      const found = [];
      for (const [id, text] of all) {
        ask.textContent = text;
        ask.classList.toggle("ask-long", text.length > 95); // ca în joaca.js
        const below = ask.getBoundingClientRect().bottom - Math.min(0, parseFloat(getComputedStyle(ask, "::after").bottom)) - innerHeight;
        const face = lio.getBoundingClientRect();
        if (below > 0) found.push(`${innerWidth}: ${id} e tăiat jos cu ${Math.round(below)} px`);
        if (face.top < bar - 1) found.push(`${innerWidth}: ${id} îl urcă pe Lio peste bară`);
        if (face.height < 40) found.push(`${innerWidth}: ${id} îl face pe Lio de ${Math.round(face.height)} px`);
        if (document.querySelector("#game").scrollHeight > innerHeight + 1) found.push(`${innerWidth}: ${id} face pagina mai înaltă decât ecranul`);
      }
      return found;
    }, lines));
    await p.context().close();
  }
  assert.deepEqual(wrong, []);
});

test("citește: după o greșeală, Lio confirmă cuvântul ales, nu explică altul; fără `gata`, explicația se aude din nou", async () => {
  for (const [id, n, line] of [["citesc-doua", 1, /^Un! /], ["citesc-mama", 0, /tobă! /], ["b-d-cuvinte", 1, /^Duș! /], ["ferma", 1, null]]) {
    const lesson = CONTENT.lectii.find((l) => l.id === id);
    const fact = lesson.facts[n];
    for (const mistake of [true, false]) {
      const p = await page(SCREENS.telefon);
      await blank(p);
      const order = [[n, ...[0, 1, 2].filter((x) => x !== n)], [3, 4, 5]];
      await p.evaluate(([game, o]) => sessionStorage.setItem("iamlio-in-joc", JSON.stringify({ id: game, round: 3, mistakes: 0, more: { order: o, again: [] } })), [id, order]);
      await open(p, id, "invata");
      const text = (o) => o.replace(/^[^\p{L}]+/u, "");
      const pickOne = (o) => p.locator(".choice").filter({ hasText: new RegExp(`^[^\\p{L}]*${text(o)}$`, "u") }).click();
      if (mistake) await pickOne(fact.options[1]);
      await p.evaluate(() => { window.after = []; new MutationObserver(() => window.after.push(document.querySelector("#ask").textContent)).observe(document.querySelector("#ask"), { childList: true, subtree: true }); });
      await pickOne(fact.options[0]);
      await p.waitForFunction(() => window.after.length);
      const said = await p.evaluate(() => window.after[0]);
      if (line) {
        assert.equal(said, fact.gata);
        assert.match(said, line);
      } else assert.equal(said === fact.teach, mistake, said);
      await p.context().close();
    }
  }
});

test("citește: trenul stă pe loc cât se leagă vagoanele, iar la sfârșit cuvântul nu se face mai mic", async () => {
  for (const size of [SCREENS["telefon mic"], SCREENS["telefon cu bare"], [568, 320], [768, 1024], SCREENS.calculator]) for (const [id, n] of [["citesc-mama", 5], ["citesc-trei", 1]]) {
    const p = await page(size);
    await openPractice(p, id, n);
    const at = () => p.evaluate(() => ({ x: [".tren-loco", ...[1, 2, 3].map((i) => `.citeste-tren > :nth-child(${i + 1})`)].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().x)),
      size: parseFloat(getComputedStyle(document.querySelector(".citeste-tren .tren-cuvant")).fontSize) }));
    const before = await at();
    for (const i of [0, 1]) {
      await p.locator(".tren-vagon").nth(i).click();
      assert.deepEqual((await at()).x, before.x, `${id} ${size}, după vagonul ${i + 1}`);
    }
    await p.locator(".tren-vagon").nth(2).click();
    await p.waitForSelector(".choice");
    assert.ok((await at()).size >= before.size, `${id} ${size}`);
    await p.context().close();
  }
});

test("citește: când vin variantele, trenul alunecă la locul nou, nu sare", async () => {
  for (const [id, n] of [["b-d-cuvinte", 1], ["citesc-mama", 1]]) {
    const p = await page(SCREENS.telefon);
    await p.emulateMedia({ reducedMotion: "no-preference" });
    await openPractice(p, id, n);
    await p.evaluate(() => { // unde e trenul cu o clipă înainte să fie întreg și imediat după
      const train = document.querySelector(".citeste-tren");
      const y = () => train.getBoundingClientRect().y;
      let last = y();
      const frame = () => { if (!window.jump) { last = y(); requestAnimationFrame(frame); } };
      frame();
      new MutationObserver(() => { if (train.classList.contains("e-legat")) window.jump ||= [last, y(), train.getAnimations().length]; }).observe(train, { attributes: true });
    });
    for (const wagon of await p.locator(".tren-vagon").all()) { await wagon.click(); await p.waitForTimeout(500); }
    await p.waitForSelector(".choice");
    const [before, after, moves] = await p.evaluate(() => window.jump);
    assert.ok(Math.abs(before - after) < 3, `${id}: ${before} → ${after}`);
    assert.ok(moves > 0, id);
    await p.context().close();
  }
});

test("citește: numai din tastatură, iar la repetat propoziția vin întâi „Am spus!”, apoi imaginile", async () => {
  const p = await page(SCREENS.telefon);
  await openPractice(p, "citesc-doua", 1); // A-M, fără variante
  let before = await barOf(p);
  await p.locator(".tren-vagon").first().focus();
  await p.keyboard.press("Enter");
  await p.keyboard.press("Space"); // focusul a trecut singur pe vagonul următor
  await p.waitForSelector(".citeste-gata:focus");
  await p.keyboard.press("Enter");
  await stepAfter(p, before);
  await openPractice(p, "raspund-propozitie", 1);
  before = await barOf(p);
  assert.equal(await p.locator(".choice").count(), 0);
  await p.focus(".citeste-gata");
  await p.keyboard.press("Enter");
  await p.waitForSelector(".choice:focus");
  await settled(p);
  assert.deepEqual(await layoutProblems(p), []);
  await p.addScriptTag({ path: AXE });
  assert.deepEqual(await p.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.map((v) => v.id)), []);
  await p.focus('.choice[aria-label="vaca miroase o floare"]');
  await p.keyboard.press("Enter");
  await stepAfter(p, before);
  assert.deepEqual(p.problems, []);
  await p.context().close();
});

test("lecții: conținut complet pentru fiecare materie și vârstă, cu voce pentru toate replicile", () => {
  for (const subject of CONTENT.materii) for (const age of ["3-4", "5-6", "7-8"]) {
    assert.ok(CONTENT.lectii.filter((l) => l.subject === subject.id && l.age === age).length >= 2, `${subject.id} ${age}`);
  }
  const old = (
    "opuse obiecte vocale corect parti pana5 forme-obiecte comparam adunare inmultire timp en-animale en-culori en-familie en-mancare en-salut en-scoala anotimpuri locuri romania pamant capitale continente simturi ferma plante hrana corp grupe").split(" "); // id-urile publicate rămân
  for (const id of old) assert.ok(CONTENT.obisnuite.some((l) => l.id === id), id);
  assert.ok(CONTENT.obisnuite.length >= 29, "nicio lecție veche nu s-a pierdut la împărțirea pe fișiere");
  const audio = (folder, id) => existsSync(join(BUILT, "assets/audio", folder, "feminin", `${id}.mp3`));
  const missing = [];
  for (const l of CONTENT.obisnuite) {
    assert.ok([6, ...(l.age === "3-4" ? [4] : []), ...(l.id === "en-zile" ? [7] : [])].includes((l.facts || l.words).length), l.id);
    for (const f of l.facts || []) assert.equal(new Set(f.options).size, f.options.length, `${l.id}: ${f.ask}`);
    if (l.sort) {
      const items = l.sort.groups.flatMap((g) => g.items);
      assert.equal(new Set(items).size, items.length, l.id);
    }
    (l.facts || []).forEach((f, i) => { for (const id of [`${l.id}-${i + 1}`, `${l.id}-${i + 1}-q`, ...(f.gata ? [`${l.id}-${i + 1}-d`] : [])]) if (!audio("invata", id)) missing.push(id); });
    (l.words || []).forEach((w) => { const id = w.en.toLowerCase().replace(/'/g, "").replace(/ /g, "-"); if (!audio("engleza", `en-${id}`)) missing.push(`en-${id}`); if (!audio("invata", `cum-${id}`)) missing.push(`cum-${id}`); });
    (l.words || []).forEach((w, i) => { if (w.nota && !audio("invata", `${l.id}-${i + 1}`)) missing.push(`${l.id}-${i + 1}`); });
    for (const x of [...(l.facts || []), ...(l.practica || [])]) if (x.sunet && !audio("sunete", `sunet-${x.sunet}`)) missing.push(`sunet-${x.sunet}`);
    (l.practica || []).forEach((s, i) => { for (const id of [`${l.id}-p${i + 1}`, ...(s.gata ? [`${l.id}-p${i + 1}-d`] : [])]) if (!audio("invata", id)) missing.push(id); });
    if ((l.sort || l.order) && !audio("invata", `${l.id}-final`)) missing.push(`${l.id}-final`);
  }
  // Replicile noi primesc voce la publicare: acolo (NORMAL=true) nu are voie să lipsească nimic. În verificarea de dinainte
  // pot lipsi doar cele care nu sunt încă nici în manifest; dacă manifestul le știe, fișierul s-a pierdut.
  const known = Object.assign({}, ...["invata", "engleza"].map((f) => JSON.parse(readFileSync(join(BUILT, "assets/audio", f, "manifest.json"), "utf-8")).feminin));
  assert.deepEqual(process.env.NORMAL === "true" ? missing : missing.filter((id) => known[`${id}.mp3`]), []);
});

test("acasă: trei uși, stelele strânse dau abțibilduri, iar legăturile vechi duc la bibliotecă", async () => {
  const p = await page(SCREENS.telefon);
  await p.goto(`${BASE}/`);
  assert.deepEqual(await p.$$eval(".door", (d) => d.map((x) => new URL(x.href).pathname)), ["/povesti/", "/jocuri/", "/invata/"]);
  assert.equal(await p.locator(".sticker.is-mine").count(), 0);
  await open(p, "animale");
  for (let i = 0; i < 5; i++) {
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n && document.querySelector(".choice:not(:disabled)") && !document.querySelector(".is-right"), i);
    await p.click(await rightAnimal(p));
  }
  await p.waitForSelector(".final-sticker");
  await p.goto(`${BASE}/`);
  assert.equal(await p.textContent("#total"), "3");
  assert.equal(await p.locator(".sticker.is-mine").count(), 1);
  await p.goto(`${BASE}/?categorie=de-culcare`);
  await p.waitForURL(/\/povesti\/\?categorie=de-culcare/);
  await p.waitForSelector('.chip[data-value="de-culcare"][aria-pressed="true"]');
  assert.match(p.url(), /\/povesti\/\?categorie=de-culcare/, "filtrele rămân pe adresa bibliotecii");
});

// ---------- aspectul: scena, iconițele 3D, sunetele ----------

test("iconițe: fiecare emoji din jocuri și lecții are imaginea lui 3D, iar lista se potrivește cu fișierele", () => {
  const code = readFileSync(join(BUILT, "assets/js/iconite.js"), "utf-8");
  const list = [...code.match(/var CODES = \(([\s\S]*?)\)\.split/)[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("").split(" ");
  const files = readdirSync(join(BUILT, "assets/img/iconite")).filter((f) => f.endsWith(".webp")).map((f) => f.slice(0, -5));
  assert.deepEqual([...list].sort(), files.sort());
  const used = ["assets/lectii", "assets/jocuri"].flatMap((d) => readdirSync(join(BUILT, d)).map((f) => `${d}/${f}`)).concat(["assets/js/jocuri.js", "assets/js/runde.js", "assets/js/imagini.js", "assets/js/invata.js", "assets/js/tehnici.js", "assets/js/mecanici.js", "assets/js/iamlio.js"]).flatMap((f) =>
    readFileSync(join(BUILT, f), "utf-8").match(/[\u{1F000}-\u{1FAFF}\u2600-\u26FF\u2702-\u27BF\u2B50](?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*/gu) || []);
  const code3d = (e) => [...e.replace(/\uFE0F/g, "")].map((c) => c.codePointAt(0).toString(16)).join("-");
  assert.deepEqual([...new Set(used)].filter((e) => !/[★☆♥♡✕]/.test(e) && !list.includes(code3d(e))), []);
});

for (const [name, size] of Object.entries(SCREENS)) {
  test(`acasă, ${name}: scena încape, tot ce se atinge răspunde, ziua și noaptea sunt accesibile`, async () => {
    const p = await page(size);
    const missing = [];
    p.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/api/")) missing.push(r.url()); });
    await p.goto(`${BASE}/`);
    await p.waitForSelector(".sticker");
    const outside = await p.evaluate(() => [...document.querySelectorAll(".door, .astru, .sound-btn, .menu-lio, .titlu, .lio-spune, .door-text")]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || !r.width || e.scrollWidth > e.clientWidth + 2; })
      .map((e) => e.className));
    assert.deepEqual(outside, []);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "pagina nu se mișcă lateral");
    const covered = await p.evaluate(() => [...document.querySelectorAll(".door, .astru, .sound-btn, .menu-lio, .prieten")].filter((e) => {
      e.scrollIntoView({ block: "center" });
      const r = e.getBoundingClientRect();
      return !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }).map((e) => e.className));
    assert.deepEqual(covered, [], "se poate atinge fiecare personaj");
    for (const friend of ["pufi", "mia", "hopi"]) await p.click(`.${friend}`);
    await p.click("#menu-lio");
    assert.match((await p.evaluate(() => window.spoken)).pop(), /lumea/);
    await p.addScriptTag({ path: AXE });
    for (let i = 0; i < 2; i++) {
      const bad = await p.evaluate(async () => (await window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations.map((v) => `${v.id}: ${v.nodes[0].target}`));
      assert.deepEqual(bad, []);
      const label = await p.getAttribute("#astru", "aria-label");
      await p.click("#astru");
      assert.notEqual(await p.getAttribute("#astru", "aria-label"), label);
    }
    assert.deepEqual(missing, []);
    assert.deepEqual(p.problems, []);
  });
}

test("acasă, cu animații: baloanele se sparg, scânteile dispar singure, iar ușa deschide pagina", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await context.newPage();
  const problems = [];
  p.on("pageerror", (e) => problems.push(e.message));
  await p.goto(`${BASE}/`);
  await p.locator(".balon").first().dispatchEvent("click");
  assert.equal(await p.locator(".balon.spart").count(), 1);
  assert.equal(await p.locator("canvas.fx").count(), 1);
  await p.waitForSelector("canvas.fx", { state: "detached" });
  await p.click(".door-invata");
  await p.waitForURL(/\/invata\/$/);
  await p.goBack();
  await p.waitForSelector(".door-invata:not(.se-deschide)");
  assert.deepEqual(problems, []);
  await context.close();
});

test("difuzorul oprește tot: sunetele și vocea lui Lio, pe toate paginile, iar în joc se vede că sunetul e oprit", async () => {
  const p = await page(SCREENS.telefon);
  await p.goto(`${BASE}/`);
  assert.equal(await p.getAttribute(".sound-btn", "aria-pressed"), "true");
  assert.match(await p.getAttribute(".sound-btn", "aria-label"), /vocea lui Lio/);
  await p.click(".sound-btn");
  await p.click("#menu-lio");
  await p.waitForTimeout(300);
  assert.deepEqual(await p.evaluate(() => window.spoken), [], "Lio tace pe prima pagină");
  for (const path of ["", "povesti/", "jocuri/", "invata/"]) {
    await p.goto(`${BASE}/${path}`);
    await p.waitForSelector('.sound-btn[aria-pressed="false"]');
  }
  await p.goto(`${BASE}/jocuri/#animale`);
  await p.waitForSelector(".choice");
  assert.deepEqual(await p.evaluate(() => window.spoken), [], "Lio tace în joc");
  assert.ok((await p.textContent("#ask")).length > 5, "întrebarea rămâne scrisă");
  await p.click("#game-sound .sound-btn"); // pornit din joc: Lio spune întrebarea
  await p.waitForFunction(() => window.spoken.length > 0);
  assert.equal(await p.getAttribute("#game-sound .sound-btn", "aria-pressed"), "true");
  await p.click("#back");
  await p.waitForSelector("#sunete .sound-btn");
  assert.equal(await p.getAttribute("#sunete .sound-btn", "aria-pressed"), "true", "butonul din meniu știe și el");
  assert.deepEqual(p.problems, []);
});

test("acasă: literele titlului, cât cad, nu fură atingerea difuzorului", async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } }); // cu animații
  const p = await context.newPage();
  await p.goto(`${BASE}/`);
  await p.waitForSelector(".sound-btn");
  const r = await p.locator(".sound-btn").boundingBox();
  await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  assert.equal(await p.getAttribute(".sound-btn", "aria-pressed"), "false");
  await context.close();
});

test("sunetul oprit în mijlocul laudei: vocea tace pe loc, iar jocul trece mai departe", async () => {
  const p = await page(SCREENS.telefon, false);
  await p.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () { this.onplaying?.(); return Promise.resolve(); }; // o replică lungă
  });
  await open(p, "animale");
  while (await p.locator(".choice.is-right").count() === 0) await p.locator(".choice:not(:disabled)").first().click();
  assert.equal(await p.locator("#game-lio.is-talking").count(), 1);
  await p.click("#game-sound .sound-btn");
  assert.equal(await p.locator("#game-lio.is-talking").count(), 0, "Lio tace pe loc");
  await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 1 && document.querySelector(".choice") && !document.querySelector(".is-right"), null, { timeout: 8000 });
  assert.deepEqual(p.problems, []);
});

test("jocul merge până la capăt și cu sunetul oprit", async () => {
  const p = await page(SCREENS.telefon);
  await p.goto(`${BASE}/`);
  await p.click(".sound-btn");
  await p.goto(`${BASE}/jocuri/#animale`);
  for (let i = 0; i < 2; i++) {
    await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n && document.querySelector(".choice:not(:disabled)") && !document.querySelector(".is-right"), i);
    while (await p.locator(".choice.is-right").count() === 0) await p.locator(".choice:not(:disabled)").first().click();
  }
  await p.waitForFunction(() => document.querySelectorAll("#progress .is-on").length === 2);
});

// ---------- așezarea scenei: ușile se văd, nimic nu acoperă nimic ----------

const PHONES = { "iPhone cu barele browserului": [390, 664], iPhone: [390, 844], "telefon mic": [320, 568], "telefon mediu": [360, 640],
  "telefon culcat": [844, 390], "tabletă": [820, 1180], calculator: [1440, 900], "laptop scund": [1280, 620] };

for (const [name, [width, height]] of Object.entries(PHONES)) {
  test(`acasă, ${name}: cele trei uși se văd fără derulare și nimic nu trece peste titlu, balon sau difuzor`, async () => {
    const context = await browser.newContext({ viewport: { width, height } }); // cu animații
    const p = await context.newPage();
    await p.goto(`${BASE}/`);
    await p.waitForTimeout(1600); // intrările s-au terminat
    const doors = await p.$$eval(".door", (d) => d.map((x) => x.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
    assert.equal(doors.length, 3);
    for (const [top, bottom] of doors) assert.ok(top >= 0 && bottom <= height, `ușa e între ${top} și ${bottom}`);
    // se derulează animațiile fără sfârșit și se privește scena în mai multe momente
    const bad = new Set();
    for (let t = 0; t < 32000; t += 1300) {
      for (const problem of await p.evaluate((time) => {
        for (const a of document.getAnimations()) if (a.effect.getTiming().iterations === Infinity) { a.pause(); a.currentTime = time; }
        const box = (q) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).display !== "none" && +getComputedStyle(e).opacity > 0.05)
          .map((e) => ({ q, r: e.getBoundingClientRect() }));
        const over = (a, b, gap = 0) => a.left < b.right - 2 + gap && b.left < a.right - 2 + gap && a.top < b.bottom - 2 + gap && b.top < a.bottom - 2 + gap;
        const letters = [...document.querySelectorAll(".litera")].map((e) => e.getBoundingClientRect());
        const title = { left: letters[0].left, right: letters.at(-1).right, top: letters[0].top, bottom: letters[0].bottom };
        const found = [];
        const calm = [{ q: "titlu", r: title }, ...box(".lio-spune, .scena-sus .sound-btn, .astru")];
        for (const mover of [...box(".pasare"), ...box(".fluture"), ...box(".balon"), ...box(".tren"), ...box(".pufi")])
          for (const still of calm) {
            const fade = mover.q === ".balon" && document.elementFromPoint((still.r.left + still.r.right) / 2, (still.r.top + still.r.bottom) / 2)?.closest(".balon");
            if (over(mover.r, still.r) && (mover.q !== ".balon" || fade)) found.push(`${mover.q} peste ${still.q}`);
          }
        for (const train of box(".tren")) for (const other of box(".menu-lio, .mia, .hopi, .door")) if (over(train.r, other.r, -4)) found.push(`.tren peste ${other.q}`);
        // porumbelul și baloanele nu trec prin spatele lui Pufi, iar un balon nu stă ca o căciulă pe capul cuiva
        for (const mover of [...box(".pasare"), ...box(".balon")]) for (const cloud of box(".pufi")) if (over(mover.r, cloud.r, -6)) found.push(`${mover.q} în spatele lui Pufi`);
        for (const balloon of box(".balon")) for (const head of box(".mia, .hopi")) if (over(balloon.r, head.r, -6)) found.push(`.balon pe ${head.q}`);
        const gap = document.querySelector(".lio-spune").getBoundingClientRect().top - document.querySelector(".titlu").getBoundingClientRect().bottom;
        if (innerWidth < 700 || innerHeight > 520) if (gap < 8) found.push(`balonul e la ${gap} px de titlu`);
        return found;
      }, t)) bad.add(problem);
    }
    assert.deepEqual([...bad], []);
    await context.close();
  });
}

test("acasă, noaptea: conturul butonului ales din tastatură se vede", async () => {
  const p = await page(SCREENS.calculator);
  await p.goto(`${BASE}/`);
  if (!(await p.locator(".noapte").count())) await p.click("#astru");
  await p.keyboard.press("Tab");
  for (let i = 0; i < 11; i++) {
    const color = await p.evaluate(() => { const e = document.activeElement; return e.closest(".scena") && e.matches(":focus-visible") ? getComputedStyle(e).outlineColor : null; });
    if (color) assert.equal(color, "rgb(255, 221, 87)");
    else if (i < 5) await p.focus(".pufi");
    await p.keyboard.press("Tab");
  }
});

test("meniuri: subsolul nu e lipit de ultimele cartonașe", async () => {
  const p = await page(SCREENS.telefon);
  for (const [path, cards] of [["jocuri/", ".tile"], ["invata/", ".lesson"]]) {
    await p.goto(`${BASE}/${path}`);
    await p.waitForSelector(cards);
    const [last, foot] = [await p.locator(cards).last().boundingBox(), await p.locator(".site-footer").boundingBox()];
    assert.ok(foot.y - last.y - last.height >= 12, path);
  }
});

test("acasă: personajele stau pe iarbă, curcubeul pleacă, iar noaptea nu apare", async () => {
  const p = await page(SCREENS.telefon); // cu mișcare redusă
  await p.goto(`${BASE}/`);
  assert.ok(await p.evaluate(() => {
    const grass = document.querySelector(".iarba").getBoundingClientRect();
    return ["#menu-lio", ".mia", ".hopi"].every((q) => { const r = document.querySelector(q).getBoundingClientRect(); return grass.top < r.bottom - 8 && grass.bottom > r.bottom; });
  }), "iarba începe deasupra tălpilor");
  if (await p.locator(".noapte").count()) await p.click("#astru"); // testul poate rula și seara
  await p.click(".pufi");
  assert.equal(await p.locator(".cu-curcubeu").count(), 1);
  await p.click("#astru");
  assert.equal(await p.locator(".cu-curcubeu").count(), 0, "se face noapte: curcubeul pleacă");
  await p.click(".pufi");
  assert.equal(await p.locator(".cu-curcubeu").count(), 0, "noaptea nu e curcubeu");
  await p.click("#astru");
  await p.click(".pufi");
  await p.waitForSelector(".cu-curcubeu", { state: "detached", timeout: 9000 });
});

test("acasă: mâna care arată spre Lio dispare la prima atingere; abțibildul ascuns spune câte stele mai trebuie", async () => {
  const p = await page(SCREENS["telefon mic"]);
  await p.goto(`${BASE}/`);
  assert.ok(await p.evaluate(() => { // mâna nu e pe fața lui Lio (jumătatea de sus)
    const lio = document.querySelector("#menu-lio").getBoundingClientRect();
    return document.querySelector("#deget").getBoundingClientRect().top > lio.top + lio.height * 0.55;
  }));
  await p.click("#menu-lio");
  assert.equal(await p.locator("#deget").count(), 0);
  await p.locator(".sticker-ascuns").first().click();
  assert.equal(await p.textContent("#next"), "Mai ai nevoie de 3 stele!");
  assert.equal(await p.textContent(".cat-mai"), "★ încă 3");
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".stickers")).gridTemplateColumns.split(" ").length), 4);
  await p.waitForFunction(() => /următorul abțibild/.test(document.querySelector("#next").textContent));
});
