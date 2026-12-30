// Conturile și abonamentul pe PHP adevărat, cu Stripe și mailul imitate (conturi-fals.mjs): de la înregistrare până la expirare,
// plus încercările de a trece pe lângă reguli. Pe SQLite; cu TEST_DB_DSN (și TEST_DB_USER, TEST_DB_PASSWORD) pe MySQL/MariaDB.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont.test.mjs
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { ADMIN, ROOT, VERSION, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, runPhp, sql, startPhp, visitor, writeSecrets } from "./conturi-fals.mjs";

const PASSWORD = "trei cuvinte la rand";
const LOCKED_STORY = "stories/lio-si-omul-de-zapada/story.json";
const FREE_STORY = "stories/lio-si-steluta-cazatoare/story.json";
const LESSONS = "assets/lectii/romana-3-4.json";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const db = (text, values) => sql(site, text, values);

let site, base, php, stripe, smtp, secrets, port;
let count = 0;
const newEmail = () => `parinte${++count}@exemplu.ro`;

before(async () => {
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  [stripe, smtp] = await Promise.all([fakeStripe(), fakeSmtp()]);
  site = prepareSite("pornit", base);
  // în `pornit` cheia trebuie să fie „live” (una inventată): obiectele Stripe-ului fals primesc livemode în teste
  secrets = { STRIPE_SECRET_KEY: "sk_live_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara",
    SMTP_USER: "u", SMTP_PASSWORD: "p", SMTP_FROM: "contact@iamlio.ro",
    ...(process.env.TEST_DB_DSN ? { DB_DSN: process.env.TEST_DB_DSN, DB_USER: process.env.TEST_DB_USER || "", DB_PASSWORD: process.env.TEST_DB_PASSWORD || "" } : {}) };
  stripe.key = secrets.STRIPE_SECRET_KEY;
  writeSecrets(site, secrets);
  php = await startPhp(site, port);
  if (process.env.TEST_DB_DSN) for (const { t } of db("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()")) if (t !== "setari") db(`DELETE FROM ${t}`);
  const boss = await admin();
  const prepared = await boss.admin("stripe-pregateste");
  assert.equal(prepared.status, 200, prepared.text);
});

after(() => {
  php?.stop();
  stripe?.close();
  smtp?.close();
  cleanup(site);
});

beforeEach(() => db("DELETE FROM limite")); // toate testele vin de la aceeași adresă

// ---------- ajutoare ----------

async function admin() {
  const v = visitor(base);
  const res = await v.admin("intrare", { parola: ADMIN });
  assert.equal(res.status, 200, res.text);
  return v;
}

async function register(email = newEmail(), more = {}) {
  const v = visitor(base);
  const res = await v.cont("inregistrare", { email, parola: PASSWORD, termeni: true, ...more });
  assert.equal(res.status, 200, res.text);
  return { v, email, res };
}

async function account(more) {
  const { v, email } = await register(undefined, more);
  const mail = await smtp.wait(email, /Confirmă/);
  const res = await v.cont("confirmare", { cod: mail.code });
  assert.equal(res.status, 200, res.text);
  v.email = email;
  v.id = db("SELECT id FROM utilizatori WHERE email = ?", [email])[0].id;
  return v;
}

const session = (v) => Object.values(stripe.sessions).findLast((x) => x.client_reference_id === v.id);

// Trimite un eveniment ca Stripe: semnat, cu livemode după cheie.
async function send(type, object, { sign = {}, event = {}, header } = {}) {
  const body = JSON.stringify(stripe.event(type, object, { livemode: true, ...event }));
  const res = await fetch(`${base}/api/stripe.php`, { method: "POST", body, headers: { "Content-Type": "application/json; charset=utf-8", "Stripe-Signature": header ?? stripe.sign(body, sign) } });
  return { status: res.status, data: await res.json(), body };
}

async function subscriber() {
  const v = await account();
  const res = await v.plan("porneste");
  assert.equal(res.status, 200, res.text);
  v.sub = stripe.complete(session(v));
  v.sub.livemode = true;
  assert.equal((await send("checkout.session.completed", session(v))).status, 200);
  return v;
}

const plan = async (v) => { const { data } = await v.cont("stare"); return { ...data.abonament, acces: data.acces }; };

// ---------- drumul întreg ----------

test("de la înregistrare la probă, plată, anulare și expirare; accesul vine numai de la Stripe", async () => {
  const { v, email } = await register();
  assert.equal((await v.cont("stare")).data.autentificat, false, "cont abia după confirmare");
  assert.equal((await v.cont("intrare", { email, parola: PASSWORD })).data.eroare, "neconfirmat");
  const mail = await smtp.wait(email, /Confirmă/);
  assert.match(mail.text, new RegExp(`${base}/cont/#confirmare=`), "codul stă după #, iar adresa e a site-ului");
  assert.match(mail.head, /^From: Lio <contact@iamlio\.ro>/m);
  const confirmed = await v.cont("confirmare", { cod: mail.code });
  assert.equal(confirmed.data.stare.acces, "gratuit");
  await smtp.wait(email, /Bine ai venit/);
  v.id = db("SELECT id FROM utilizatori WHERE email = ?", [email])[0].id;
  assert.deepEqual(await plan(v), { stare: "fara", pana_la: null, se_reinnoieste: false, proba_disponibila: true, acces: "gratuit" });
  assert.equal((await v.fetch(LOCKED_STORY)).status, 402);

  const started = await v.plan("porneste", { incepere_imediata: true, versiune_termeni: "2026-12-30" });
  assert.match(started.data.adresa, /^https:\/\/checkout\.stripe\.com\//);
  const { form } = session(v);
  assert.equal(form.mode, "subscription");
  assert.equal(form.locale, "ro");
  assert.equal(form.subscription_data.trial_period_days, "7");
  assert.equal(form.subscription_data.metadata.incepere_imediata, "da");
  assert.equal(form.payment_method_collection, "always");
  assert.equal(form.success_url, `${base}/cont/?abonare=gata`);
  assert.equal(stripe.prices[form.line_items[0].price].unit_amount, 999);
  assert.ok(stripe.requests.every((r) => r.version === VERSION), "versiunea API-ului e fixată la fiecare cerere");
  await v.fetch("cont/?abonare=gata");
  assert.equal((await plan(v)).acces, "gratuit", "adresa de întoarcere nu dă acces");

  v.sub = stripe.complete(session(v));
  v.sub.livemode = true;
  assert.equal((await send("checkout.session.completed", session(v))).status, 200);
  let state = await plan(v);
  assert.equal(state.stare, "proba");
  assert.equal(state.acces, "tot");
  assert.equal(state.proba_disponibila, false);
  assert.equal(Date.parse(state.pana_la) / 1000, v.sub.trial_end);
  const story = await v.fetch(LOCKED_STORY);
  assert.equal(story.status, 200);
  assert.ok(story.data.pages.length > 5);
  assert.match(story.headers.get("cache-control"), /private.*no-store/);
  const started2 = await smtp.wait(email, /7 zile gratuite au început/);
  assert.match(started2.text, /Prima plată, de 9,99 lei, se face pe \d+ \w+ \d{4}/);
  assert.equal((await v.plan("porneste")).data.eroare, "ai-deja");

  await send("customer.subscription.trial_will_end", v.sub);
  await smtp.wait(email, /se termină pe/);
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_x", object: "invoice", customer: v.sub.customer });
  state = await plan(v);
  assert.deepEqual([state.stare, state.se_reinnoieste], ["activ", true]);
  await smtp.wait(email, /e activ/);

  const cancelled = await v.plan("anuleaza");
  assert.equal(v.sub.cancel_at_period_end, true);
  assert.deepEqual([cancelled.data.stare.abonament.stare, cancelled.data.stare.acces, cancelled.data.stare.abonament.se_reinnoieste], ["anulat", "tot", false]);
  await smtp.wait(email, /a fost anulat/);
  assert.equal((await v.plan("reia")).data.stare.abonament.stare, "activ");
  v.sub.cancel_at = v.sub.items.data[0].current_period_end; // portalul Stripe anulează prin dată, nu prin cancel_at_period_end
  await send("customer.subscription.updated", v.sub);
  assert.equal((await plan(v)).stare, "anulat");
  assert.equal((await v.plan("reia")).data.stare.abonament.stare, "activ");
  assert.equal(v.sub.cancel_at, null);
  await v.plan("anuleaza");

  stripe.end(v.sub);
  await send("customer.subscription.deleted", v.sub);
  state = await plan(v);
  assert.deepEqual([state.stare, state.acces], ["expirat", "gratuit"]);
  assert.equal((await v.fetch(LOCKED_STORY)).status, 402);

  await v.plan("porneste");
  assert.equal(session(v).form.subscription_data.trial_period_days, undefined, "proba e o singură dată");
});

test("fără webhook, contul află de la Stripe când omul se întoarce de la plată", async () => {
  const v = await account();
  await v.plan("porneste");
  stripe.complete(session(v)).livemode = true;
  db("UPDATE utilizatori SET stripe_citit = 0 WHERE id = ?", [v.id]);
  assert.equal((await plan(v)).acces, "tot");
});

test("două file de plată nu fac două abonamente, iar un dublu clic nu face doi clienți", async () => {
  const v = await account();
  const both = await Promise.all([v.plan("porneste"), v.plan("porneste")]);
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  assert.equal(Object.values(stripe.customers).filter((c) => c.metadata.utilizator === v.id).length, 1);
  const open = Object.values(stripe.sessions).filter((x) => x.client_reference_id === v.id && x.status === "open");
  assert.equal(open.length, 1, "pagina de plată veche se închide");
  await v.plan("porneste");
  assert.equal(Object.values(stripe.sessions).filter((x) => x.client_reference_id === v.id && x.status === "open").length, 1);
});

test("plata eșuată: 7 zile de răgaz, apoi se închide; anularea atunci oprește de tot", async () => {
  const v = await subscriber();
  stripe.renew(v.sub, false);
  await send("invoice.payment_failed", { id: "in_y", object: "invoice", customer: v.sub.customer });
  assert.deepEqual([(await plan(v)).stare, (await plan(v)).acces], ["plata-esuata", "tot"]);
  await smtp.wait(v.email, /nu a reușit/);
  v.sub.items.data[0].current_period_start = now() - 8 * DAY;
  await send("customer.subscription.updated", v.sub);
  assert.deepEqual([(await plan(v)).stare, (await plan(v)).acces], ["plata-esuata", "gratuit"]);
  await v.plan("anuleaza");
  assert.equal(v.sub.status, "canceled");
});

test("un webhook pierdut nu lasă accesul deschis la nesfârșit; întreținerea întreabă singură Stripe", async () => {
  const v = await subscriber();
  db("UPDATE abonamente SET proba_sfarsit = ?, perioada_sfarsit = ? WHERE utilizator = ?", [now() - 4 * DAY, now() - 4 * DAY, v.id]);
  assert.equal((await plan(v)).acces, "gratuit");
  stripe.renew(v.sub);
  db("UPDATE utilizatori SET stripe_citit = 0 WHERE id = ?", [v.id]);
  await runPhp(site, "verifica_abonamentele();");
  assert.equal(db("SELECT stare FROM abonamente WHERE utilizator = ?", [v.id])[0].stare, "active", "fără ca omul să deschidă pagina");
  assert.deepEqual([(await plan(v)).stare, (await plan(v)).acces], ["activ", "tot"]);
});

// ---------- webhook ----------

test("webhook: semnătură greșită, veche, lipsă sau de alt fel → 400 și nimic schimbat", async () => {
  const v = await account();
  await v.plan("porneste");
  const sub = stripe.complete(session(v));
  sub.livemode = true;
  db("UPDATE utilizatori SET stripe_citit = ? WHERE id = ?", [now() + 1000, v.id]); // fără întrebarea directă din `stare`
  for (const options of [{ sign: { secret: "whsec_altul" } }, { sign: { t: now() - 301 } }, { sign: { t: now() + 400 } }, { header: "" }, { header: "t=abc,v1=" },
    { header: `t=${now()},v0=${"a".repeat(64)}` }]) {
    assert.equal((await send("checkout.session.completed", session(v), options)).status, 400, JSON.stringify(options));
  }
  const body = JSON.stringify(stripe.event("checkout.session.completed", session(v), { livemode: true }));
  const changed = await fetch(`${base}/api/stripe.php`, { method: "POST", body: body.replace("checkout", "Checkout"), headers: { "Stripe-Signature": stripe.sign(body) } });
  assert.equal(changed.status, 400, "corpul schimbat după semnare");
  assert.equal((await plan(v)).acces, "gratuit");
  assert.equal((await fetch(`${base}/api/stripe.php`)).status, 405);
  // în timpul schimbării secretului, Stripe trimite două semnături v1: ajunge una bună
  assert.equal((await send("checkout.session.completed", session(v), { sign: { extra: `v1=${"b".repeat(64)},` } })).status, 200);
  assert.equal((await plan(v)).acces, "tot");
});

test("webhook: dublat, reluat sau în ordine inversă, rezultatul e același și mailurile pleacă o singură dată", async () => {
  const v = await account();
  await v.plan("porneste");
  const sub = stripe.complete(session(v));
  sub.livemode = true;
  const old = structuredClone(sub);
  stripe.renew(sub);
  // întâi cel nou, apoi cele vechi (cu starea de atunci în ele)
  assert.equal((await send("invoice.paid", { id: "in_z", customer: sub.customer })).status, 200);
  assert.equal((await send("customer.subscription.created", old)).status, 200);
  assert.equal((await send("checkout.session.completed", session(v))).status, 200);
  assert.equal((await plan(v)).stare, "activ");
  const same = { event: { id: "evt_acelasi" } };
  const before = stripe.requests.length;
  assert.equal((await send("customer.subscription.updated", sub, same)).data.folosit, true);
  const read = stripe.requests.length;
  assert.ok(read > before);
  assert.equal((await send("customer.subscription.updated", sub, same)).data.folosit, false);
  assert.equal(stripe.requests.length, read, "al doilea nu mai întreabă nimic");
  await Promise.all([1, 2, 3].map(() => send("customer.subscription.trial_will_end", sub)));
  await smtp.wait(v.email, /e activ/);
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE utilizator = ? AND sablon = 'abonament-activ'", [v.id])[0].n, 1);
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE utilizator = ? AND sablon = 'proba-se-termina'", [v.id])[0].n, 0, "nu mai e în probă");
});

test("webhook: dacă Stripe nu răspunde, evenimentul nu se pierde; cel de test nu contează pe site-ul pornit", async () => {
  const v = await account();
  await v.plan("porneste");
  stripe.complete(session(v)).livemode = true;
  db("UPDATE utilizatori SET stripe_citit = ? WHERE id = ?", [now() + 1000, v.id]);
  const event = { event: { id: "evt_reluat" } };
  stripe.down = true;
  try { assert.equal((await send("checkout.session.completed", session(v), event)).status, 503); } finally { stripe.down = false; }
  assert.equal((await plan(v)).acces, "gratuit");
  assert.equal((await send("checkout.session.completed", session(v), { event: { livemode: false } })).data.folosit, false);
  assert.equal((await plan(v)).acces, "gratuit");
  assert.equal((await send("checkout.session.completed", session(v), event)).status, 200);
  assert.equal((await plan(v)).acces, "tot");
});

// ---------- parole, coduri, limite ----------

test("codurile din mail merg o singură dată și expiră; parola nouă închide toate sesiunile", async () => {
  const v = await account();
  const other = visitor(base);
  assert.equal((await other.cont("intrare", { email: v.email, parola: PASSWORD })).status, 200);
  await v.cont("parola-uitata", { email: v.email });
  const { code } = await smtp.wait(v.email, /Parolă nouă/);
  assert.equal((await v.cont("parola-noua", { cod: code, parola: "scurta" })).data.camp, "parola");
  const race = await Promise.all([1, 2, 3].map((n) => visitor(base).cont("parola-noua", { cod: code, parola: `alta parola lunga ${n}` })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 400, 400], "din trei cereri deodată, una singură folosește codul");
  assert.equal((await v.cont("stare")).data.autentificat, false);
  assert.equal((await other.cont("stare")).data.autentificat, false);
  assert.equal((await v.cont("intrare", { email: v.email, parola: PASSWORD })).status, 401);
  await smtp.wait(v.email, /s-a schimbat/);

  await v.cont("parola-uitata", { email: v.email });
  await new Promise((r) => setTimeout(r, 300));
  const second = smtp.mails.findLast((m) => m.to === v.email && /Parolă nouă/.test(m.subject));
  assert.notEqual(second.code, code);
  db("UPDATE coduri SET expira = ? WHERE utilizator = ?", [now() - 1, v.id]);
  assert.equal((await v.cont("parola-noua", { cod: second.code, parola: "inca o parola lunga" })).data.eroare, "cod-gresit");
  assert.equal((await v.cont("confirmare", { cod: second.code })).status, 400, "un cod de resetare nu confirmă un cont");
  assert.ok(!JSON.stringify(db("SELECT * FROM coduri")).includes(second.code), "în bază stă doar amprenta codului");
});

test("parolele ușor de ghicit sunt refuzate, iar cele bune nu apar nicăieri în clar", async () => {
  const v = visitor(base);
  for (const parola of ["1234567890", "parola1234", "Password123!", "aaaaaaaaaaaa", "qwertyuiop", "maria.pop2024", "scurta"]) {
    const res = await v.cont("inregistrare", { email: "maria.pop@exemplu.ro", parola, termeni: true });
    assert.deepEqual([res.status, res.data.camp], [400, "parola"], parola);
  }
  assert.equal((await v.cont("inregistrare", { email: "nu e email", parola: PASSWORD, termeni: true })).data.camp, "email");
  assert.equal((await v.cont("inregistrare", { email: "x@exemplu.ro\r\nBcc: y@exemplu.ro", parola: PASSWORD, termeni: true })).data.camp, "email");
  assert.equal((await v.cont("inregistrare", { email: newEmail(), parola: PASSWORD })).data.camp, "termeni");
  const a = await account();
  assert.match(db("SELECT parola FROM utilizatori WHERE id = ?", [a.id])[0].parola, /^\$(argon2id|2y)\$/);
});

test("nu se poate afla dacă o adresă are cont: același răspuns, același cod, aceeași durată", async () => {
  const v = await account();
  const time = async (action, body) => {
    const start = performance.now();
    const res = await visitor(base).cont(action, body);
    return { ms: performance.now() - start, same: JSON.stringify([res.status, res.data]) };
  };
  for (const [action, body] of [["inregistrare", { parola: PASSWORD, termeni: true }], ["parola-uitata", {}], ["retrimite", {}], ["intrare", { parola: "alta parola gresita" }]]) {
    const times = { yes: [], no: [] };
    for (let i = 0; i < 3; i++) {
      const yes = await time(action, { ...body, email: v.email });
      const no = await time(action, { ...body, email: newEmail() });
      assert.equal(yes.same, no.same, action);
      times.yes.push(yes.ms);
      times.no.push(no.ms);
    }
    const middle = (list) => list.sort((a, b) => a - b)[1];
    assert.ok(Math.abs(middle(times.yes) - middle(times.no)) < 120, `${action}: ${JSON.stringify(times)}`);
    assert.ok(middle(times.no) >= 590, `${action}: durata e aceeași pentru toți`);
  }
  await smtp.wait(v.email, /Ai deja un cont/);
});

test("cine „rezervă” adresa altcuiva nu-i poate lua contul: contează ultima înregistrare", async () => {
  const email = newEmail();
  await register(email, { parola: "parola hotului rau" });
  const first = (await smtp.wait(email, /Confirmă/)).code;
  await register(email);
  for (let i = 0; i < 40 && smtp.mails.findLast((m) => m.to === email).code === first; i++) await new Promise((r) => setTimeout(r, 50));
  const second = smtp.mails.findLast((m) => m.to === email).code;
  const v = visitor(base);
  assert.equal((await v.cont("confirmare", { cod: first })).status, 400, "codul primei înregistrări nu mai merge");
  assert.equal((await v.cont("confirmare", { cod: second })).status, 200);
  assert.equal((await visitor(base).cont("intrare", { email, parola: "parola hotului rau" })).status, 401);
  assert.equal((await visitor(base).cont("intrare", { email, parola: PASSWORD })).status, 200);
});

test("limitele: după 10 parole greșite, 429 (și pentru o adresă fără cont); cel mult 3 mailuri pe oră la o adresă", async () => {
  const v = await account();
  for (const email of [v.email, newEmail()]) {
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await visitor(base).cont("intrare", { email, parola: "parola gresita rau" })).status);
    assert.deepEqual([codes.filter((c) => c === 401).length, codes.at(-1)], [10, 429]);
  }
  db("DELETE FROM limite");
  const before = db("SELECT COUNT(*) AS n FROM mailuri WHERE catre = ?", [v.email])[0].n;
  for (let i = 0; i < 6; i++) assert.equal((await visitor(base).cont("parola-uitata", { email: v.email })).status, 200);
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE catre = ?", [v.email])[0].n - before, 3);
  assert.ok(!JSON.stringify(db("SELECT * FROM limite")).includes("127.0.0.1"), "adresa IP nu se salvează");
});

test("cererile de pe alt site sunt refuzate (CSRF), iar cookie-ul sesiunii e HttpOnly și Lax", async () => {
  const v = await account();
  const body = JSON.stringify({ parola: PASSWORD });
  for (const headers of [{ Origin: "https://rau.example" }, { Origin: "null" }, { Origin: "" }, { "X-Iamlio": "" }, { "Content-Type": "text/plain" },
    { "Content-Type": "application/x-www-form-urlencoded" }, { Origin: `${base}.rau.example` }]) {
    assert.equal((await v.post("api/cont.php?f=sterge", body, headers)).status, 403, JSON.stringify(headers));
    assert.equal((await v.post("api/abonament.php?f=porneste", "{}", headers)).status, 403);
  }
  assert.equal((await v.fetch("api/cont.php?f=sterge")).status, 405);
  const login = await fetch(`${base}/api/cont.php?f=intrare`, { method: "POST", body: JSON.stringify({ email: v.email, parola: PASSWORD }),
    headers: { "Content-Type": "application/json", "X-Iamlio": "1", Origin: base, "X-Forwarded-Proto": "https" } });
  const cookie = login.headers.getSetCookie()[0];
  assert.match(cookie, /^__Host-iamlio=[a-f0-9]{64};/);
  assert.match(cookie, /; path=\/; secure; HttpOnly; SameSite=Lax/i);
  assert.ok(!/domain=/i.test(cookie));
});

test("schimbarea parolei și a adresei: codul sesiunii se schimbă, adresa nouă se confirmă, cea veche e anunțată", async () => {
  const v = await account();
  const old = { ...v.jar };
  assert.equal((await v.cont("schimba-parola", { veche: "gresita rau tare", noua: "o parola noua noua" })).data.camp, "veche");
  assert.equal((await v.cont("schimba-parola", { veche: PASSWORD, noua: "o parola noua noua" })).status, 200);
  assert.equal((await v.cont("stare")).data.autentificat, true);
  const thief = visitor(base);
  Object.assign(thief.jar, old);
  assert.equal((await thief.cont("stare")).data.autentificat, false, "codul vechi nu mai merge");
  const fresh = newEmail();
  assert.equal((await v.cont("schimba-email", { parola: "o parola noua noua", email: fresh })).status, 200);
  assert.equal((await v.cont("stare")).data.email, v.email, "nimic nu se schimbă înainte de confirmare");
  const mail = await smtp.wait(fresh, /noua adresă/);
  const stranger = visitor(base);
  assert.equal((await stranger.cont("confirmare", { cod: mail.code })).status, 200);
  assert.equal((await stranger.cont("stare")).data.autentificat, false, "cine deschide mailul nu intră în contul altcuiva");
  assert.equal((await v.cont("stare")).data.email, fresh);
  await smtp.wait(v.email, /Adresa contului tău s-a schimbat/);
  const everywhere = visitor(base);
  await everywhere.cont("intrare", { email: fresh, parola: "o parola noua noua" });
  assert.equal((await v.cont("iesire-peste-tot", {})).status, 200);
  assert.equal((await everywhere.cont("stare")).data.autentificat, false);
});

// ---------- progresul ----------

const progress = (a, more = {}) => ({ v: 1, progres: { v: 1, a }, unitati: [], favorite: {}, pagini: {}, ...more });

test("progresul: se unește fără să piardă o stea, în orice ordine, și de pe două dispozitive deodată", async () => {
  const v = await account({ progres: progress({ hraneste: { s: 2, p: "2026-10-01", u: "2026-10-02" } }) });
  const first = await v.cont("progres");
  assert.deepEqual(first.data.date.progres.a, { hraneste: { s: 2, p: "2026-10-01", u: "2026-10-02" } });
  const a = progress({ hraneste: { s: 1, n: 3, p: "2026-09-01", u: "2026-09-01" }, piata: { s: 3 } }, { unitati: ["b", "a"], favorite: { x: [1, 100] }, pagini: { x: [4, 50] } });
  const b = progress({ piata: { s: 1 } }, { unitati: ["c"], favorite: { x: [0, 200] }, pagini: { x: [9, 40] } });
  await Promise.all([v.cont("progres", { date: a }), v.cont("progres", { date: b })]);
  const { data } = await v.cont("progres");
  assert.deepEqual(data.date, { v: 1, progres: { v: 1, a: { hraneste: { s: 2, n: 3, p: "2026-09-01", u: "2026-10-02" }, piata: { s: 3 } } }, unitati: ["a", "b", "c"],
    favorite: { x: [0, 200] }, pagini: { x: [4, 50] } });
  assert.equal(data.versiune, 3);
  const again = await v.cont("progres", { date: a });
  assert.equal(again.data.versiune, 3, "nimic nou → aceeași versiune");
  assert.equal((await v.cont("stare")).data.progres_versiune, 3);
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => v.cont("progres", { date: progress({ [`joc-${i}`]: { s: 1 } }) })));
  assert.ok(many.every((r) => r.status === 200), many.map((r) => r.status).join());
  assert.equal(Object.keys((await v.cont("progres")).data.date.progres.a).length, 14, "douăsprezece deodată: niciuna pierdută");
});

test("progresul: date stricate sau uriașe nu strică nimic", async () => {
  const v = await account();
  await v.cont("progres", { date: progress({ bun: { s: 2 } }) });
  const bad = { v: 99, progres: { v: 9, a: { "../../etc": { s: 3 }, "<img>": { s: 3 }, bun: { s: "x", n: -4, p: "2026-13-45", u: "9999-01-01" }, mult: { s: 1e99, n: 1e99 }, lista: [1], text: "x" } },
    unitati: [1, null, "ok", { a: 1 }, "ok"], favorite: { x: "y", z: [1], w: [7, 1e30] }, pagini: "nimic", altceva: { mare: 1 } };
  const res = await v.cont("progres", { date: bad });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.data.date.progres.a, { bun: { s: 2 }, lista: { s: 0 }, mult: { s: 3, n: 99 } });
  assert.deepEqual([res.data.date.unitati, res.data.date.pagini, Object.keys(res.data.date.favorite)], [["ok"], {}, ["w"]]);
  assert.ok(!res.text.includes("altceva"));
  assert.equal((await v.cont("progres", { date: "text" })).status, 400);
  assert.equal((await v.post("api/cont.php?f=progres", "{stricat")).status, 400);
  assert.equal((await v.cont("progres", { date: { x: "y".repeat(400000) } })).status, 413);
  const huge = progress(Object.fromEntries(Array.from({ length: 9000 }, (_, i) => [`j${i}`, { s: 1 }])));
  assert.ok(Object.keys((await v.cont("progres", { date: huge })).data.date.progres.a).length <= 3000);
  assert.equal((await visitor(base).cont("progres", { date: progress({}) })).status, 401);
});

// ---------- conținutul încuiat ----------

test("conținutul: fără abonament doar partea gratuită, cu el tot", async () => {
  const guest = visitor(base);
  assert.equal((await guest.fetch(FREE_STORY)).status, 200);
  const locked = await guest.fetch(LOCKED_STORY);
  assert.deepEqual([locked.status, locked.data], [402, { incuiat: true }]);
  const lessons = await guest.fetch(LESSONS);
  assert.deepEqual([lessons.status, lessons.data.lectii.map((l) => l.id), lessons.data.recapitulari, lessons.data.incuiat], [200, ["silabe-doua"], [], true]);
  assert.match(lessons.headers.get("cache-control"), /private.*no-store/);
  const whole = JSON.parse(readFileSync(join(ROOT, "build/site", LESSONS), "utf-8"));
  // tot ce cere lecția gratuită e în fișierul ei
  const need = lessons.data.lectii[0].ecrane.flatMap((e) => [e.linie, e.greseala].filter(Boolean));
  assert.ok(need.length > 10 && need.every((x) => lessons.data.replici[x]));
  assert.ok(Object.keys(whole.replici).length > Object.keys(lessons.data.replici).length, "replicile celorlalte lecții nu pleacă");
  assert.deepEqual((await guest.fetch("assets/jocuri/silabe.json")).data.jocuri, []);
  assert.equal((await guest.fetch("assets/jocuri/hraneste.json")).data.jocuri[0].id, "hraneste");
  for (const open of ["stories/index.json", "assets/lectii/index.json", "assets/jocuri/index.json", "assets/lectii/comune.json"]) assert.equal((await guest.fetch(open)).status, 200, open);

  const v = await subscriber();
  assert.equal((await v.fetch(LESSONS)).text, readFileSync(join(ROOT, "build/site", LESSONS), "utf-8"), "exact fișierul întreg");
  assert.equal((await v.fetch("assets/jocuri/silabe.json")).data.jocuri.length, 3);
});

test("conținutul: nicio cale ocolitoare și niciun text întreg în partea publică", async () => {
  const guest = visitor(base);
  const secret = JSON.parse(readFileSync(join(ROOT, "build/site", LOCKED_STORY), "utf-8")).pages[5].text.slice(0, 40);
  const f = (value) => `api/continut.php?f=${value}`;
  const name = "stories/lio-si-omul-de-zapada";
  const paths = [f(`${name}/story.json`), f(`${name}/../lio-si-omul-de-zapada/story.json`), f(`${name}//story.json`), f(`./${name}/story.json`), f(`${name}/story.json%00`),
    f(`${name}/story.json%0a`), f(`${name}/STORY.JSON`), f(`${name.toUpperCase()}/story.json`), f(`${name}/story.json/`), f(`%2e%2e/api/data/continut/${name}/story.json`),
    f(`..%2fapi%2fdata%2fcontinut%2f${name}/story.json`), f(`%252e%252e/api/data/continut/${name}/story.json`), f(`${FREE_STORY}&f=${name}/story.json`),
    `api/continut.php?f[]=${name}/story.json`, f("../data/secrete.php"), f("api/data/secrete.php"), f("api/data/conturi.sqlite"), f("stories/index.json"), f("assets/cont.json"),
    `${name}/story.json/`, `${name}/story.json?x=1`, `${name}/%73tory.json`, `${name}/story%2ejson`, `${name}/Story.json`, `${name.replace("stories", "Stories")}/story.json`, `${name}/./story.json`,
    `api/data/continut/${name}/story.json`, `api/data/secrete.php`, `api/data/conturi.sqlite`];
  for (const path of paths) {
    const res = await guest.fetch(path);
    assert.ok([400, 402, 403, 404].includes(res.status) || (res.status === 200 && !res.text.includes(secret) && !/sk_live|replici/.test(res.text)), `${path}: ${res.status} ${res.text.slice(0, 80)}`);
    assert.ok(!res.text.includes(secret), path);
  }
  const forged = visitor(base);
  Object.assign(forged.jar, { iamlio_sesiune: "a".repeat(64), iamlio_proba: `${now() + 999}.${"a".repeat(64)}` });
  assert.equal((await forged.fetch(LOCKED_STORY)).status, 402);
  assert.equal((await guest.post(f(`${name}/story.json`))).status, 405);
  // textul nu mai e nicăieri în afara lui api/data
  const files = readdirSync(site, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => !f.startsWith(join(site, "api/data/")) && readFileSync(f).includes(secret)), []);
});

test("paginile pentru Google: la o poveste încuiată rezumatul și primele două pagini, la una gratuită tot", async () => {
  const story = (id) => JSON.parse(readFileSync(join(ROOT, `build/site/stories/${id}/story.json`), "utf-8"));
  const page = readFileSync(join(site, "p/lio-si-omul-de-zapada.html"), "utf-8");
  const data = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/.exec(page)[1]);
  assert.equal(data.isAccessibleForFree, false);
  assert.equal(data.hasPart.cssSelector, ".cu-abonament");
  assert.match(page, /class="moral cu-abonament"/);
  const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
  const pages = story("lio-si-omul-de-zapada").pages.map((p) => p.text.slice(0, 30));
  assert.ok(plain(page).includes(pages[1]) && !plain(page).includes(pages[2]));
  const full = readFileSync(join(site, "llms-full.txt"), "utf-8");
  assert.ok(full.includes(pages[1]) && !full.includes(pages[2]));
  assert.ok(full.includes(story("lio-si-steluta-cazatoare").pages.at(-1).text));
  assert.match(readFileSync(join(site, "p/lio-si-steluta-cazatoare.html"), "utf-8"), /"isAccessibleForFree": true/);
});

// ---------- ștergerea, datele, retragerea ----------

test("datele mele și ștergerea contului: abonamentul se oprește întâi; dacă Stripe nu răspunde, contul rămâne", async () => {
  const v = await subscriber();
  await v.cont("progres", { date: progress({ piata: { s: 3 } }) });
  const mine = (await v.cont("date")).data;
  assert.equal(mine.email, v.email);
  assert.equal(mine.profiluri[0].progres.progres.a.piata.s, 3);
  assert.equal(mine.dispozitive.filter((d) => d.acesta).length, 1);
  assert.ok(!/argon2|\$2y\$/.test(JSON.stringify(mine)), "fără parolă");
  assert.equal((await v.cont("sterge", { parola: "gresita rau tare" })).status, 400);
  stripe.down = true;
  try { assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 503); } finally { stripe.down = false; }
  assert.equal((await v.cont("stare")).data.autentificat, true);
  assert.equal(v.sub.status, "trialing");
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.equal(v.sub.status, "canceled");
  for (const table of ["sesiuni", "coduri", "abonamente", "profiluri", "mailuri", "jurnal"]) assert.deepEqual(db(`SELECT * FROM ${table} WHERE utilizator = ?`, [v.id]), [], table);
  assert.deepEqual(db("SELECT id FROM utilizatori WHERE id = ?", [v.id]), []);
  assert.equal((await v.cont("stare")).data.autentificat, false);
  await smtp.wait(v.email, /a fost șters/);
});

test("retragerea din 14 zile: se oprește pe loc, mail imediat, iar banii se întorc o singură dată", async () => {
  const v = await subscriber();
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_r", customer: v.sub.customer });
  const ask = { nume: "Un Părinte", email: v.email, confirmare: true };
  assert.equal((await v.plan("retragere", { ...ask, confirmare: false })).data.camp, "confirmare");
  assert.equal((await v.plan("retragere", { ...ask, email: newEmail() })).data.oprit, false, "altă adresă: nu e despre contul deschis");
  const done = await v.plan("retragere", ask);
  assert.ok(Math.abs(Date.parse(done.data.primit) / 1000 - now()) < 10);
  assert.equal(done.data.oprit, true, done.text);
  assert.equal(v.sub.status, "canceled");
  assert.equal((await plan(v)).acces, "gratuit");
  const mail = await smtp.wait(v.email, /cererea ta de retragere/);
  assert.match(mail.text, new RegExp(done.data.numar));
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE utilizator = ? AND sablon = 'anulare'", [v.id])[0].n, 0, "un singur mail, nu două");

  const boss = await admin();
  const state = (await boss.fetch("api/admin.php")).data.conturi;
  const row = state.retrageri.find((r) => r.id === done.data.numar);
  assert.equal(row.email, "p•••@exemplu.ro");
  assert.ok(!JSON.stringify(state).includes(v.email), "nicio adresă întreagă în panou");
  const refunds = await Promise.all([1, 2].map(() => boss.admin("retragere-returneaza", { id: row.id })));
  assert.deepEqual(refunds.map((r) => r.status).sort(), [200, 409]);
  assert.equal(stripe.refunds.filter((r) => stripe.payments.find((p) => p.payment.payment_intent === r.payment_intent && stripe.invoices[p.invoice].subscription === v.sub.id)).length, 1);
  assert.equal((await visitor(base).admin("retragere-returneaza", { id: row.id })).status, 401);
});

test("retragerea fără intrare în cont se înregistrează, dar nu oprește singură abonamentul altcuiva", async () => {
  const v = await subscriber();
  const known = await visitor(base).plan("retragere", { nume: "X", email: v.email, confirmare: true });
  const unknown = await visitor(base).plan("retragere", { nume: "X", email: newEmail(), confirmare: true });
  assert.deepEqual([known.status, known.data.oprit, Object.keys(known.data)], [unknown.status, unknown.data.oprit, Object.keys(unknown.data)]);
  assert.equal(v.sub.status, "trialing");
  db("UPDATE abonamente SET creat = ?, proba_sfarsit = ?, stare = 'active' WHERE utilizator = ?", [now() - 40 * DAY, now() - 15 * DAY, v.id]);
  assert.equal((await v.plan("retragere", { nume: "X", email: v.email, confirmare: true })).data.eroare, "termen-depasit");
});

// ---------- administrarea și întreținerea ----------

test("„Pregătește Stripe”: de oricâte ori, fără dubluri; panoul arată starea fără nicio cheie", async () => {
  const boss = await admin();
  const counts = () => [Object.keys(stripe.products).length, Object.values(stripe.prices).filter((p) => p.lookup_key).length, Object.keys(stripe.portals).length, Object.keys(stripe.webhooks).length];
  assert.deepEqual(counts(), [1, 1, 1, 1]);
  assert.equal((await boss.admin("stripe-pregateste")).status, 200);
  assert.deepEqual(counts(), [1, 1, 1, 1]);
  const [hook] = Object.values(stripe.webhooks);
  assert.deepEqual([hook.url, hook.api_version, hook.enabled_events.length], [`${base}/api/stripe.php`, VERSION, 8]);
  // secretul pierdut (bază nouă): webhook-ul se face din nou, cel vechi dispare
  db("DELETE FROM setari WHERE cheie = 'stripe_webhook_1'");
  assert.match((await boss.admin("stripe-pregateste")).data.mesaj, /refăcut/);
  assert.deepEqual(counts(), [1, 1, 1, 1]);
  assert.notEqual(Object.keys(stripe.webhooks)[0], hook.id);
  // alt preț (de ex. schimbat de mână în Stripe): se face cel de pe site, iar codul lui se mută
  Object.values(stripe.prices).find((p) => p.lookup_key).unit_amount = 500;
  const v = await account();
  assert.equal((await v.plan("porneste")).data.eroare, "stripe-nepregatit", "nu se ia alt preț decât cel arătat pe site");
  assert.match((await boss.admin("stripe-pregateste")).data.mesaj, /schimbat/);
  assert.equal((await v.plan("porneste")).status, 200);

  const page = await boss.fetch("api/admin.php");
  assert.ok(!/sk_live|whsec|SMTP_PASSWORD/.test(page.text));
  const { conturi } = page.data;
  assert.deepEqual([conturi.mod, conturi.stripe.fel, conturi.stripe.problema, conturi.stripe.webhook], ["pornit", "live", "", true]);
  assert.ok(conturi.totaluri.conturi > 5);
  assert.equal((await visitor(base).admin("stripe-pregateste")).status, 401);
  assert.equal((await boss.admin("mail-proba", { catre: "proprietar@exemplu.ro" })).status, 200);
  await smtp.wait("proprietar@exemplu.ro", /Mail de probă/);
});

test("mailul căzut nu strică înregistrarea: pleacă la următoarea încercare", async () => {
  smtp.refuse = true;
  let email;
  try {
    ({ email } = await register());
    for (let i = 0; i < 40 && !db("SELECT incercari FROM mailuri WHERE catre = ?", [email])[0].incercari; i++) await new Promise((r) => setTimeout(r, 50));
  } finally { smtp.refuse = false; }
  const [row] = db("SELECT * FROM mailuri WHERE catre = ?", [email]);
  assert.deepEqual([row.stare, row.incercari], ["asteapta", 1]);
  assert.ok(row.urmatoarea > now() + 30);
  db("UPDATE mailuri SET urmatoarea = 0 WHERE id = ?", [row.id]);
  await runPhp(site, "trimite_mailurile();");
  assert.ok((await smtp.wait(email, /Confirmă/)).code);
  assert.ok(!JSON.stringify(readdirSync(join(site, "api/data")).filter((f) => f.startsWith("erori.")).map((f) => readFileSync(join(site, "api/data", f), "utf-8"))).includes(email), "adresa nu ajunge în lista de erori");
});

test("întreținerea: șterge ce a expirat și copiază baza SQLite o dată pe zi, din cereri obișnuite", async () => {
  const { email } = await register();
  await smtp.wait(email, /Confirmă/);
  db("UPDATE utilizatori SET creat = ? WHERE email = ?", [now() - 8 * DAY, email]);
  const v = await account();
  db("UPDATE sesiuni SET expira = ? WHERE utilizator = ?", [now() - 1, v.id]);
  assert.equal((await v.cont("stare")).data.autentificat, false, "sesiune expirată");
  rmSync(join(site, "api/data/intretinere.json"), { force: true });
  const visit = await visitor(base).fetch("api/vizita.php?pagina=acasa", { method: "POST" });
  assert.deepEqual(visit.data, { numarat: true });
  for (let i = 0; i < 60 && db("SELECT id FROM utilizatori WHERE email = ?", [email]).length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(db("SELECT id FROM utilizatori WHERE email = ?", [email]), [], "contul neconfirmat de 8 zile");
  assert.deepEqual(db("SELECT * FROM sesiuni WHERE utilizator = ?", [v.id]), []);
  if (process.env.TEST_DB_DSN) return;
  const copy = () => readdirSync(join(site, "api/data/copii")).find((f) => /^conturi-\d{4}-\d\d-\d\d\.sqlite$/.test(f));
  for (let i = 0; i < 60 && !(existsSync(join(site, "api/data/copii")) && copy()); i++) await new Promise((r) => setTimeout(r, 50));
  const file = join(site, "api/data/copii", copy());
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(site, "api/data/conturi.sqlite")).mode & 0o777, 0o600);
  assert.ok(Number(execFileSync("php", ["-r", "echo (new PDO('sqlite:' . $argv[1]))->query('SELECT COUNT(*) FROM utilizatori')->fetchColumn();", "--", file])) > 0);
});

test("serverul fără o extensie sau cu baza căzută: mesaj clar, nicio cheie, partea gratuită merge", async () => {
  const v = await subscriber();
  writeSecrets(site, { ...secrets, DB_DSN: "mysql:host=127.0.0.1;port=1;dbname=x", DB_USER: "utilizator-secret", DB_PASSWORD: "parola-secreta" });
  try {
    const res = await v.cont("stare");
    assert.deepEqual([res.status, res.data.eroare], [503, "indisponibil"]);
    assert.ok(!/secret|mysql|\.php/.test(res.text));
    assert.equal((await v.fetch(LOCKED_STORY)).status, 503, "cu sesiune: „mai încearcă”, nu „cumpără”");
    assert.equal((await visitor(base).fetch(LOCKED_STORY)).status, 402, "fără sesiune nu se deschide nici baza");
    assert.equal((await v.fetch(FREE_STORY)).status, 200);
    const boss = await admin();
    assert.match((await boss.fetch("api/admin.php")).data.conturi.problema, /nu răspunde/);
  } finally { writeSecrets(site, secrets); }
  assert.equal((await v.cont("stare")).data.acces, "tot");
});

test("cheie de test pe site-ul pornit: abonarea refuză, panoul spune de ce", async () => {
  const v = await account();
  writeSecrets(site, { ...secrets, STRIPE_SECRET_KEY: "sk_test_fals" });
  try {
    assert.deepEqual([(await v.plan("porneste")).status, (await v.plan("porneste")).data.eroare], [503, "stripe-nepregatit"]);
    const boss = await admin();
    assert.match((await boss.fetch("api/admin.php")).data.conturi.stripe.problema, /de test/);
    assert.equal((await boss.admin("stripe-pregateste")).status, 409);
  } finally { writeSecrets(site, secrets); }
});

test("la sfârșit: nicio eroare PHP neașteptată și nicio adresă, parolă sau cheie în lista de erori", () => {
  const file = join(site, "api/data/erori.json");
  const text = existsSync(file) ? readFileSync(file, "utf-8") : "{}";
  assert.ok(!/@exemplu\.ro|sk_live|whsec_|parola-secreta|trei cuvinte/.test(text), text);
  const messages = Object.values(JSON.parse(text).grupuri || {}).map((e) => e.mesaj);
  assert.ok(messages.length > 0, "cele provocate dinadins (Stripe oprit, mailul refuzat, baza căzută) trebuie să se vadă în panou");
  assert.deepEqual(messages.filter((m) => !/^(Stripe|Mail|Baza|Conturi)|^PDOException 2002$/i.test(m)), []);
});
