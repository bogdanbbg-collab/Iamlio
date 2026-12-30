// Interfața conturilor și a abonamentului, cu un server fals după planificare/conturi/SPEC.md (server-cont.mjs).
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont-interfata.test.mjs
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { test } from "./cadere.mjs";
import { prepare, start } from "./server-cont.mjs";

const require = createRequire(import.meta.url);
const engine = require("playwright")[process.env.BROWSER || "chromium"];
const AXE = require.resolve("axe-core/axe.min.js");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SITE = join(ROOT, "build/site");
const SCREENS = [[320, 568], [568, 320], [390, 664], [390, 844], [844, 340], [820, 1180], [1440, 900]];
const LOCKED_STORY = "lio-si-luna-care-se-facea-tot-mai-mica";
const ANA = "ana@exemplu.ro";
const NOU = "nou@exemplu.ro";
const PASSWORD = "parola-buna-1";

let folder, on, trial, browser, contexts = [];

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "iamlio-cont-"));
  prepare(ROOT, join(folder, "pornit"), "pornit");
  prepare(ROOT, join(folder, "proba"), "proba");
  on = await start(join(folder, "pornit"), SITE);
  trial = await start(join(folder, "proba"), SITE);
  on.cont(ANA); on.abonament(ANA, "activ", 20);
  on.cont(NOU);
  browser = await engine.launch();
});

after(async () => {
  await browser?.close();
  on?.opreste();
  trial?.opreste();
  rmSync(folder, { recursive: true, force: true });
});

// O pagină nouă, pe un „dispozitiv” nou. who: emailul celui intrat; keep: { cheie: valoare } pus în localStorage.
async function open(path, { who, keep, server = on, size = [390, 844], cookies = [], welcomed = true, context, init } = {}) {
  if (!context) {
    context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, reducedMotion: "reduce", bypassCSP: true, locale: "ro-RO" });
    contexts.push(context);
    if (who) await context.addCookies([{ name: server.cookie, value: server.sesiune(who), url: server.adresa }]);
    if (cookies.length) await context.addCookies(cookies.map((name) => ({ name, value: "1", url: server.adresa })));
    await context.addInitScript(([data, seen]) => {
      if (sessionStorage.getItem("test-pus")) return;
      sessionStorage.setItem("test-pus", "1");
      for (const [key, value] of Object.entries(data)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      if (seen) { const d = new Date(); localStorage.setItem("iamlio-bun-venit", [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-")); }
    }, [keep || {}, welcomed]);
    if (init) await context.addInitScript(init);
  }
  const p = await context.newPage();
  p.problems = [];
  p.asked = [];
  p.on("pageerror", (e) => p.problems.push(e.message));
  p.on("request", (r) => p.asked.push(r.url().replace(server.adresa, "")));
  await p.goto(server.adresa + path);
  await p.evaluate(() => window.Cont && window.Cont.ready);
  return p;
}

async function closeAll() { for (const c of contexts) await c.close(); contexts = []; }

async function audit(p, label) {
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ path: AXE });
  const found = await p.evaluate(async () => (await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }))
    .violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`));
  assert.deepEqual(found, [], `${label}: accesibilitate`);
}

// Nimic nu iese în lateral, iar butoanele care se văd au loc de deget.
async function fits(p, label) {
  const bad = await p.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push("pagina se mișcă lateral");
    const top = document.querySelector(".cont-fereastra") || document.querySelector("main") || document.body;
    for (const n of top.querySelectorAll("button, a.pill, input:not([type=checkbox]), summary")) {
      const r = n.getBoundingClientRect();
      if (!r.width || n.matches(".prieten")) continue; // norul Pufi se plimbă și dincolo de margine
      if (r.left < -1 || r.right > innerWidth + 1) out.push(`iese din ecran: ${n.textContent || n.id || n.className}`);
      if (r.height < 44) out.push(`prea mic (${Math.round(r.height)}): ${n.textContent}`);
    }
    return out;
  });
  assert.deepEqual(bad, [], label);
}

async function passGate(p) {
  const words = { șase: 6, șapte: 7, opt: 8, nouă: 9 };
  const text = await p.locator(".poarta-intrebare").textContent();
  const [, a, b] = /Cât fac (\S+) ori (\S+)\?/.exec(text);
  await p.fill("#poarta-raspuns", String(words[a] * words[b]));
  await p.press("#poarta-raspuns", "Enter");
}

const heading = (p, text) => p.locator("main h1", { hasText: text }).waitFor({ timeout: 8000 });
const stored = (p, key) => p.evaluate((k) => localStorage.getItem(k), key);
const progress = (all) => JSON.stringify({ v: 1, a: Object.fromEntries(Object.entries(all).map(([id, s]) => [id, { s, n: 1, p: "2026-01-01", u: "2026-01-01" }])) });

// ---------- modurile ----------

test("oprit: nicio urmă de cont și nicio cerere în plus", async () => {
  const { createServer } = await import("node:http");
  const { readFileSync, existsSync, statSync } = await import("node:fs");
  const plain = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = join(SITE, path);
    if (path.startsWith("/api/") || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(path.startsWith("/api/") ? 200 : 404); res.end("{}"); return; }
    const type = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", json: "application/json", webp: "image/webp" }[file.split(".").pop()];
    res.writeHead(200, type ? { "Content-Type": type } : {});
    res.end(readFileSync(file));
  });
  await new Promise((r) => plain.listen(0, "127.0.0.1", r));
  const address = `http://127.0.0.1:${plain.address().port}`;
  try {
    for (const path of ["/", "/povesti/", "/jocuri/", "/invata/", `/poveste.html?id=${LOCKED_STORY}`]) {
      const p = await open(path, { server: { adresa: address, cookie: "x" } });
      await p.waitForTimeout(500);
      assert.deepEqual(p.asked.filter((u) => /cont|abonament/.test(u)), [], path);
      assert.equal(await p.locator("[class*=cont-], .lacat, .e-gratuit, .e-incuiat").count(), 0, path);
      assert.equal(await p.evaluate(() => typeof window.Cont), "undefined");
      assert.deepEqual(p.problems, []);
    }
    for (const path of ["/abonament/", "/cont/", "/termeni.html", "/retragere.html", "/assets/js/cont.js", "/assets/cont.json"]) {
      assert.equal((await fetch(address + path)).status, 404, path);
    }
  } finally { plain.closeAllConnections(); plain.close(); await closeAll(); }
});

test("proba: fără cookie totul e ca azi; cu el apar conturile", async () => {
  trial.cereri.length = 0;
  for (const path of ["/", "/jocuri/", "/povesti/"]) {
    const p = await open(path, { server: trial });
    await p.waitForTimeout(400);
    assert.equal(await p.locator(".cont-buton, .lacat, .e-gratuit").count(), 0, path);
    assert.ok(!p.asked.includes("/assets/cont.json"), path);
  }
  const simple = await open("/abonament/", { server: trial });
  await heading(simple, "se pregătește");
  assert.equal(await simple.locator('meta[name="robots"][content="noindex"]').count(), 1);
  assert.ok(!/lei/.test(await simple.locator("body").innerText()));
  assert.equal(trial.cereri.length, 0, "fără cookie nu se cere nimic la api");
  await closeAll();

  const p = await open("/abonament/", { server: trial, cookies: ["iamlio_proba_ui"] });
  await heading(p, "Toată lumea lui Lio");
  const menu = await open("/jocuri/", { server: trial, cookies: ["iamlio_proba_ui"] });
  await menu.locator(".tile.e-incuiat").first().waitFor();
  await menu.locator('.site-footer a[href="retragere.html"]').waitFor({ state: "attached" });
  await closeAll();
});

// ---------- copilul ----------

test("încuiat: lacătul se vede, ce e gratuit vine primul, copilul nu vede prețuri", async () => {
  const p = await open("/jocuri/");
  const tiles = p.locator(".tile");
  await tiles.first().waitFor();
  assert.ok(await tiles.first().locator(".e-gratuit").isVisible());
  assert.equal(await p.locator(".tile:not(.e-incuiat)").count(), 1);
  await p.locator(".tile.e-incuiat").first().click();
  const sheet = p.locator(".cont-fereastra");
  await sheet.waitFor();
  const text = await sheet.innerText();
  assert.match(text, /Cheamă un om mare!/);
  assert.ok(!/lei|RON|abon|cont\b|gratuit/i.test(text), text);
  assert.equal(await sheet.locator("input").count(), 0);
  await sheet.getByText("Arată-mi ce e deschis").click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(p.problems, []);

  const library = await open("/povesti/");
  await library.locator(".story-card").first().waitFor();
  const order = await library.locator(".story-card").evaluateAll((all) => all.map((n) => n.classList.contains("e-incuiat")));
  assert.deepEqual(order.slice(0, 4), [false, false, false, true]);
  await closeAll();
});

test("încuiat, din adresă: poveste, joc și lecție", async () => {
  const story = await open(`/poveste.html?id=${LOCKED_STORY}`);
  await story.locator(".incuiat-pagina").waitFor();
  assert.ok(!(await story.locator(".reader-controls").isVisible()));
  await story.setViewportSize({ width: 568, height: 320 });
  assert.ok(await story.getByText("Sunt părinte").evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight), "butonul se vede și pe telefonul culcat");
  assert.ok(!/nu am găsit|eroare|nu a mers/i.test(await story.locator("body").innerText()));
  assert.deepEqual(story.problems, []);
  for (const [path, own] of [["/jocuri/?joc=bate", null], ["/invata/?lectie=silabe-una", null]]) {
    const list = await (await fetch(on.adresa + (path.startsWith("/jocuri") ? "/assets/jocuri/index.json" : "/assets/lectii/index.json"))).json();
    const kind = path.startsWith("/jocuri") ? "jocuri" : "lectii";
    const id = list[kind].find((x) => !on.config.gratuit[kind].includes(x.id)).id;
    const p = await open(`${path.split("=")[0]}=${id}`);
    await p.locator(".e-incuiat-acum").waitFor();
    assert.deepEqual(p.problems, [], own || path);
  }
  await closeAll();
});

test("gratuit: povestea, jocurile și lecțiile gratuite se deschid fără cont", async () => {
  const story = await open(`/poveste.html?id=${on.config.gratuit.povesti[0]}`);
  await story.locator("#book img").first().waitFor();
  for (const id of on.config.gratuit.jocuri) {
    const p = await open(`/jocuri/?joc=${id}`);
    await p.locator("body.is-playing").waitFor();
    assert.equal(await p.locator(".cont-fereastra").count(), 0, id);
  }
  for (const id of on.config.gratuit.lectii) {
    const p = await open(`/invata/?lectie=${id}`);
    await p.locator("body.is-playing").waitFor();
    assert.equal(await p.locator(".cont-fereastra").count(), 0, id);
  }
  await closeAll();
});

test("progresul dinainte rămâne la vedere, iar „Continuă” nu trimite la ceva încuiat", async () => {
  const list = await (await fetch(on.adresa + "/assets/lectii/index.json")).json();
  const closed = list.lectii.filter((l) => l.age === "3-4" && !on.config.gratuit.lectii.includes(l.id)).slice(0, 2).map((l) => l.id);
  const stars = Object.fromEntries(closed.map((id) => [`lectie-${id}`, 3]));
  const keep = { "iamlio-stele": JSON.stringify(stars), "iamlio-progres": progress(stars) };
  const p = await open("/invata/", { keep });
  await p.locator(".lesson").first().waitFor();
  assert.deepEqual(JSON.parse(await stored(p, "iamlio-stele")), stars);
  const next = p.locator(".continua").first();
  if (await next.isVisible()) { await next.click(); await p.locator("body.is-playing").waitFor(); }
  assert.equal(await p.locator(".cont-fereastra").count(), 0);
  await closeAll();
});

test("abonat: totul deschis, fără lacăte și fără „Gratuit”", async () => {
  const p = await open("/jocuri/", { who: ANA });
  await p.locator(".tile").first().waitFor();
  assert.equal(await p.locator(".lacat, .e-gratuit").count(), 0);
  await p.locator(".tile").nth(1).click();
  await p.locator("body.is-playing").waitFor();
  const story = await open(`/poveste.html?id=${LOCKED_STORY}`, { who: ANA });
  await story.locator("#book img").first().waitFor();
  assert.equal(await story.locator(".incuiat-pagina").count(), 0);
  await closeAll();
});

test("serverul nu răspunde: cine avea totul deschis nu e încuiat, iar lista nu dă eroare", async () => {
  on.pana = () => true;
  try {
    const p = await open("/jocuri/", { keep: { "iamlio-cont-stare": JSON.stringify({ acces: "tot", la: Date.now() }) } });
    await p.locator(".tile").first().waitFor();
    assert.equal(await p.locator(".lacat").count(), 0);
    assert.deepEqual(p.problems, []);
  } finally { on.pana = null; }
  await closeAll();
});

// ---------- poarta și fereastra de bun venit ----------

test("poarta părinților: tastatură, răspuns greșit, răspuns bun", async () => {
  const p = await open("/jocuri/");
  await p.locator(".tile.e-incuiat").first().click();
  await p.locator(".cont-fereastra .cont-parinte").click();
  await p.locator(".e-poarta").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.id), "poarta-raspuns");
  const first = await p.locator(".poarta-intrebare").textContent();
  await p.keyboard.type("12");
  await p.keyboard.press("Enter");
  assert.match(await p.locator("#poarta-stare").textContent(), /altă întrebare/);
  assert.notEqual(await p.locator(".poarta-intrebare").textContent(), first);
  for (let i = 0; i < 6; i++) { // Tab nu iese din fereastră
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => !!document.activeElement.closest(".cont-fereastra")));
  }
  await passGate(p);
  await p.waitForURL(/\/abonament\/$/);
  await heading(p, "Toată lumea lui Lio");
  await closeAll();
});

test("Escape închide fereastra și întoarce focusul", async () => {
  const p = await open("/jocuri/");
  await p.locator(".tile.e-incuiat").first().focus();
  await p.keyboard.press("Enter");
  await p.locator(".cont-fereastra").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".cont-fereastra").waitFor({ state: "detached" });
  assert.ok(await p.evaluate(() => document.activeElement.classList.contains("tile")));
  await closeAll();
});

test("bun venit: la a doua pagină, o dată pe zi, cu cifrele site-ului; niciodată în joc", async () => {
  const p = await open("/povesti/", { welcomed: false });
  await p.waitForTimeout(2000);
  assert.equal(await p.locator(".cont-fereastra").count(), 0, "nu la prima pagină");
  await p.goto(`${on.adresa}/jocuri/?joc=${on.config.gratuit.jocuri[0]}`);
  await p.waitForTimeout(2300);
  assert.equal(await p.locator(".cont-fereastra").count(), 0, "nu în timpul jocului");
  await p.goto(`${on.adresa}/jocuri/`);
  await p.locator(".e-bun-venit").waitFor({ timeout: 6000 });
  const text = await p.locator(".e-bun-venit").innerText();
  for (const n of ["povesti", "jocuri", "lectii"]) assert.ok(text.includes(String(on.config.cifre[n])), n);
  assert.match(text, /7 zile gratuit, apoi 9,99 lei pe lună, reînnoit automat până anulezi/);
  await audit(p, "bun venit");
  await p.getByText("Mai târziu").click();
  await p.reload();
  await p.waitForTimeout(2300);
  assert.equal(await p.locator(".cont-fereastra").count(), 0, "o dată pe zi");
  await closeAll();
});

// ---------- contul ----------

test("înregistrare → mail → confirmare la apăsarea butonului; progresul de pe dispozitiv ajunge în cont", async () => {
  const stars = { "lectie-silabe-doua": 2 };
  const p = await open("/cont/#inregistrare", { keep: { "iamlio-stele": JSON.stringify(stars), "iamlio-progres": progress(stars) } });
  await heading(p, "Fă-ți un cont");
  await p.locator("form .pill").click();
  assert.equal(await p.locator('[aria-invalid="true"]').count(), 2);
  assert.equal(await p.locator("form input[type=password]").count(), 0, "un singur câmp: emailul");
  assert.equal(await p.evaluate(() => document.activeElement.name), "email");
  await p.fill("[name=email]", "mara@exemplu.ro");
  await p.check("[name=termeni]");
  await p.press("[name=email]", "Enter");
  await heading(p, "Uită-te în mail");
  assert.ok((await p.locator("main").innerText()).includes("mara@exemplu.ro"));
  assert.deepEqual(on.cereri.find((c) => c.f === "inregistrare").corp, { email: "mara@exemplu.ro", termeni: true, versiune_termeni: "1" });

  await p.goto(`${on.adresa}/cont/#confirmare=cod-mara`);
  await p.reload();
  await heading(p, "Mai e un pas");
  assert.equal(on.conturi["mara@exemplu.ro"].confirmat, false, "linkul singur nu confirmă nimic");
  await p.fill("[name=parola]", "parola12345");
  await p.press("[name=parola]", "Enter");
  await p.getByText("Alege alta").waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.name), "parola");
  await p.fill("[name=parola]", "trei leneși la soare");
  await p.press("[name=parola]", "Enter");
  await heading(p, "Contul tău");
  assert.ok(!p.url().includes("cod-mara"), "codul nu rămâne în adresă");
  await p.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  assert.equal(on.conturi["mara@exemplu.ro"].date.progres.a["lectie-silabe-doua"].s, 2);
  await closeAll();
});

test("mailul deschis pe alt dispozitiv: progresul de pe cel vechi ajunge în cont la prima intrare de acolo", async () => {
  const stars = { "joc-hraneste-1": 3 };
  const old = await open("/cont/#inregistrare", { keep: { "iamlio-stele": JSON.stringify(stars), "iamlio-progres": progress(stars) } });
  await old.fill("[name=email]", "telefon@exemplu.ro");
  await old.check("[name=termeni]");
  await old.press("[name=email]", "Enter");
  await heading(old, "Uită-te în mail");
  const other = await open("/cont/#confirmare=cod-telefon");
  await other.fill("[name=parola]", PASSWORD);
  await other.press("[name=parola]", "Enter");
  await heading(other, "Contul tău");
  assert.deepEqual(on.conturi["telefon@exemplu.ro"].date.progres.a, {});
  await old.goto(`${on.adresa}/cont/#intrare`);
  await old.fill("[name=email]", "telefon@exemplu.ro");
  await old.fill("[name=parola]", PASSWORD);
  await old.press("[name=parola]", "Enter");
  await heading(old, "Contul tău");
  await old.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  assert.equal(on.conturi["telefon@exemplu.ro"].date.progres.a["joc-hraneste-1"].s, 3);
  await closeAll();
});

test("emailul nou se confirmă și schimbarea se poate opri, și fără intrare în cont", async () => {
  on.coduri["cod-email"] = ["email-nou", NOU];
  on.coduri["cod-stop"] = ["opreste-email", NOU];
  for (const [hash, label, text] of [["email-nou=cod-email", "Confirmă emailul", "Emailul e schimbat."], ["opreste-email=cod-stop", "Nu eu am cerut asta", "ți-am trimis un link"]]) {
    const p = await open(`/cont/#${hash}`);
    await audit(p, hash);
    assert.ok(on.coduri[hash.split("=")[1]], "linkul singur nu face nimic");
    await p.getByRole("button", { name: label }).click();
    await p.getByText(text).waitFor();
    await heading(p, label.startsWith("Nu eu") ? "Contul rămâne al tău" : "Intră în cont");
    assert.ok(!p.url().includes("cod-"));
  }
  await closeAll();
});

test("intrare greșită, cod expirat, parolă uitată și nouă", async () => {
  const p = await open("/cont/");
  await heading(p, "Intră în cont");
  await p.fill("[name=email]", NOU);
  await p.fill("[name=parola]", "alta-parola-1");
  await p.press("[name=parola]", "Enter");
  await p.locator(".cont-stare", { hasText: "nu se potrivesc" }).waitFor();
  await p.getByText("Am uitat parola").click();
  await heading(p, "Ai uitat parola?");
  await p.fill("[name=email]", NOU);
  await p.press("[name=email]", "Enter");
  await heading(p, "Uită-te în mail");
  await p.goto(`${on.adresa}/cont/#parola-noua=gresit`);
  await heading(p, "Alege o parolă nouă");
  await p.fill("[name=parola]", PASSWORD);
  await p.press("[name=parola]", "Enter");
  await p.locator(".cont-stare", { hasText: "expirat" }).waitFor();
  await p.goto(`${on.adresa}/cont/#parola-noua=alt-cod`);
  await p.waitForTimeout(200);
  await p.fill("[name=parola]", PASSWORD);
  await p.press("[name=parola]", "Enter");
  await p.getByText("Parola e schimbată. Intră cu ea.").waitFor();
  await p.fill("[name=email]", NOU);
  await p.fill("[name=parola]", PASSWORD);
  await p.press("[name=parola]", "Enter");
  await heading(p, "Contul tău");
  await closeAll();
});

test("proba: acordul e cerut, butonul spune prețul, pleacă doar spre Stripe; întoarcerea așteaptă confirmarea", async () => {
  const p = await open("/cont/", { who: NOU });
  await heading(p, "Contul tău");
  const go = p.locator("#abonament form .pill");
  assert.equal((await go.innerText()).trim(), "Comandă cu obligație de plată");
  assert.match(await p.locator("#abonament").innerText(), /7 zile gratuit, apoi 9,99 lei pe lună[\s\S]*Prima plată: pe \d+ \S+ \d{4}[\s\S]*reînnoiește automat[\s\S]*până anulezi/);
  on.cereri.length = 0;
  await go.click();
  assert.equal(on.cereri.filter((c) => c.f === "porneste").length, 0, "fără bifă nu pleacă");
  await p.check("[name=incepere]");
  await p.route("https://checkout.stripe.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>Stripe</h1>" }));
  await go.click();
  await p.waitForURL(/checkout\.stripe\.com/);
  assert.equal(on.cereri.find((c) => c.f === "porneste").corp.incepere_imediata, true);

  await p.goto(`${on.adresa}/cont/?abonare=gata`);
  await heading(p, "Un moment");
  assert.match(await p.locator("main").innerText(), /nu plăti din nou/);
  on.abonament(NOU, "proba", 7);
  await heading(p, "Gata, totul e deschis!");
  assert.ok(!p.url().includes("abonare"));
  await p.goto(`${on.adresa}/cont/?abonare=renuntat`);
  await p.getByText("nu ai plătit nimic").waitFor();
  await closeAll();
});

test("o adresă care nu e a Stripe nu se deschide", async () => {
  on.cont("tic@exemplu.ro");
  const p = await open("/cont/", { who: "tic@exemplu.ro" });
  for (const bad of ["https://stripe.com.rau.ro/x", "http://checkout.stripe.com/x", "https://rau.ro/stripe.com/", "javascript:alert(1)"]) {
    await p.route("**/api/abonament.php?f=porneste", (r) => r.fulfill({ json: { adresa: bad } }));
    if (!(await p.locator("[name=incepere]").isChecked())) await p.check("[name=incepere]");
    await p.locator("#abonament form .pill").click();
    await p.locator("#abonament .cont-stare", { hasText: "Ceva nu a mers" }).waitFor();
    assert.ok(p.url().startsWith(on.adresa), bad);
    await p.unroute("**/api/abonament.php?f=porneste");
  }
  await closeAll();
});

test("anulare din două apăsări, fără motive, apoi reluare", async () => {
  const p = await open("/cont/", { who: ANA });
  await p.getByRole("button", { name: "Anulează accesul complet" }).click();
  assert.match(await p.locator(".cont-sigur").innerText(), /rămâne deschis până pe/);
  assert.equal(await p.locator(".cont-sigur input").count(), 0);
  await p.getByRole("button", { name: "Da, anulează" }).click();
  await p.getByText("Accesul complet e anulat").waitFor();
  assert.equal(on.conturi[ANA].abonament.se_reinnoieste, false);
  await p.getByRole("button", { name: "Reia accesul complet" }).click();
  await p.getByText("merge mai departe").waitFor();
  assert.equal(on.conturi[ANA].abonament.se_reinnoieste, true);
  await closeAll();
});

test("fiecare stare a abonamentului arată ce se poate face", async () => {
  const want = { proba: "Anulează accesul complet", activ: "Card și facturi", "plata-esuata": "Schimbă cardul", anulat: "Reia accesul complet", expirat: "Comandă cu obligație de plată" };
  for (const [state, label] of Object.entries(want)) {
    const who = `${state}@exemplu.ro`;
    on.cont(who);
    on.abonament(who, state, state === "expirat" ? -3 : 5);
    const p = await open("/cont/", { who });
    await p.locator("#abonament").getByRole("button", { name: label }).waitFor();
    if (state !== "expirat") assert.equal(await p.locator('#abonament a[href="retragere.html"]').count(), 1, state);
  }
  await closeAll();
});

test("datele, parola și ștergerea contului", async () => {
  on.cont("pleaca@exemplu.ro");
  const p = await open("/cont/", { who: "pleaca@exemplu.ro" });
  const [file] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "Descarcă datele" }).click()]);
  assert.equal(file.suggestedFilename(), "iamlio-datele-mele.json");
  await p.getByText("Șterge contul", { exact: true }).click();
  const form = p.locator("form", { hasText: "Șterge contul definitiv" });
  await form.locator("[name=parola]").fill("gresita-de-tot");
  await form.locator(".pill").click();
  await form.getByText("Parola nu e bună.").waitFor();
  await form.locator("[name=parola]").fill(PASSWORD);
  await form.locator(".pill").click();
  await heading(p, "Contul e șters");
  assert.equal(on.conturi["pleaca@exemplu.ro"], undefined);
  await closeAll();
});

test("retragerea: fără cont, întâi declarația, apoi „Confirmă retragerea”", async () => {
  const p = await open("/retragere.html");
  await p.fill("[name=nume]", "Ana Pop");
  await p.fill("[name=email]", ANA);
  await p.getByRole("button", { name: "Retrage-te din contract aici" }).click();
  assert.equal(on.retrageri.length, 0);
  await p.locator(".retragere-sigur", { hasText: "Ana Pop" }).waitFor();
  await audit(p, "retragere, pasul al doilea");
  await p.getByRole("button", { name: "Confirmă retragerea" }).click();
  await p.getByText("Am primit retragerea ta").waitFor();
  await p.getByText("A1B2C3D4").waitFor();
  await p.getByText("O verific și îți răspund").waitFor();
  assert.deepEqual(on.retrageri, [{ nume: "Ana Pop", email: ANA, confirmare: true }]);
  await closeAll();
});

test("retragerea se găsește din subsolul fiecărei pagini", async () => {
  for (const path of ["/", "/povesti/", "/jocuri/", "/invata/", "/despre.html", "/termeni.html", "/abonament/", "/cont/"]) {
    const html = await (await fetch(on.adresa + path)).text();
    assert.match(html.slice(html.lastIndexOf("<footer")), /retragere\.html">Retrage-te din contract aici</, path);
  }
});

// ---------- sincronizarea ----------

test("sincronizare: două dispozitive adună, nimic nu se pierde", async () => {
  on.cont("doi@exemplu.ro");
  const a = { "joc-hraneste-1": 3 }, b = { "joc-hraneste-1": 1, "joc-hraneste-2": 2 };
  const one = await open("/jocuri/", { who: "doi@exemplu.ro", keep: { "iamlio-stele": JSON.stringify(a), "iamlio-progres": progress(a), "iamlio-favorite": '["supa-de-piatra-a-lui-lio"]' } });
  await one.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  const two = await open("/jocuri/", { who: "doi@exemplu.ro", keep: { "iamlio-stele": JSON.stringify(b), "iamlio-progres": progress(b) } });
  await two.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  assert.deepEqual(JSON.parse(await stored(two, "iamlio-stele")), { "joc-hraneste-1": 3, "joc-hraneste-2": 2 });
  assert.deepEqual(JSON.parse(await stored(two, "iamlio-favorite")), ["supa-de-piatra-a-lui-lio"]);
  await one.reload();
  await one.waitForFunction(() => (localStorage.getItem("iamlio-stele") || "").includes("hraneste-2"));

  // favoritul scos pe al doilea dispozitiv nu învie de pe primul
  await two.waitForTimeout(1100);
  await two.evaluate(async () => { Iamlio.writeSetting("iamlio-favorite", "[]"); await Cont.push(); });
  await one.reload();
  await one.waitForFunction(() => localStorage.getItem("iamlio-favorite") === "[]");
  await closeAll();
});

test("sincronizare: fără internet progresul rămâne, apoi pleacă singur", async () => {
  on.cont("tren@exemplu.ro");
  const p = await open("/jocuri/", { who: "tren@exemplu.ro" });
  await p.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  await p.context().setOffline(true);
  const stars = { "joc-hraneste-1": 3 };
  await p.evaluate(async ([s, g]) => { Iamlio.writeSetting("iamlio-stele", s); Iamlio.writeSetting("iamlio-progres", g); await Cont.push(); }, [JSON.stringify(stars), progress(stars)]);
  assert.deepEqual(on.conturi["tren@exemplu.ro"].date.progres.a, {});
  await p.context().setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  for (let i = 0; i < 40 && !on.conturi["tren@exemplu.ro"].date.progres.a["joc-hraneste-1"]; i++) await p.waitForTimeout(100);
  assert.equal(on.conturi["tren@exemplu.ro"].date.progres.a["joc-hraneste-1"].s, 3);
  await closeAll();
});

test("sincronizare: două file deschise nu își șterg stelele", async () => {
  on.cont("file@exemplu.ro");
  const one = await open("/jocuri/", { who: "file@exemplu.ro" });
  await one.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  const two = await open("/jocuri/", { context: one.context() });
  const set = (id) => ([s, g]) => { Iamlio.writeSetting("iamlio-stele", s); Iamlio.writeSetting("iamlio-progres", g); };
  const x = { "joc-hraneste-1": 1 }, y = { "joc-hraneste-1": 1, "joc-hraneste-2": 3 };
  await one.evaluate(set(), [JSON.stringify(x), progress(x)]);
  await two.evaluate(set(), [JSON.stringify(y), progress(y)]);
  await Promise.all([one.evaluate(() => Cont.push()), two.evaluate(() => Cont.push())]);
  assert.deepEqual(JSON.parse(await stored(one, "iamlio-stele")), y);
  assert.equal(on.conturi["file@exemplu.ro"].date.progres.a["joc-hraneste-2"].s, 3);
  await closeAll();
});

test("alt cont pe același dispozitiv: întreabă, nu amestecă, și nu pierde nimic", async () => {
  on.cont("bunica@exemplu.ro");
  const theirs = { "joc-hraneste-1": 3 };
  const p = await open("/cont/", { who: "bunica@exemplu.ro", keep: { "iamlio-stele": JSON.stringify(theirs), "iamlio-progres": progress(theirs), "iamlio-cont-al": "cont-vechi" } });
  await p.getByText("Al cui e progresul de pe acest dispozitiv?").waitFor();
  await audit(p, "al cui e progresul");
  assert.deepEqual(on.conturi["bunica@exemplu.ro"].date.progres.a, {});
  await p.getByRole("button", { name: "Arată doar progresul contului meu" }).click();
  await p.getByText("pus deoparte").waitFor();
  assert.deepEqual(on.conturi["bunica@exemplu.ro"].date.progres.a, {});
  assert.equal(JSON.parse(await stored(p, "iamlio-cont-pus-cont-vechi")).progres.a["joc-hraneste-1"].s, 3);
  await closeAll();
});

test("ieșirea întreabă dacă progresul rămâne pe dispozitiv", async () => {
  const stars = { "joc-hraneste-1": 3 };
  for (const [label, left] of [["Da, rămâne aici", stars], ["Nu, șterge-l de aici", null]]) {
    const who = `iese${left ? 1 : 2}@exemplu.ro`;
    on.cont(who);
    const p = await open("/cont/", { who, keep: { "iamlio-stele": JSON.stringify(stars), "iamlio-progres": progress(stars), "iamlio-viteza": "0.9" } });
    await p.getByRole("button", { name: "Ieși din cont" }).click();
    await audit(p, "ieșirea");
    await p.getByRole("button", { name: label }).click();
    await p.getByText("Ai ieșit din cont.").waitFor();
    assert.deepEqual(JSON.parse(await stored(p, "iamlio-stele")), left);
    assert.equal(await stored(p, "iamlio-viteza"), "0.9", "preferințele rămân");
    assert.equal(on.conturi[who].date.progres.a["joc-hraneste-1"].s, 3, "în cont e salvat");
  }
  await closeAll();
});

test("fără localStorage: contul merge, progresul vine de pe server", async () => {
  on.cont("privat@exemplu.ro");
  on.conturi["privat@exemplu.ro"].date.progres.a["joc-hraneste-1"] = { s: 2 };
  on.conturi["privat@exemplu.ro"].versiune = 1;
  const p = await open("/jocuri/", { who: "privat@exemplu.ro", init: () => {
    for (const name of ["getItem", "setItem", "removeItem", "key"]) Storage.prototype[name] = () => { throw new Error("blocat"); };
  } });
  await p.waitForFunction(() => Iamlio.readSetting("iamlio-stele", "").includes("hraneste-1"));
  assert.deepEqual(p.problems, []);
  await closeAll();
});

// ---------- toate ecranele ----------

const VIEWS = {
  "abonament": ["/abonament/"], "intrare": ["/cont/#intrare"], "înregistrare": ["/cont/#inregistrare", async (p) => p.locator("form .pill").click()],
  "contul fără abonament": ["/cont/", null, "gol@exemplu.ro"],
  "contul abonat": ["/cont/", async (p) => { await p.locator("summary").evaluateAll((all) => all.forEach((n) => n.click())); await p.getByRole("button", { name: "Anulează accesul complet" }).click(); }, ANA],
  "retragere": ["/retragere.html"], "termeni": ["/termeni.html"], "confidențialitate": ["/confidentialitate.html"],
  "jocuri": ["/jocuri/"], "lecții": ["/invata/"], "biblioteca": ["/povesti/"], "acasă": ["/"], "poveste încuiată": [`/poveste.html?id=${LOCKED_STORY}`],
  "încuiat": ["/jocuri/", async (p) => p.locator(".tile.e-incuiat").first().click()],
  "poarta": ["/jocuri/", async (p) => { await p.locator(".tile.e-incuiat").first().click(); await p.locator(".cont-fereastra .cont-parinte").click(); await p.locator(".e-poarta").waitFor(); }],
};

for (const [width, height] of SCREENS) {
  test(`ecran ${width}×${height}: încape și e accesibil`, async () => {
    if (!on.conturi["gol@exemplu.ro"]) on.cont("gol@exemplu.ro");
    for (const [name, [path, act, who]] of Object.entries(VIEWS)) {
      const p = await open(path, { who, size: [width, height] });
      if (path.startsWith("/cont/")) await p.locator("main .cont-pagina form, main .cont-parte").first().waitFor();
      if (path === "/jocuri/") await p.locator(".tile").first().waitFor();
      if (path === "/invata/") await p.locator(".lesson").first().waitFor();
      if (act) await act(p);
      const label = `${name} ${width}×${height}`;
      await fits(p, label);
      await audit(p, label);
      assert.deepEqual(p.problems, [], label);
      if (["încuiat", "poarta"].includes(name)) { // butoanele se văd fără derulare
        const hidden = await p.locator(".cont-fereastra button").evaluateAll((all) => all.filter((n) => { const r = n.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight; }).length);
        assert.equal(hidden, 0, `${label}: butoane ascunse`);
      }
      await closeAll();
    }
  });
}

test("mișcare redusă: ferestrele și lacătul stau pe loc", async () => {
  const p = await open("/jocuri/");
  await p.locator(".tile.e-incuiat").first().click();
  assert.deepEqual(await p.locator(".cont-fereastra, .cont-foaie, .incuiat-poza .lacat").evaluateAll((all) => all.map((n) => getComputedStyle(n).animationName)), ["none", "none", "none"]);
  await closeAll();
});
