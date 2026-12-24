// Jocurile (/games/): fiecare joc se poate termina, încape pe ecran, are voce și e accesibil.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/jocuri.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const engine = require("playwright")[process.env.BROWSER || "chromium"];
const AXE = require.resolve("axe-core/axe.min.js");
const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "build/site");
const PORT = 8990 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const GAMES = ["hraneste", "animale", "forme", "litere", "numara", "perechi", "cuvinte", "socoteste", "urmeaza"];
const SCREENS = { "telefon mic": [320, 568], telefon: [390, 844], "telefon culcat": [667, 375], "tabletă": [820, 1180], calculator: [1280, 800] };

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

// quick: vocea „se termină” imediat, iar replicile cerute se adună în window.spoken
async function page([width, height], quick = true) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", bypassCSP: true });
  const p = await context.newPage();
  p.problems = [];
  p.on("pageerror", (e) => p.problems.push(e.message));
  if (quick) {
    await p.addInitScript(() => {
      window.spoken = [];
      HTMLMediaElement.prototype.play = function () {
        window.spoken.push(this.src);
        setTimeout(() => this.onended && this.onended(), 20);
        return Promise.resolve();
      };
    });
  }
  return p;
}

async function open(p, game) {
  await p.goto(`${BASE}/games/#${game}`);
  await p.waitForSelector("#area button");
}

// Ce nu încape: butoanele, imaginile și titlul trebuie să fie întregi pe ecran, destul de mari și nesuprapuse.
const layoutProblems = (p) => p.evaluate(() => {
  const found = [];
  const boxes = [];
  for (const e of document.querySelectorAll("#game button, #area .picture, #area .sum, #area .sequence, #area .slots, #ask, #game-title")) {
    const r = e.getBoundingClientRect();
    if (!r.width || getComputedStyle(e).visibility === "hidden") continue;
    const name = `${e.className || e.id} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push(`iese din ecran: ${name}`);
    if (e.tagName === "BUTTON" && Math.min(r.width, r.height) < 44) found.push(`prea mic: ${name}`);
    for (const [other, o] of boxes) {
      if (Math.min(r.right, o.right) - Math.max(r.left, o.left) > 4 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 4) {
        found.push(`suprapuse: ${name} / ${other}`);
      }
    }
    boxes.push([name, r]);
  }
  return found;
});

const starsOf = (p) => p.locator("#progress .is-on").count();

// Un „copil” care încearcă pe rând tot ce se poate atinge, până câștigă runda.
async function playRound(p, game) {
  await p.evaluate(async (id) => {
    const all = (s) => [...document.querySelectorAll(`#area ${s}`)];
    const stars = () => document.querySelectorAll("#progress .is-on").length;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const start = stars();
    const done = () => stars() > start;
    if (id === "forme") {
      for (const piece of all(".piece")) for (const home of all(".home")) {
        if (piece.disabled || done()) break;
        piece.click();
        home.click();
      }
    } else if (id === "perechi") {
      const cards = all(".card");
      for (const a of cards) for (const b of cards) {
        if (a === b || done() || a.classList.contains("is-pair")) continue;
        if (b.classList.contains("is-pair")) continue;
        // copilul se uită la imagini: încearcă doar perechile adevărate, după o primă greșeală
        if (a.textContent !== b.textContent && window.missed) continue;
        a.click();
        b.click();
        if (a.textContent !== b.textContent) { window.missed = true; await wait(1100); }
      }
    } else if (id === "cuvinte") {
      while (!done()) for (const letter of all(".letter")) if (!letter.disabled) letter.click();
    } else {
      if (id === "numara") all(".count-item").forEach((e) => e.click());
      for (const choice of all(".choice")) if (!done()) choice.click();
    }
  }, game);
}

for (const [name, size] of Object.entries(SCREENS)) {
  test(`jocuri, ${name}: toate se termină și încap pe ecran`, async () => {
    await Promise.all(GAMES.map(async (game) => {
      const p = await page(size);
      await open(p, game);
      for (let round = 0; round < 5; round++) {
        await p.waitForFunction((n) => document.querySelectorAll("#progress .is-on").length === n && document.querySelector("#area button:not(:disabled)"), round);
        assert.deepEqual(await layoutProblems(p), [], `${game}, runda ${round + 1}`);
        await playRound(p, game);
        assert.equal(await starsOf(p), round + 1, `${game}: runda ${round + 1} nu s-a câștigat`);
        if (round < 4) await p.waitForFunction(() => !document.querySelector("#area .is-right, #area .is-eaten, #area .gap.is-full") &&
          [...document.querySelectorAll("#area .piece, #area .letter, #area .card")].every((e) => !e.matches(".is-gone, .is-pair")));
      }
      await p.waitForSelector(".final-actions");
      assert.deepEqual(await layoutProblems(p), [], `${game}, final`);
      assert.deepEqual(p.problems, [], game);
      const spoken = await p.evaluate(() => window.spoken);
      for (const src of spoken) assert.ok(existsSync(join(BUILT, decodeURIComponent(new URL(src).pathname))), src);
      await p.click("text=Alt joc");
      assert.equal(new URL(p.url()).hash, "");
      await p.context().close();
    }));
  });
}

test("jocuri: fiecare replică folosită în cod are text și voce", () => {
  const moods = JSON.parse(readFileSync(join(BUILT, "assets/jocuri-replici.json"), "utf-8"));
  const ids = new Set(Object.values(moods).flatMap((lines) => Object.keys(lines)));
  const code = readFileSync(join(BUILT, "assets/js/games.js"), "utf-8");
  const list = (name) => [...code.match(new RegExp(`var ${name} = \\[[\\s\\S]*?\\];`))[0].matchAll(/\["([a-z]+)"/g)].map((m) => m[1]);
  const used = [
    ...list("FOODS").map((x) => `vreau-${x}`), ...list("ANIMALS").flatMap((x) => [`cine-${x}`, `face-${x}`]),
    ...list("LETTERS").flatMap((x) => [`litera-${x}`, `incepe-${x}`]), ...list("WORDS").map((x) => `scrie-${x}`),
    ...list("SHAPES"), ...list("COLORS"), ...Array.from({ length: 20 }, (_, i) => `numar-${i + 1}`),
    ...[...code.matchAll(/\bask\("([a-z]+)"\)/g)].map((m) => m[1]),
  ];
  assert.deepEqual(used.filter((id) => !ids.has(id)), []);
});

test("jocuri: mâncarea se poate trage cu degetul până la Lio, iar vocea se aude", async () => {
  const p = await page(SCREENS.telefon, false);
  const audio = [];
  p.on("response", (r) => { if (r.url().includes("/audio/jocuri/") && r.url().includes(".mp3")) audio.push(r.status()); });
  await p.goto(`${BASE}/games/`);
  await p.click(".tile >> nth=0");
  await p.waitForSelector(".food");
  const lio = await p.locator("#game-lio").boundingBox();
  for (let i = 0; i < 2 && !(await starsOf(p)); i++) {
    const food = await p.locator(".food").nth(i).boundingBox();
    await p.mouse.move(food.x + food.width / 2, food.y + food.height / 2);
    await p.mouse.down();
    await p.mouse.move(lio.x + lio.width / 2, lio.y + lio.height / 2, { steps: 8 });
    await p.mouse.up();
  }
  assert.equal(await starsOf(p), 1);
  await p.waitForFunction(() => document.querySelectorAll("#area .food:not(.is-eaten)").length === 2, null, { timeout: 12000 });
  assert.ok(audio.length && audio.every((s) => s === 200 || s === 206), String(audio));
  assert.deepEqual(p.problems, []);
  await p.goBack();
  await p.waitForSelector("#menu:not([hidden])");
});

test("jocuri: vârsta aleasă se ține minte, iar de pe prima pagină se ajunge la jocuri", async () => {
  const p = await page(SCREENS.telefon);
  await p.goto(`${BASE}/`);
  await p.click("text=Jocuri");
  await p.waitForSelector(".tile");
  await p.click('.age[data-age="7-8"]');
  await p.reload();
  assert.deepEqual(await p.$$eval(".tile", (t) => t.map((x) => x.dataset.game)), ["cuvinte", "socoteste", "urmeaza"]);
});

test("jocuri: accesibilitate (axe, WCAG 2.1 AA)", async () => {
  await Promise.all(["", ...GAMES].map(async (game) => {
    const p = await page(SCREENS.telefon);
    await p.goto(`${BASE}/games/${game && "#" + game}`);
    await p.waitForSelector(game ? "#area button" : ".tile");
    await p.addScriptTag({ path: AXE });
    const bad = await p.evaluate(async () => (await window.axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } })).violations
      .map((v) => `${v.id}: ${v.nodes[0].target}`));
    assert.deepEqual(bad, [], game || "meniu");
  }));
});
