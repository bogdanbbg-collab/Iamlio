// Serverul panoului de administrare, fără browser: ce se măsoară pe site, intrarea în doi pași, sesiunile, limitele, acțiunile, exportul.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/panou-api.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, sql, startPhp, visitor, writeSecrets } from "./conturi-fals.mjs";
import { ACTIVATION, ADMIN, RESERVE, SECRET, adminAccess, freshCode, readPhone, totp, writePhone } from "./panou-fals.mjs";

const STORY = JSON.parse(readFileSync(join(ROOT, "build/site/stories/index.json"), "utf-8")).stories[0];
const GAME = JSON.parse(readFileSync(join(ROOT, "build/site/assets/jocuri/index.json"), "utf-8")).jocuri[0].id;
const LESSON = `lectie-${JSON.parse(readFileSync(join(ROOT, "build/site/assets/lectii/index.json"), "utf-8")).lectii[0].id}`;
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
let site, base, php;

// adresa vizitatorului vine din X-Forwarded-For doar în teste: serverul de probă are o singură adresă
const PREPEND = join(ROOT, "tests/e2e/adresa.php");

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  site = prepareSite("oprit", base);
  php = await startPhp(site, port, { args: ["-d", `auto_prepend_file=${PREPEND}`] });
});
after(() => { php?.stop(); cleanup(site); });

const data = (name) => join(site, "api/data", name);
const readData = (name) => JSON.parse(readFileSync(data(name), "utf-8"));
const wipe = (...names) => names.forEach((n) => rmSync(data(n), { recursive: true, force: true }));
const forget = () => { // uită încercările, amprentele și măsurătorile de la testele dinainte
  readdirSync(data("")).filter((f) => /^(amprente-|masurare|admin-)/.test(f)).forEach((f) => wipe(f));
  adminAccess(site);
};
const send = async (path, { body, from = "10.0.0.1", agent = PHONE, headers = {} } = {}) => {
  const r = await fetch(`${base}/${path}`, { method: "POST", body: typeof body === "object" ? JSON.stringify(body) : body,
    headers: { "X-Forwarded-For": from, "User-Agent": agent, ...headers } });
  const text = await r.text();
  try { return { status: r.status, data: JSON.parse(text) }; } catch { return { status: r.status, text }; }
};
async function boss(options) {
  const v = visitor(base);
  const r = await v.admin("intrare", options);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.data.stare, "gata");
  return v;
}

// ---------- ce se măsoară ----------

test("vizita: sursa, dispozitivul și ora, fără nimic despre vizitator; sursele ciudate nu intră", async () => {
  forget(); wipe("vizite.json");
  const from = [["www.google.ro", "google"], ["chatgpt.com", "ai"], ["l.facebook.com", "retele"], ["duckduckgo.com", "cautare"], ["", "direct"], ["blog.exemplu.ro", "alt-site"],
    ["<script>alert(1)</script>", "alt-site"], ["=cmd|calc", "alt-site"], ["m.blog.exemplu.ro", "alt-site"]];
  for (const [i, [host]] of from.entries()) assert.equal((await send(`api/vizita.php?pagina=povesti&de=${encodeURIComponent(host)}`, { from: `10.0.1.${i}` })).data.numarat, true);
  await send("api/vizita.php?pagina=jocuri", { from: "10.0.1.0" }); // a doua pagină: nu e o intrare, nici alt vizitator
  await send("api/vizita.php?pagina=inventata&atinge=1", { from: "10.0.2.1", agent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15" });
  await send("api/vizita.php?pagina=acasa", { from: "10.0.2.2", agent: "Mozilla/5.0 (compatible; Googlebot/2.1)" });
  const day = readData("vizite.json").zile;
  const [zi] = Object.values(day);
  assert.deepEqual(zi, { vizitatori: 10, afisari: { povesti: 9, jocuri: 1, altele: 1 } });
  const m = readData(`masurare/zi-${Object.keys(day)[0]}.json`);
  assert.deepEqual(m.i, { google: 1, ai: 1, retele: 1, cautare: 1, direct: 1, "alt-site": 4 });
  assert.deepEqual(m.t, { "blog.exemplu.ro": 2, "alte site-uri": 2 });
  assert.deepEqual(m.d, { telefon: 9, tableta: 1 });
  assert.equal(Object.values(m.o).reduce((a, b) => a + b), 11);
  for (const f of readdirSync(data("")).filter((f) => f.endsWith(".json"))) assert.ok(!readFileSync(data(f), "utf-8").includes("10.0."), `${f} ține o adresă`);
});

test("măsurarea: activități, foi și viteză, doar cu id-uri de pe site și cu valori mărginite", async () => {
  forget();
  const id = `${GAME}-1`;
  const ok = await send("api/masurare.php", { body: { p: "jocuri", a: { [id]: [1, 1, 3, 1, 95], [LESSON]: [1, 0, 0, 0, 0], "nu-exista": [1, 1, 0, 1, 5], "<b>": [1] },
    s: { [STORY.id]: [0, 3], "ana-k7p2qx": [0, 2] }, v: { l: 1800, i: 90, c: 20, x: 5 } } });
  assert.deepEqual([ok.status, ok.data], [200, { numarat: true }]);
  await send("api/masurare.php", { body: { p: "poveste", a: { [id]: [-5, 1e9, 1e9, 1e9, 1e9] }, s: { [STORY.id]: [4, 9999] }, v: { l: 1e12, c: "mult" } } });
  const [file] = readdirSync(data("masurare"));
  const m = readData(`masurare/${file}`);
  assert.deepEqual(m.a, { [id]: [1, 6, 503, 6, 9095], [LESSON]: [1, 0, 0, 0, 0] });
  assert.deepEqual(m.p, { [STORY.id]: Array(STORY.pages + 2).fill(1) });
  assert.deepEqual(Object.keys(m.v), ["jocuri|telefon", "poveste|telefon"]);
  assert.equal(m.v["poveste|telefon"].l.at(-1), 1);
  assert.ok(!("c" in m.v["poveste|telefon"]) && !JSON.stringify(m).includes("ana-"));
  for (const [body, status] of [["nu e json", 400], [{ p: "necunoscuta" }, 400], ["[]", 400], [`{"p":"jocuri","a":"${"x".repeat(7000)}"}`, 413], [{ p: "jocuri", a: [[[[[1]]]]] }, 400]]) {
    assert.equal((await send("api/masurare.php", { body })).status, status, JSON.stringify(body).slice(0, 40));
  }
  assert.equal((await fetch(`${base}/api/masurare.php`)).status, 405);
});

test("de pe alt site nu se poate număra, raporta sau vota", async () => {
  for (const path of ["vizita.php?pagina=acasa", "masurare.php", "erori.php", `citiri.php?id=${STORY.id}`, `parere.php?id=${STORY.id}&nota=3`]) {
    const body = { p: "acasa", mesaj: "fals" };
    assert.equal((await send(`api/${path}`, { body, headers: { Origin: "https://alt-site.ro" } })).status, 403, path);
    assert.equal((await send(`api/${path}`, { body, headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403, path);
    assert.notEqual((await send(`api/${path}`, { body, headers: { "Sec-Fetch-Site": "same-origin", Origin: base } })).status, 403, path);
  }
});

const marks = (n, value = 1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`fals${i}`, value]));
const day = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());

test("un val de adrese false nu blochează nimic: amprentele sunt mărginite, fișierele umflate nu se citesc", async () => {
  forget(); wipe("vizite.json", "erori.json");
  await send("api/vizita.php?pagina=acasa");
  const visitors = () => readData("vizite.json").zile[day()];
  // aceeași conexiune IPv6 (/64) e un singur vizitator, oricâte adrese ar avea
  for (const end of ["1", "2", "abcd:1"]) await send("api/vizita.php?pagina=acasa", { from: `2001:db8:1:2::${end}` });
  assert.deepEqual(visitors(), { vizitatori: 2, afisari: { acasa: 4 } });
  // plin: afișarea se numără, vizitatorul nu, iar fișierul nu mai crește
  const file = `amprente-vizita-${day()}.json`;
  writeFileSync(data(file), JSON.stringify(marks(20000)));
  await send("api/vizita.php?pagina=acasa", { from: "10.9.0.1" });
  assert.deepEqual(visitors(), { vizitatori: 2, afisari: { acasa: 5 } });
  assert.equal(Object.keys(readData(file)).length, 20000);
  // umflat dinainte (de versiunea veche): nu se citește, se ia de la capăt
  writeFileSync(data(file), " ".repeat(40e6));
  assert.equal((await send("api/vizita.php?pagina=acasa", { from: "10.9.0.1" })).status, 200);
  assert.equal(Object.keys(readData(file)).length, 1);
  // chiar și fișierul cu totaluri: se reface din copie, iar cel umflat rămâne deoparte
  writeFileSync(data("vizite.json"), " ".repeat(40e6));
  assert.equal((await send("api/vizita.php?pagina=acasa", { from: "10.9.0.2" })).status, 200);
  assert.ok(statSync(data("vizite.json")).size < 10000 && visitors().vizitatori >= 1);
  wipe(...readdirSync(data("")).filter((f) => f.includes("-stricat-")));
  // părerile: peste limită se uită cele mai vechi, votul merge mai departe
  const old = Math.floor(Date.now() / 1000) - 3600;
  writeFileSync(data("pareri.json"), JSON.stringify({ totaluri: {}, recente: marks(20000, old) }));
  assert.equal((await send(`api/parere.php?id=${STORY.id}&nota=3`, { from: "10.9.0.3" })).data.numarat, true);
  assert.equal(Object.keys(readData("pareri.json").recente).length, 20000);
  assert.equal((await send(`api/parere.php?id=${STORY.id}&nota=3`, { from: "2001:db8:1:2::1" })).data.numarat, true);
  assert.equal((await send(`api/parere.php?id=${STORY.id}&nota=3`, { from: "2001:db8:1:2::99" })).data.numarat, false, "același /64 nu votează de două ori");
});

test("rapoartele false nu ascund erorile adevărate: o cotă pe rețea, iar primele ale fiecăreia se notează mereu", async () => {
  forget(); wipe("erori.json");
  writeFileSync(data("erori.json"), JSON.stringify({ grupuri: {}, zi: day(), azi: 1000 })); // plafonul zilei e atins
  const report = (mesaj, from) => send("api/erori.php", { body: { tip: "js", mesaj }, from });
  assert.equal((await report("adevărată", "10.3.0.1")).status, 200);
  assert.ok(JSON.stringify(readData("erori.json")).includes("adevărată"));
  for (let i = 0; i < 40; i++) await report(`fals ${i}`, `2001:db8:9:9::${i + 1}`);
  assert.equal((await report("încă una", "2001:db8:9:9::ffff")).status, 429);
  assert.equal(Object.values(readData("erori.json").grupuri).filter((g) => g.mesaj.startsWith("fals")).length, 3);
});

test("„Ți-a plăcut povestea?”: o dată pe zi; părerile greșite sunt refuzate, totalurile nu sunt publice", async () => {
  forget(); wipe("pareri.json");
  const vote = (nota, id = STORY.id) => send(`api/parere.php?id=${id}&nota=${nota}`);
  const first = await vote(3);
  assert.equal(first.status, 200);
  assert.equal(first.data.numarat, true);
  assert.equal((await vote(1)).data.numarat, false, "același vizitator, aceeași zi: nu se mai numără");
  assert.equal((await vote(7)).status, 400);
  assert.equal((await vote(3, "nu-exista")).status, 404);
  assert.equal((await fetch(`${base}/api/parere.php`)).status, 405);
  const v = await boss();
  const { data: panel } = await v.fetch("api/admin.php?f=perioada&zile=7");
  assert.ok(JSON.stringify(panel).includes(STORY.id));
  assert.equal(readData("pareri.json").totaluri[STORY.id]["3"], 1);
});

test("rapoartele de erori: cele invalide se refuză; fără linkuri secrete, coduri din mailuri sau alt text din adresă", async () => {
  forget(); wipe("erori.json");
  assert.equal((await send("api/erori.php", { body: "nu e json" })).status, 400);
  assert.equal((await fetch(`${base}/api/erori.php`)).status, 405);
  const report = async (body) => (await send("api/erori.php", { body })).status;
  assert.equal(await report({ tip: "js", mesaj: ["listă"] }), 400);
  assert.equal(await report({ tip: "imagine", mesaj: "nu s-a încărcat stories/ana-k7p2qx/x.webp",
    sursa: `${base}/api/previzualizare.php?id=ana-k7p2qx&f=x.webp`, pagina: "/poveste.html?x=1&id=ana-k7p2qx&y=2" }), 200);
  assert.equal(await report({ tip: "audio", mesaj: "voce", sursa: "", pagina: `/poveste.html?x=1&id=${STORY.id}&secret=2` }), 200);
  // codurile din mailuri stau după #: nu ajung în panou nici din pagină, nici din sursă, nici din mesaj
  const code = "c0d5".repeat(16);
  assert.equal(await report({ tip: "js", mesaj: `cod la ${base}/cont/#email-nou=${code} oprit`, sursa: `${base}/cont/#parola-noua=${code}`,
    pagina: `/cont/#confirmare=${code}` }), 200);
  assert.equal(await report({ tip: "js", mesaj: "a doua", sursa: `${base}/a.js?cheie=taina`, pagina: `/cont/?id=${STORY.id}#opreste-email=${code}&id=taina` }), 200);
  for (const url of ["api/citiri.php?id[]=x", "api/parere.php?id[]=x&nota[]=3"]) assert.equal((await send(url)).status, 404, url);
  const text = readFileSync(data("erori.json"), "utf-8");
  assert.ok(!text.includes("k7p2qx") && !/secret=|c0d5|taina|10\.0\.0\.1/.test(text), text);
  assert.ok(JSON.parse(text).grupuri && text.includes(STORY.id));
  assert.ok(!text.includes("Array"), "fără avertismente PHP");
});

test("un fișier de date stricat se reface din copie, nu pornește de la zero", async () => {
  await send("api/vizita.php", { body: { p: "acasa" } });
  mkdirSync(data("copii"), { recursive: true });
  writeFileSync(data("copii/citiri-2099-01-01.json"), JSON.stringify({ citiri: { [STORY.id]: 4321 }, zile: {} }));
  writeFileSync(data("citiri.json"), '{"citiri": {"x": 1');
  const reads = await (await fetch(`${base}/api/citiri.php`)).json();
  assert.equal(reads.citiri[STORY.id], 4321);
  assert.equal(readData("citiri.json").citiri[STORY.id], 4321);
  assert.ok(readdirSync(data("")).some((name) => name.startsWith("citiri-stricat-")), "fișierul stricat se păstrează");
  assert.ok(readdirSync(data("copii")).some((f) => f.startsWith("pareri-")), "copie zilnică pentru păreri");
  wipe("copii/citiri-2099-01-01.json", "citiri.json", ...readdirSync(data("")).filter((f) => f.startsWith("citiri-stricat-")));
});

test("curățenia zilei: amprentele de ieri, copiile stricate vechi și fișierele panoului vechi dispar; datele adunate rămân", async () => {
  forget();
  for (const f of ["amprente-erori-2020-01-01.json", "sesiuni.json", "autentificare-incercari.json", "previzualizare-incercari.json", "citiri-stricat-2020-01-01.json", "vizite-stricat-2099-01-01.json"]) writeFileSync(data(f), "{}");
  utimesSync(data("citiri-stricat-2020-01-01.json"), 1e9, 1e9);
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(data("admin-incercari.json"), JSON.stringify({ cheie: "x", locuri: { vechi: [now - 90000, 9], nou: [now, 2] } }));
  writeFileSync(data("vizite.json"), JSON.stringify({ zile: { "2026-01-02": { vizitatori: 7, afisari: { acasa: 9 } } }, azi: "2026-01-02", amprente: marks(3) }));
  await send("api/vizita.php?pagina=acasa");
  const left = readdirSync(data(""));
  assert.deepEqual(left.filter((f) => /^amprente-erori-2020|^sesiuni|incercari|stricat/.test(f) && !f.endsWith(".lock")), ["admin-incercari.json", "vizite-stricat-2099-01-01.json"]);
  assert.deepEqual(Object.keys(readData("admin-incercari.json").locuri), ["nou"], "amprentele rețelelor cu intrări greșite țin o oră");
  const v = readData("vizite.json");
  assert.equal(v.zile["2026-01-02"].vizitatori, 7);
  assert.ok(!("amprente" in v));
});

test("istoricul: după 400 de zile se adună pe luni, o singură dată, iar panoul îl arată", async () => {
  forget(); wipe("vizite.json");
  const zile = {};
  for (let i = 0; i < 410; i++) zile[new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)] = { vizitatori: 1, afisari: { acasa: 2 } };
  writeFileSync(data("vizite.json"), JSON.stringify({ zile }));
  mkdirSync(data("masurare"), { recursive: true });
  const old = Object.keys(zile).at(-1), month = old.slice(0, 7);
  writeFileSync(data(`masurare/zi-${old}.json`), JSON.stringify({ i: { google: 3 }, a: { [`${GAME}-1`]: [2, 1, 4, 1, 60] } }));
  writeFileSync(data(`masurare/luna-${month}.json`), JSON.stringify({ i: { google: 1 }, zile: ["2020-01-01"] }));
  await send("api/vizita.php?pagina=acasa");
  const v = readData("vizite.json");
  assert.equal(Object.keys(v.zile).length, 400);
  assert.equal(Object.values(v.luni).reduce((n, l) => n + l.vizitatori, 0) + Object.values(v.zile).reduce((n, l) => n + l.vizitatori, 0), 411 - (zile[day()] ? 0 : 0));
  assert.ok(!existsSync(data(`masurare/zi-${old}.json`)));
  assert.deepEqual(readData(`masurare/luna-${month}.json`), { i: { google: 4 }, a: { [`${GAME}-1`]: [2, 1, 4, 1, 60] }, zile: ["2020-01-01", old] });
});

test("contorul nu se oprește la sute de povești: detaliul pe zile ține 120 de zile, apoi pe luni; totalurile și istoricul rămân", { timeout: 60000 }, async () => {
  forget(); wipe("citiri.json", "copii");
  const back = (n) => { const d = new Date(`${day()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const zile = {}, citiri = { [STORY.id]: 5000 };
  for (let n = 0; n < 390; n++) zile[back(n)] = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [i ? `o-poveste-cu-un-nume-destul-de-lung-${i}` : STORY.id, 1]));
  writeFileSync(data("citiri.json"), JSON.stringify({ citiri, zile, recente: {}, ore: {} }));
  assert.ok(statSync(data("citiri.json")).size > 8e6);
  assert.equal((await send(`api/citiri.php?id=${STORY.id}`)).data.numarat, true);
  const stored = readData("citiri.json");
  assert.equal(stored.citiri[STORY.id], 5001);
  assert.ok(Object.keys(stored.zile).length <= 120 && statSync(data("citiri.json")).size < 6e6);
  const sum = (all) => Object.values(all).reduce((n, d) => n + (d[STORY.id] || 0), 0);
  assert.equal(sum(stored.zile) + sum(stored.luni), 391, "nicio citire pierdută");
  const v = await boss();
  const p = (await v.fetch("api/admin.php?f=perioada&zile=90")).data;
  assert.equal(p.intregi_inainte.citiri, 89 * 700, "și perioada dinainte rămâne întreagă");
  assert.ok(!readdirSync(data("")).some((f) => f.startsWith("citiri-stricat-")));
  // o copie prea mare nu se pune la loc: ar fi din nou prea mare, la nesfârșit
  writeFileSync(data("copii/citiri-2099-01-02.json"), JSON.stringify({ citiri: { [STORY.id]: 1 }, umplut: "x".repeat(8.1e6) }));
  writeFileSync(data("citiri.json"), "{stricat");
  assert.equal((await (await fetch(`${base}/api/citiri.php`)).json()).citiri[STORY.id], 5001);
  wipe("copii", "citiri.json", ...readdirSync(data("")).filter((f) => f.startsWith("citiri-stricat-")));
});

test("măsurarea merge și cu lista de rețele plină; o rețea nu poate umfla o activitate", async () => {
  forget();
  const id = `${GAME}-1`, body = { p: "jocuri", a: { [id]: [20, 20, 0, 0, 0] } };
  for (let i = 0; i < 15; i++) assert.equal((await send("api/masurare.php", { body, from: "10.6.0.1" })).status, 200);
  const day0 = () => readData(`masurare/zi-${day()}.json`).a[id];
  assert.deepEqual(day0().slice(0, 2), [60, 60], "cel mult 5 într-un pachet și 60 pe zi");
  writeFileSync(data(`amprente-masurare-${day()}.json`), JSON.stringify(marks(20000)));
  assert.deepEqual((await send("api/masurare.php", { body: { p: "jocuri", a: { [id]: [1, 0, 0, 0, 0] } }, from: "10.6.0.2" })).data, { numarat: true });
  assert.equal(day0()[0], 61);
});

test("o eroare văzută pe mai multe rețele nu poate fi scoasă din listă cu rapoarte false", async () => {
  forget(); wipe("erori.json");
  const report = (mesaj, from) => send("api/erori.php", { body: { tip: "js", mesaj }, from });
  for (const i of [1, 2, 3]) await report("adevărată", `10.4.0.${i}`);
  const stored = readData("erori.json"), [real] = Object.values(stored.grupuri);
  assert.equal(real.retele, 3);
  real.ultima = new Date(Date.now() - 36e5).toISOString();
  for (let i = 0; i < 199; i++) stored.grupuri[`f${i}`] = { ...real, mesaj: `fals ${i}`, retele: 1, amprente: {}, ultima: new Date(Date.now() - 1000).toISOString() };
  writeFileSync(data("erori.json"), JSON.stringify(stored));
  for (let i = 0; i < 5; i++) await report(`nou ${i}`, `10.4.1.${i}`);
  const text = readFileSync(data("erori.json"), "utf-8");
  assert.ok(Object.keys(JSON.parse(text).grupuri).length <= 200 && text.includes("adevărată") && !text.includes("10.4."));
  assert.ok(!JSON.stringify((await (await boss()).fetch("api/admin.php")).data.erori).includes("amprente"));
});

// ---------- intrarea ----------

test("fără ADMIN_ACTIVARE panoul spune doar ce lipsește: nicio dată, nicio intrare", async () => {
  forget();
  freshCode(site);
  adminAccess(site, { activation: "" });
  const v = visitor(base);
  assert.deepEqual((await v.fetch("api/admin.php?f=stare")).data, { stare: "neconfigurat", lipsa: ["ADMIN_ACTIVARE"] });
  assert.equal((await v.admin("intrare")).status, 401);
  assert.equal((await v.fetch("api/admin.php")).status, 401);
  adminAccess(site, { password: "" });
  assert.deepEqual((await v.fetch("api/admin.php?f=stare")).data.lipsa, ["ADMIN_PASSWORD"]);
});

test("prima intrare: parola și codul de activare, apoi telefonul; codurile de rezervă se văd o singură dată", async () => {
  forget();
  const v = visitor(base);
  assert.deepEqual((await v.fetch("api/admin.php?f=stare")).data, { stare: "intrare" });
  // un străin care știe doar parola nu își poate lega telefonul, iar răspunsul e același oriunde ar greși
  const wrong = [await v.admin("intrare", { cod: "" }), await v.admin("intrare", { cod: "123456" }), await v.admin("intrare", { parola: "alta", cod: ACTIVATION })];
  assert.deepEqual(new Set(wrong.map((r) => `${r.status} ${r.text}`)).size, 1);
  assert.equal(wrong[0].status, 401);
  const first = await v.admin("intrare", { cod: " COD-activare de-TEST " });
  assert.equal(first.data.stare, "legare", first.text);
  const partial = v.jar["iamlio-panou"];
  assert.match(first.data.cheie, /^[A-Z2-7]{32}$/);
  assert.equal((await v.fetch("api/admin.php")).status, 401, "fără telefon nu se vede nimic");
  assert.equal((await v.fetch("api/previzualizare.php?id=x&f=story.json")).status, 401);
  assert.equal((await v.admin("legare", { cod: "000000" })).status, 400);
  const tries = readData("admin-incercari.json");
  tries.locuri.total = [Math.floor(Date.now() / 1000), 60];
  writeFileSync(data("admin-incercari.json"), JSON.stringify(tries));
  const done = await v.admin("legare", { cod: totp(first.data.cheie) });
  assert.equal(done.data.stare, "gata", done.text);
  assert.equal(readData("admin-incercari.json").locuri.total, undefined, "greșelile de dinainte nu opresc un dispozitiv nou după legare");
  assert.equal(done.data.coduri.length, 10);
  assert.notEqual(v.jar["iamlio-panou"], partial, "cod nou de sesiune după fiecare pas");
  const stored = readFileSync(data("admin-pas2.php"), "utf-8");
  assert.ok(stored.startsWith("<?php exit; ?>") && !done.data.coduri.some((c) => stored.includes(c) || stored.includes(c.replace(/-/g, ""))));
  assert.equal(statSync(data("admin-pas2.php")).mode & 0o077, 0);
  // un cod de rezervă merge exact o dată; codul de activare nu mai folosește la nimic
  const w = visitor(base);
  assert.equal((await w.admin("intrare", { cod: ACTIVATION })).status, 401);
  assert.equal((await w.admin("intrare", { cod: done.data.coduri[0].toLowerCase() })).status, 200);
  assert.equal((await visitor(base).admin("intrare", { cod: done.data.coduri[0] })).status, 401);
});

test("codul de pe telefon: după RFC 6238, o singură dată, cu ceasul puțin greșit; după o parolă greșită rămâne bun", async () => {
  forget();
  assert.equal(totp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", Math.floor(1111111109 / 30)), "081804"); // vectorul din RFC, ca testul să nu se încreadă în el însuși
  const enter = (cod, parola = ADMIN) => visitor(base).post("api/admin.php?f=intrare", { parola, cod });
  const code = freshCode(site);
  assert.equal((await enter(code, "gresit")).status, 401);
  assert.equal((await enter(code)).status, 200);
  assert.equal((await enter(code)).status, 401, "același cod, a doua oară");
  const step = Math.floor(Date.now() / 30000);
  writePhone(site, { ...readPhone(site), ultimul: 0 });
  assert.equal((await enter(totp(SECRET, step - 4))).status, 401, "un cod de acum două minute");
  assert.equal((await enter(totp(SECRET, step + 1))).status, 200);
  assert.equal((await enter(totp(SECRET, step))).status, 401, "unul mai vechi decât ultimul folosit");
});

test("același cod trimis de zece ori deodată deschide o singură sesiune", async () => {
  forget();
  const code = freshCode(site);
  const all = await Promise.all(Array.from({ length: 8 }, () => visitor(base).post("api/admin.php?f=intrare", { parola: ADMIN, cod: code })));
  assert.equal(all.filter((r) => r.status === 200).length, 1, all.map((r) => r.status).join());
});

test("limitele: 10 greșeli pe rețea pe oră; proprietarul intră de pe dispozitivul lui sau cu un cod de rezervă", { timeout: 90000 }, async () => {
  forget();
  const mine = await boss();
  const saved = { ...mine.jar };
  const tryFrom = (from, cod = "111111", v = visitor(base), parola = "gresit") => v.post("api/admin.php?f=intrare", { parola, cod }, { "X-Forwarded-For": from });
  const codes = (await Promise.all(Array.from({ length: 12 }, () => tryFrom("10.5.0.1")))).map((r) => r.status);
  assert.deepEqual([codes.filter((c) => c === 401).length, codes.filter((c) => c === 429).length], [10, 2]);
  assert.equal((await tryFrom("10.5.0.1", freshCode(site), visitor(base), ADMIN)).status, 429, "nici codul bun nu mai trece din rețeaua blocată");
  const back = visitor(base);
  back.jar["iamlio-panou-stiut"] = saved["iamlio-panou-stiut"];
  assert.equal((await tryFrom("10.5.0.1", freshCode(site), back, ADMIN)).status, 200, "dispozitivul cunoscut are limita lui");
  const attempts = readData("admin-incercari.json");
  attempts.locuri.total = [Math.floor(Date.now() / 1000), 100];
  writeFileSync(data("admin-incercari.json"), JSON.stringify(attempts));
  assert.equal((await tryFrom("10.5.0.2", freshCode(site), visitor(base), ADMIN)).status, 429, "limita totală, de pe multe rețele");
  assert.equal((await tryFrom("10.5.0.2", RESERVE[3], visitor(base), ADMIN)).status, 200, "un cod de rezervă trece mereu");
});

test("ADMIN_ACTIVARE nou dezleagă telefonul pierdut și închide sesiunile", async () => {
  forget();
  const v = await boss();
  const before = readPhone(site);
  adminAccess(site, { activation: "alt-cod-de-activare", id: "activare-2" });
  assert.deepEqual(readPhone(site), before);
  assert.equal((await v.fetch("api/admin.php")).status, 401);
  assert.deepEqual((await v.fetch("api/admin.php?f=stare")).data, { stare: "intrare" });
  assert.equal((await v.post("api/admin.php?f=intrare", { parola: ADMIN, cod: totp(SECRET) })).status, 401);
  assert.equal((await v.post("api/admin.php?f=intrare", { parola: ADMIN, cod: "altcoddeactivare" })).data.stare, "legare");
});

test("sesiunile: pe server doar amprente; 30 de minute nefolosite, 12 ore în total; „închide celelalte”; ieșirea", async () => {
  forget();
  const [a, b] = [await boss(), await boss()];
  const cookies = await a.post("api/admin.php?f=intrare", { parola: ADMIN, cod: freshCode(site) });
  for (const c of cookies.headers.getSetCookie()) assert.match(c, /HttpOnly; SameSite=Strict/i);
  const file = readFileSync(data("admin-sesiuni.json"), "utf-8");
  assert.ok(!file.includes(a.jar["iamlio-panou"]) && !file.includes(a.jar["iamlio-panou-stiut"]));
  const secure = await fetch(`${base}/api/admin.php?f=intrare`, { method: "POST", body: JSON.stringify({ parola: ADMIN, cod: freshCode(site) }),
    headers: { "Content-Type": "application/json", "X-Iamlio": "1", Origin: base, "X-Forwarded-Proto": "https" } });
  for (const c of secure.headers.getSetCookie()) assert.match(c, /^__Host-iamlio-panou.*path=\/; secure; HttpOnly; SameSite=Strict/i);
  a.sign = cookies.data.semn;
  assert.equal((await b.fetch("api/admin.php?f=securitate")).data.sesiuni.length, 3);
  assert.equal((await a.admin("inchide-celelalte")).status, 200);
  assert.equal((await b.fetch("api/admin.php")).status, 401);
  assert.equal((await a.fetch("api/admin.php")).status, 200);
  const age = (change) => { const s = readData("admin-sesiuni.json"); Object.values(s.sesiuni).forEach(change); writeFileSync(data("admin-sesiuni.json"), JSON.stringify(s)); };
  const now = Math.floor(Date.now() / 1000);
  const kept = readFileSync(data("admin-sesiuni.json"));
  age((s) => { s.vazut = now - 1801; });
  assert.equal((await a.fetch("api/admin.php")).status, 401, "nefolosită 30 de minute");
  writeFileSync(data("admin-sesiuni.json"), kept);
  age((s) => { s.expira = now - 1; });
  assert.equal((await a.fetch("api/admin.php")).status, 401, "12 ore de la intrare");
  writeFileSync(data("admin-sesiuni.json"), kept);
  const copy = { ...a.jar };
  assert.equal((await a.admin("iesire")).status, 200);
  const thief = visitor(base);
  Object.assign(thief.jar, copy);
  assert.equal((await thief.fetch("api/admin.php")).status, 401, "un cookie copiat nu mai merge după ieșire");
});

test("sesiunile, cookie-urile și intrarea panoului vechi nu mai deschid nimic, nici previzualizarea", async () => {
  forget();
  const token = "ab".repeat(32);
  const { createHash } = await import("node:crypto");
  writeFileSync(data("sesiuni.json"), JSON.stringify({ [createHash("sha256").update(token).digest("hex")]: { expira: 4e9, parola: "parola-1" } }));
  for (const name of ["iamlio_admin", "iamlio-panou", "__Host-iamlio-admin"]) {
    const headers = { Cookie: `${name}=${token}` };
    assert.equal((await fetch(`${base}/api/admin.php`, { headers })).status, 401, name);
    assert.equal((await (await fetch(`${base}/api/previzualizare.php?stare=1`, { headers })).json()).autentificat, false, name);
    assert.equal((await fetch(`${base}/api/previzualizare.php?id=x&f=story.json`, { headers })).status, 401, name);
  }
  for (const path of ["admin.php", "previzualizare.php"]) {
    const r = await fetch(`${base}/api/${path}`, { method: "POST", body: new URLSearchParams({ parola: ADMIN }) });
    assert.ok([403, 405].includes(r.status) && !r.headers.getSetCookie().length, `${path}: ${r.status}`);
  }
  const v = await boss();
  assert.equal((await v.fetch("api/previzualizare.php?stare=1")).data.autentificat, true);
  assert.equal((await v.fetch("api/previzualizare.php?id=nu-exista&f=story.json")).status, 404);
});

test("acțiunile: doar POST din panou, cu semnul sesiunii; cele grave cer parola și un cod nou", async () => {
  forget();
  const v = await boss();
  const act = (headers, options = {}) => v.fetch("api/admin.php?f=sterge-erori", { method: "POST", body: "{}",
    headers: { "Content-Type": "application/json", "X-Iamlio": "1", Origin: base, "X-Semn": v.sign, ...headers }, ...options });
  for (const bad of [{ "X-Semn": "" }, { "X-Semn": "f".repeat(48) }, { Origin: "https://alt-site.ro" }, { Origin: "null" }, { "X-Iamlio": "" }, { "Content-Type": "text/plain" }]) {
    assert.equal((await act(bad)).status, 403, JSON.stringify(bad));
  }
  assert.equal((await act({})).status, 200);
  assert.equal((await v.fetch("api/admin.php?f=sterge-erori")).status, 404, "GET nu schimbă nimic");
  assert.equal((await v.admin("telefon-nou", { parola: "gresit" })).status, 403);
  assert.equal((await v.admin("telefon-nou", { cod: "123456" })).status, 403);
  const again = await v.admin("telefon-nou");
  assert.match(again.data.cheie, /^[A-Z2-7]{32}$/);
  assert.equal(readPhone(site).secret, SECRET, "telefonul vechi merge până e confirmat cel nou");
  const other = await boss();
  const bound = await v.admin("legare", { cod: totp(again.data.cheie) });
  assert.equal(bound.data.stare, "gata", bound.text);
  assert.equal((await other.fetch("api/admin.php")).status, 401, "ce era deschis cu telefonul vechi s-a închis");
  assert.equal(readPhone(site).secret, again.data.cheie);
});

test("jurnalul spune ce s-a făcut, fără adrese IP, parole sau coduri", async () => {
  forget();
  await visitor(base).admin("intrare", { parola: "parola-gresita-scrisa" });
  const v = await boss();
  await v.admin("coduri-noi");
  const { jurnal, greseli, coduri_ramase } = (await v.fetch("api/admin.php?f=securitate")).data;
  assert.deepEqual(jurnal.map((j) => j.fapt), ["coduri-noi", "intrare"]);
  assert.deepEqual(greseli.map((g) => g.n), [1], "greșelile străinilor stau separat");
  assert.equal(coduri_ramase, 10);
  const text = readFileSync(data("admin-jurnal.log"), "utf-8");
  assert.ok(!/127\.0\.0\.1|parola-/.test(text), text);
});

test("jurnalul scrie rezultatul: ce nu a mers e o încercare nereușită", async () => {
  forget();
  const v = await boss();
  await v.admin("coduri-noi", { parola: "gresit" });
  await v.admin("mail-proba", { catre: "a@exemplu.ro" });
  await v.admin("sterge-erori");
  const { jurnal } = (await v.fetch("api/admin.php?f=securitate")).data;
  assert.deepEqual(jurnal.map((j) => [j.fapt, j.reusit]), [["sterge-erori", true], ["mail-proba", false], ["coduri-noi", false], ["intrare", true]]);
});

test("o mie de intrări greșite fac un singur rând pe oră și nu ating jurnalul faptelor", { timeout: 60000 }, async () => {
  forget();
  const v = await boss();
  const before = readFileSync(data("admin-jurnal.log"), "utf-8");
  await Promise.all(Array.from({ length: 12 }, (_, i) => visitor(base).post("api/admin.php?f=intrare", { parola: "x", cod: "111111" }, { "X-Forwarded-For": `10.8.0.${i}` })));
  assert.equal(readFileSync(data("admin-jurnal.log"), "utf-8"), before);
  const { greseli } = (await v.fetch("api/admin.php?f=securitate")).data;
  assert.ok(greseli.length <= 2 && greseli.reduce((n, g) => n + g.n, 0) === 12, JSON.stringify(greseli));
  assert.equal((await v.fetch("api/admin.php")).data.greseli_panou, 12);
});

test("limita totală: mai largă până se leagă telefonul; codurile doar scrise ca unele de rezervă intră în ea, cele adevărate nu", { timeout: 60000 }, async () => {
  forget();
  const total = (n) => { const d = existsSync(data("admin-incercari.json")) ? readData("admin-incercari.json") : {}; d.locuri = { total: [Math.floor(Date.now() / 1000), n] }; writeFileSync(data("admin-incercari.json"), JSON.stringify(d)); };
  const enter = (cod, from) => visitor(base).post("api/admin.php?f=intrare", { parola: ADMIN, cod }, { "X-Forwarded-For": from });
  await enter("gresit", "10.8.1.1");
  total(400);
  assert.equal((await enter(ACTIVATION, "10.8.1.2")).status, 429);
  total(100);
  assert.equal((await enter(ACTIVATION, "10.8.1.3")).data.stare, "legare", "străinii nu pot bloca prima intrare cu 40 de greșeli");
  freshCode(site);
  total(40);
  assert.equal((await enter("ABCD-EFGH-JKLM", "10.8.1.4")).status, 429, "un cod de rezervă ghicit");
  assert.equal((await enter(RESERVE[5], "10.8.1.5")).status, 200, "unul adevărat");
});

test("mailurile de avertizare: dispozitiv nou și multe încercări greșite, doar dacă există ADMIN_EMAIL", { timeout: 60000 }, async () => {
  forget();
  const smtp = await fakeSmtp();
  try {
    writeSecrets(site, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara" });
    await boss();
    adminAccess(site, { email: "proprietar@exemplu.ro" });
    const v = await boss();
    assert.match((await smtp.wait("proprietar@exemplu.ro", /dispozitiv nou/)).text, /dispozitiv/);
    await v.admin("intrare");
    await Promise.all(Array.from({ length: 10 }, () => visitor(base).admin("intrare", { parola: "gresit" })));
    await smtp.wait("proprietar@exemplu.ro", /încercări/);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(smtp.mails.length, 2, smtp.mails.map((m) => m.subject).join(" | "));
    assert.ok(!smtp.mails.some((m) => (m.text + m.html).includes("127.0.0.1")));
  } finally { smtp.close(); wipe("secrete.php"); }
});

test("browserul administratorului nu se numără, nici după ce a ieșit", async () => {
  forget(); wipe("vizite.json", "citiri.json", "pareri.json");
  const v = await boss();
  for (let i = 0; i < 2; i++) {
    assert.equal((await v.post("api/vizita.php?pagina=acasa")).data.numarat, false);
    assert.equal((await v.post("api/masurare.php", { p: "acasa", v: { l: 100 } })).data.numarat, false);
    assert.equal((await v.post(`api/citiri.php?id=${STORY.id}`)).data.numarat, false);
    assert.equal((await v.post(`api/parere.php?id=${STORY.id}&nota=3`)).data.numarat, false);
    await v.admin("iesire");
  }
  assert.equal((await v.fetch("api/admin.php")).status, 401);
});

// ---------- cifrele ----------

test("perioada: comparația cu perioada dinainte, procentele, p75 și „sub 5”", async () => {
  forget(); wipe("vizite.json", "citiri.json");
  const back = (n) => { const d = new Date(`${day()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  writeFileSync(data("vizite.json"), JSON.stringify({ zile: { [back(0)]: { vizitatori: 3, afisari: { acasa: 5 } }, [back(6)]: { vizitatori: 7, afisari: { jocuri: 5 } }, [back(7)]: { vizitatori: 4, afisari: { acasa: 4 } } } }));
  writeFileSync(data("citiri.json"), JSON.stringify({ citiri: {}, zile: { [back(1)]: { [STORY.id]: 12 } } }));
  mkdirSync(data("masurare"), { recursive: true });
  const lcp = Array(11).fill(0);
  lcp[1] = 4; lcp[4] = 4; // 4 sub 1 s, 4 între 2 și 2,5 s
  writeFileSync(data(`masurare/zi-${back(1)}.json`), JSON.stringify({ i: { google: 9, ai: 2 }, t: { "mic.ro": 1, "mare.ro": 8 }, o: { 20: 6, 21: 1 }, d: { telefon: 8, tableta: 1 },
    a: { [`${GAME}-1`]: [10, 6, 9, 5, 600], [`${GAME}-2`]: [3, 1, 9, 1, 9], [`${GAME}-3`]: [20, 1, 0, 0, 0] }, p: { [STORY.id]: [10, 9, 3, 3] }, v: { "acasa|telefon": { l: lcp }, "jocuri|tableta": { l: [2] } } }));
  const v = await boss();
  const p = (await v.fetch("api/admin.php?f=perioada&zile=7")).data;
  assert.deepEqual([p.acum.vizitatori, p.acum.afisari, p.acum.povesti, p.acum.povesti_terminate, p.acum.citiri], [10, 10, 10, "sub 5", 12]);
  // procentele: 6 zile întregi (fără cele 3 vizite de azi) cu aceleași 6 dinainte (fără ziua a șaptea)
  assert.deepEqual([p.intregi.vizitatori, p.intregi_inainte.vizitatori], [7, 0]);
  assert.deepEqual(p.serie.map((s) => s.vizitatori), [7, 0, 0, 0, 0, 0, "sub 5"], "nici pe zile nu se arată câțiva vizitatori");
  assert.ok(![...p.ore.flat(), ...Object.values(p.dispozitive)].some((n) => n > 0 && n < 5));
  assert.equal(p.dispozitive.tableta, "sub 5");
  assert.equal(p.serie.length, 7);
  assert.deepEqual(p.surse, { google: 9, ai: "sub 5" });
  assert.deepEqual(p.situri, [["mare.ro", 8], ["mic.ro", "sub 5"]]);
  assert.equal(p.ore.flat().filter(Boolean).join(), "6,sub 5");
  assert.deepEqual(p.activitati[`${GAME}-1`], { incepute: 10, terminate: 6, renunta: 40, greseli: 1.5, minute: 2 });
  assert.deepEqual(p.activitati[`${GAME}-2`], { incepute: "sub 5", terminate: "sub 5", renunta: null, greseli: null, minute: null });
  assert.deepEqual([p.medie.vizitatori, p.medie.povesti_terminate], [1.2, "sub 5"], "nici media nu dă de gol un total ascuns");
  const { foi, oprire, procent } = p.povesti[STORY.id];
  assert.deepEqual([foi, oprire, procent], [[100, 90, 40, 40], { foaia: 1, procent: 50 }, 40]);
  assert.deepEqual(p.viteza.map((x) => [x.pagina, x.masuratori, x.lcp]), [["acasa", 8, 2250], ["jocuri", "sub 5", null]]);
  assert.deepEqual([p.viteza_totala.lcp, p.viteza_totala.putine], [2188, ["lcp", "inp", "cls"]], "din câteva măsurători, fără „bun”");
  assert.deepEqual(p.activitati[`${GAME}-3`], { incepute: 20, terminate: "sub 5", renunta: 80, greseli: null, minute: null }, "nici procentul");
  for (const [zile, n] of [[8, 8], [30, 30], [90, 90], [365, 12]]) {
    const more = (await v.fetch(`api/admin.php?f=perioada&zile=${zile}`)).data;
    assert.equal(more.serie.length, n);
    if (zile !== 365) assert.equal(more.acum.vizitatori, 14, String(zile));
  }
  assert.equal((await v.fetch("api/admin.php?f=perioada&zile=9999")).status, 400);
});

test("CSV: formulele din textele vizitatorilor nu rulează în Excel; fără sesiune nu se descarcă", async () => {
  forget(); wipe("erori.json");
  await send("api/erori.php", { body: { tip: "js", mesaj: "=HYPERLINK(\"http://rau\";\"x\")", sursa: "@SUM(1)" }, from: "10.7.0.1" });
  await send("api/erori.php", { body: { tip: "js", mesaj: "\t+cmd|' /C calc'!A0", sursa: "-2+3" }, from: "10.7.0.1" });
  assert.equal((await visitor(base).fetch("api/admin.php?f=csv&ce=erori")).status, 401);
  const v = await boss();
  const csv = await v.fetch("api/admin.php?f=csv&ce=erori");
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /attachment/);
  assert.ok(csv.text.includes(`"'=HYPERLINK(""http://rau"";""x"")"`) && csv.text.includes(`"'+cmd`) && csv.text.includes(`"'@SUM(1)"`), csv.text);
  assert.ok(!/(^|;)"[=+@-]/m.test(csv.text), csv.text);
  // nume omenești, iar „alte site-uri” nu se adună de două ori
  mkdirSync(data("masurare"), { recursive: true });
  writeFileSync(data(`masurare/zi-${day()}.json`), JSON.stringify({ i: { google: 9, "alt-site": 13 }, t: { "mare.ro": 8, "alt.ro": 5 }, a: { [`${GAME}-1`]: [10, 6, 9, 5, 600] },
    p: { [STORY.id]: [10, 9, 6, 6] }, v: { "jocuri|telefon": { l: [0, 0, 0, 0, 0, 0, 30] } } }));
  writeFileSync(data("admin-info.json"), JSON.stringify({ stories: [{ id: STORY.id, title: STORY.title }] }));
  const rows = async (ce) => (await v.fetch(`api/admin.php?f=csv&ce=${ce}&zile=30`)).text.replace("\uFEFF", "").trim().split("\r\n").map((r) => r.slice(1, -1).split('";"'));
  const sources = await rows("surse");
  assert.deepEqual(sources, [["De unde vin", "Site-ul", "Vizite"], ["Google", "", "9"], ["Alte site-uri", "mare.ro", "8"], ["Alte site-uri", "alt.ro", "5"]]);
  assert.deepEqual((await rows("povesti"))[1].slice(0, 4), [STORY.title, "10", "6", "60"]);
  const [, game] = await rows("activitati");
  assert.ok(/ · nivelul 1$/.test(game[0]) && / ani$/.test(game[1]), game.join());
  assert.deepEqual((await rows("viteza"))[1].slice(0, 2), ["Jocuri", "Telefon"]);
  for (const ce of ["trafic", "surse", "povesti", "activitati", "viteza"]) assert.equal((await v.fetch(`api/admin.php?f=csv&ce=${ce}&zile=30`)).status, 200, ce);
  assert.equal((await v.fetch("api/admin.php?f=csv&ce=parole&zile=30")).status, 404);
});

test("useri: la „oprit” panoul spune că sunt oprite", async () => {
  forget();
  const v = await boss();
  assert.deepEqual((await v.fetch("api/admin.php?f=useri")).data, { mod: "oprit" });
  assert.equal((await v.admin("user-cauta", { email: "a@exemplu.ro" })).status, 409);
});

test("useri: totaluri, un cont căutat după adresa exactă și acțiunile lui, cu aceleași limite ca pentru oricine", { timeout: 90000 }, async () => {
  const [stripe, smtp] = [await fakeStripe(), await fakeSmtp()];
  const port = await freePort();
  const at = `http://127.0.0.1:${port}`;
  const own = prepareSite("pornit", at);
  writeSecrets(own, { STRIPE_SECRET_KEY: "sk_test_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara" });
  const server = await startPhp(own, port);
  try {
    const user = visitor(at), v = visitor(at);
    assert.equal((await user.cont("inregistrare", { email: "parinte@exemplu.ro", termeni: true })).status, 200);
    const code = (await smtp.wait("parinte@exemplu.ro", /./)).code;
    assert.equal((await v.admin("intrare")).status, 200);
    assert.equal((await v.admin("user-cauta", { email: "parinte" })).status, 400, "doar adresa întreagă");
    assert.equal((await v.admin("user-cauta", { email: "altcineva@exemplu.ro" })).data.user, null);
    let found = (await v.admin("user-cauta", { email: " Parinte@Exemplu.ro " })).data.user;
    assert.equal(found.confirmat, null);
    assert.ok(!/parol|hash|argon|\$2y/i.test(JSON.stringify(found)), JSON.stringify(found));
    assert.equal((await v.admin("user-parola", { id: found.id })).status, 409);
    const confirm = await user.cont("confirmare", { cod: code, parola: "o-parola-lunga-de-test" });
    assert.equal(confirm.status, 200, confirm.text);
    assert.equal((await v.admin("user-confirmare", { id: found.id })).status, 409);
    const sent = [];
    for (let i = 0; i < 8; i++) sent.push((await v.admin("user-parola", { id: found.id })).status);
    assert.ok(sent[0] === 200 && sent.at(-1) === 429, sent.join());
    await smtp.wait("parinte@exemplu.ro", /parol/i);
    const totals = (await v.fetch("api/admin.php?f=useri")).data;
    assert.deepEqual([totals.conturi, totals.neconfirmate, totals.active_30, totals.platesc_acum, totals.pe_luna_bani], [1, 0, 1, 0, 0]);
    assert.equal(Object.values(totals.zile).at(-1).confirmate, 1);
    found = (await v.admin("user-cauta", { email: "parinte@exemplu.ro" })).data.user;
    assert.equal(found.dispozitive, 1);
    assert.equal((await v.admin("user-iesire", { id: found.id })).status, 200);
    assert.equal(sql(own, "SELECT COUNT(*) AS n FROM sesiuni")[0].n, 0);
    // ștergerea: parolă, cod și adresa scrisă întreagă
    assert.equal((await v.admin("user-sterge", { id: found.id, confirmare: "alta@exemplu.ro" })).status, 400);
    assert.equal((await v.admin("user-sterge", { id: found.id, confirmare: "parinte@exemplu.ro", parola: "gresit" })).status, 403);
    assert.equal((await v.admin("user-sterge", { id: found.id, confirmare: "parinte@exemplu.ro" })).status, 200);
    assert.equal(sql(own, "SELECT COUNT(*) AS n FROM utilizatori WHERE email = 'parinte@exemplu.ro'")[0].n, 0);
    await smtp.wait("parinte@exemplu.ro", /șters/i);
    const log = readFileSync(join(own, "api/data/admin-jurnal.log"), "utf-8");
    assert.ok(log.includes("user-sterge") && log.includes("p•••@exemplu.ro") && !log.includes("parinte@"), log);
    const guest = visitor(at);
    for (const f of ["user-cauta", "user-sterge"]) assert.equal((await guest.admin(f, { id: "x" })).status, 401);
  } finally { server.stop(); cleanup(own); stripe.close(); smtp.close(); }
});
