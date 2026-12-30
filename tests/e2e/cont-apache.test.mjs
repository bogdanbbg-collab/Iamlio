// Regula scrisă în .htaccess de scripts/abonament.py, pe un Apache adevărat (ca pe hosting): conținutul cu abonament trece
// prin api/continut.php, iar fișierele private nu se văd. Se sare peste test dacă nu e instalat Apache cu PHP.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";
import { ADMIN, ROOT, cleanup, freePort, prepareSite, safeOf, visitor, writeSecrets } from "./conturi-fals.mjs";

const APACHE = ["/usr/sbin/apache2", "/usr/sbin/httpd"].find((p) => existsSync(p));
const MODULES = ["/usr/lib/apache2/modules", "/usr/lib64/httpd/modules"].find((p) => existsSync(p));
const PHP = MODULES && readdirSync(MODULES).find((f) => /^libphp.*\.so$/.test(f));
const SKIP = !APACHE || !PHP ? "Apache cu PHP nu e instalat" : false;
const NAME = "stories/lio-si-omul-de-zapada/story.json";
const LESSONS = "assets/lectii/romana-3-4.json";
const running = [];
const sites = {};

async function start(mode) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const site = prepareSite(mode, base);
  const dir = `${site}-apache`;
  mkdirSync(dir);
  writeSecrets(site, {});
  const root = process.getuid?.() === 0;
  // `pornit`: ca pe hosting, folderul de lângă site e al aceluiași utilizator; `proba`: acolo nu se poate scrie
  if (root) execFileSync("chmod", ["-R", "a+rwX", site, dir]);
  if (root) execFileSync("chmod", ["a+rx", dirname(site)]);
  if (root && mode === "pornit") execFileSync("chown", ["www-data", dirname(site)]);
  writeFileSync(join(dir, "apache.conf"), [
    `ServerRoot "${dir}"`, `Listen 127.0.0.1:${port}`, "ServerName 127.0.0.1", `PidFile "${dir}/apache.pid"`, `ErrorLog "${dir}/error.log"`,
    ...["mpm_prefork", "authz_core", "mime", "dir", "rewrite", "headers", "filter", "deflate", "env", "setenvif"].map((m) => `LoadModule ${m}_module "${MODULES}/mod_${m}.so"`),
    `LoadModule php_module "${MODULES}/${PHP}"`, "AddHandler application/x-httpd-php .php", ...(root ? ["User www-data", "Group www-data"] : []),
    `DocumentRoot "${site}"`, "DirectoryIndex index.html index.php", "TypesConfig /etc/mime.types", `<Directory "${site}">`, "  AllowOverride All", "  Require all granted", "</Directory>",
  ].join("\n"));
  const server = spawn(APACHE, ["-f", join(dir, "apache.conf"), "-DFOREGROUND"], { stdio: "ignore", detached: true });
  running.push(() => {
    try { process.kill(-server.pid, "SIGKILL"); } catch { /* deja oprit */ }
    cleanup(site);
    rmSync(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`${base}/robots.txt`); await r.arrayBuffer(); if (r.ok) break; } catch { /* încă pornește */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  sites[mode] = { base, site, port };
}

before(async () => { if (!SKIP) { await start("pornit"); await start("proba"); } });
after(() => running.forEach((stop) => stop()));

// Calea exact cum e scrisă: fetch ar îndrepta singur „..” și „%2e”.
function raw(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path }, (res) => {
      let text = "";
      res.setEncoding("utf-8").on("data", (c) => { text += c; }).on("end", () => resolve({ status: res.statusCode, text }));
    }).on("error", reject);
  });
}

test("pornit: povestea încuiată cere abonament, lecțiile vin filtrate, restul rămâne static", { skip: SKIP }, async () => {
  const guest = visitor(sites.pornit.base);
  const locked = await guest.fetch(`${NAME}?v=12`);
  assert.deepEqual([locked.status, locked.data], [402, { incuiat: true }]);
  assert.match(locked.headers.get("cache-control"), /no-store/, "răspunsul nu rămâne în vreun cache");
  const lessons = await guest.fetch(LESSONS);
  assert.deepEqual([lessons.status, lessons.data.lectii.length], [200, 1]);
  assert.match(lessons.headers.get("cache-control"), /private.*no-store/);
  const free = await guest.fetch("stories/lio-si-steluta-cazatoare/story.json");
  assert.equal(free.status, 200);
  assert.ok(!/no-store/.test(free.headers.get("cache-control") || ""), "povestea gratuită vine direct, fără PHP");
  assert.equal((await guest.fetch("assets/cont.json")).data.mod, "pornit");
  assert.equal((await guest.fetch("stories/nu-exista/story.json")).status, 404);
});

test("pornit: nicio scriere a adresei nu ocolește încuietoarea, iar fișierele private nu se văd", { skip: SKIP }, async () => {
  const { port, site } = sites.pornit;
  const secret = JSON.parse(readFileSync(join(ROOT, "build/site", NAME), "utf-8")).pages[5].text.slice(0, 40);
  const slug = "stories/lio-si-omul-de-zapada";
  for (const path of [`/${slug}/story.json/`, `/${slug}/story.json/x`, `/${slug}//story.json`, `//${NAME}`, `/${slug}/%73tory.json`, `/${slug}/story%2Ejson`, `/${slug}/Story.JSON`, `/${slug}/story.json%00`,
    `/${slug}/./story.json`, `/x/../${NAME}`, `/${slug}/story.json%20`, `/${slug}/story.json.`, `/${NAME}?f=${NAME}`, `/api/continut.php/${NAME}`, `/api/continut.php?f=${NAME}`,
    `/api/continut.php?f=%2e%2e/api/data/continut/${NAME}`, `/${NAME.replace("stories", "%2573tories")}`, `/api/data/continut/${NAME}`, `/api/data/continut/gratuit/${LESSONS}`, `/API/data/continut/${NAME}`,
    `/api//data/continut/${NAME}`, `/api/./data/continut/${NAME}`, `/api/%64ata/continut/${NAME}`, `/assets/../api/data/continut/${NAME}`]) {
    const res = await raw(port, path);
    assert.ok(![200, 500].includes(res.status) || !res.text.includes("pages"), `${path}: ${res.status}`);
    assert.ok(res.status < 500 && !res.text.includes(secret), `${path}: ${res.status}`);
  }
  const boss = visitor(sites.pornit.base);
  await boss.cont("intrare", { email: "nimeni@exemplu.ro", parola: "parola gresita rau" }); // face baza de date
  for (const file of ["abonament.json", "abonament-pornit", "secrete.php", "seif.php", "verificat.json", "parola.json", "continut/", `continut/${NAME}`]) {
    assert.ok([403, 404].includes((await raw(port, `/api/data/${file}`)).status), file);
  }
  assert.ok(existsSync(join(site, "api/data/continut", NAME)));
  assert.equal(dirname(safeOf(site)), dirname(site));
  // un fișier întreg rămas de la o publicare veche
  copyFileSync(join(ROOT, "build/site", NAME), join(site, NAME));
  try { assert.equal((await boss.fetch(NAME)).status, 402); } finally { rmSync(join(site, NAME)); }
});

test("pornit: API-ul și sesiunea merg prin Apache", { skip: SKIP }, async () => {
  const guest = visitor(sites.pornit.base);
  assert.deepEqual((await guest.cont("stare")).data.autentificat, false);
  assert.equal((await guest.cont("intrare", { email: "nimeni@exemplu.ro", parola: "parola gresita rau" })).data.eroare, "intrare-gresita");
  const hook = await guest.fetch("api/stripe.php", { method: "POST", body: "{}", headers: { "Stripe-Signature": "t=1,v1=a" } });
  assert.ok([400, 503].includes(hook.status), String(hook.status));
});

test("proba: fără cookie totul e static; cu el, prin PHP", { skip: SKIP }, async () => {
  const guest = visitor(sites.proba.base);
  const open = await guest.fetch(NAME);
  assert.equal(open.status, 200);
  assert.ok(!/no-store/.test(open.headers.get("cache-control") || ""));
  const boss = visitor(sites.proba.base);
  assert.equal((await boss.admin("intrare", { parola: ADMIN })).status, 200);
  assert.equal((await boss.admin("proba-intra")).status, 200);
  assert.equal((await boss.cont("intrare", { email: "nimeni@exemplu.ro", parola: "parola gresita rau" })).status, 401);
  if (process.getuid?.() === 0) {
    const safe = safeOf(sites.proba.site);
    assert.match(safe, /api\/data\/seif-[a-f0-9]{32}$/, "fără voie lângă site: în api/data, cu nume aleator");
    for (const file of ["conturi.sqlite", "cheie.txt", ""]) assert.ok([403, 404].includes((await raw(sites.proba.port, safe.slice(sites.proba.site.length) + "/" + file)).status), file);
  }
  assert.equal((await boss.fetch(NAME)).status, 402);
  assert.equal((await boss.fetch(LESSONS)).data.lectii.length, 1);
  assert.equal((await boss.fetch("stories/lio-si-steluta-cazatoare/story.json")).status, 200);
});
