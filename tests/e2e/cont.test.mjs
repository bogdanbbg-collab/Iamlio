// Conturile și abonamentul pe PHP adevărat, cu Stripe și mailul imitate (conturi-fals.mjs): de la înregistrare până la expirare,
// plus încercările de a trece pe lângă reguli. Pe SQLite; cu TEST_DB_DSN (și TEST_DB_USER, TEST_DB_PASSWORD) pe MySQL/MariaDB.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont.test.mjs
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ADMIN, ROOT, VERSION, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, runPhp, safeOf, sql, startPhp, visitor, writeSecrets } from "./conturi-fals.mjs";
import { RESERVE } from "./panou-fals.mjs";

const PASSWORD = "trei cuvinte la rand";
const LOCKED_STORY = "stories/lio-si-omul-de-zapada/story.json";
const FREE_STORY = "stories/lio-si-steluta-cazatoare/story.json";
const LESSONS = "assets/lectii/romana-3-4.json";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const db = (text, values) => sql(site, text, values);

let site, base, php, stripe, smtp, secrets, port;
let count = 0, count_ids = 0;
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
  IDS = JSON.parse(readFileSync(join(site, "api/data/abonament.json"), "utf-8")).iduri;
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

beforeEach(async () => { // toate testele vin de la aceeași adresă
  const left = 3600 - (Date.now() / 1000) % 3600; // limitele se numără pe ore fixe: un test nu începe chiar înainte de schimbarea orei
  if (left < 15) await new Promise((r) => setTimeout(r, left * 1000 + 50));
  db("DELETE FROM limite");
  wakeStripe();
});

// ---------- ajutoare ----------

// După o cădere, site-ul nu mai întreabă Stripe câteva secunde; testele nu așteaptă.
const wakeStripe = () => { stripe.down = false; stripe.before = null; stripe.delay = 0; rmSync(join(site, "api/data/stripe-pauza.txt"), { force: true }); };
const until = async (check, message) => {
  for (let i = 0; i < 80; i++) { if (await check()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail(message);
};
const codeFor = async (to, subject, except = []) => {
  await until(() => smtp.mails.some((m) => m.to === to && subject.test(m.subject) && !except.includes(m.code)), `niciun mail „${subject}”`);
  return smtp.mails.findLast((m) => m.to === to && subject.test(m.subject) && !except.includes(m.code)).code;
};
const login = async (email, parola = PASSWORD) => {
  const v = visitor(base);
  const res = await v.cont("intrare", { email, parola });
  return Object.assign(v, { email, res });
};

async function admin() {
  const v = visitor(base);
  const res = await v.admin("intrare", { parola: ADMIN });
  assert.equal(res.status, 200, res.text);
  return v;
}

async function register(email = newEmail(), more = {}) {
  const v = visitor(base);
  const res = await v.cont("inregistrare", { email, termeni: true, ...more });
  assert.equal(res.status, 200, res.text);
  return { v, email, res };
}

async function account(address) {
  const { v, email } = await register(address);
  const mail = await smtp.wait(email, /Confirmă/);
  const res = await v.cont("confirmare", { cod: mail.code, parola: PASSWORD });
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
  assert.equal((await v.cont("intrare", { email, parola: PASSWORD })).data.eroare, "intrare-gresita", "nu are încă nicio parolă");
  const mail = await smtp.wait(email, /Confirmă/);
  assert.match(mail.text, new RegExp(`${base}/cont/#confirmare=`), "codul stă după #, iar adresa e a site-ului");
  assert.match(mail.head, /^From: Lio <contact@iamlio\.ro>/m);
  const confirmed = await v.cont("confirmare", { cod: mail.code, parola: PASSWORD });
  assert.equal(confirmed.data.stare.acces, "gratuit");
  await smtp.wait(email, /Bine ai venit/);
  v.id = db("SELECT id FROM utilizatori WHERE email = ?", [email])[0].id;
  assert.deepEqual(await plan(v), { stare: "fara", pana_la: null, se_reinnoieste: false, proba_disponibila: true, facturi: false, platit: false, retragere_pana: null, acces: "gratuit" });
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
  const started2 = await smtp.wait(email, /Au început cele 7 zile gratuite/);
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

test("două plăți în aceeași clipă: a doua pagină nu se mai deschide, iar „Anulează” și ștergerea le opresc pe toate", async () => {
  const v = await account();
  await v.plan("porneste");
  // plătește în prima filă exact când a doua o închide
  stripe.before = (method, path) => { if (/expire$/.test(path) && session(v).status === "open") stripe.complete(session(v)).livemode = true; };
  const second = await v.plan("porneste");
  assert.deepEqual([second.status, second.data.eroare], [409, "ai-deja"]);
  assert.equal(Object.values(stripe.sessions).filter((x) => x.client_reference_id === v.id).length, 1);
  wakeStripe();
  // două, din orice motiv
  const twin = async (x) => {
    const s = Object.values(stripe.subscriptions).filter((y) => y.customer === session(x).customer);
    const copy = structuredClone(s[0]);
    copy.id += "b";
    stripe.subscriptions[copy.id] = copy;
    return [s[0], copy];
  };
  let both = await twin(v);
  assert.equal((await v.plan("anuleaza")).status, 200);
  assert.deepEqual(both.map((x) => x.cancel_at_period_end), [true, true]);
  assert.equal((await v.plan("reia")).status, 200);
  assert.equal(both.filter((x) => !x.cancel_at_period_end).length, 1, "se reia unul singur");
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.deepEqual(both.map((x) => x.status), ["canceled", "canceled"]);

  const w = await subscriber();
  both = await twin(w);
  stripe.renew(both[0]);
  stripe.renew(both[1]);
  const done = await w.plan("retragere", { nume: "X", email: w.email, confirmare: true });
  assert.equal(done.data.oprit, true, done.text);
  assert.deepEqual(both.map((x) => x.status), ["canceled", "canceled"]);
  const refunds = stripe.refunds.length;
  assert.equal((await (await admin()).admin("retragere-returneaza", { id: done.data.numar })).status, 200);
  assert.equal(stripe.refunds.length - refunds, 2);
});

test("o pagină de plată care nu se poate închide oprește deschiderea alteia", async () => {
  const v = await account();
  await v.plan("porneste");
  stripe.before = (method, path) => { if (/expire$/.test(path)) stripe.down = true; };
  assert.equal((await v.plan("porneste")).status, 503);
  assert.equal(Object.values(stripe.sessions).filter((x) => x.client_reference_id === v.id).length, 1);
});

test("fără webhook pregătit nu se pornește nicio plată; una începută și uitată o găsește întreținerea", async () => {
  const v = await account();
  const [saved] = db("SELECT valoare FROM setari WHERE cheie = 'stripe_webhook_1'");
  db("DELETE FROM setari WHERE cheie = 'stripe_webhook_1'");
  const calls = stripe.requests.length;
  try { assert.deepEqual([(await v.plan("porneste")).data.eroare, stripe.requests.length], ["stripe-nepregatit", calls]); }
  finally { db("INSERT INTO setari (cheie, valoare) VALUES ('stripe_webhook_1', ?)", [saved.valoare]); }
  await v.plan("porneste");
  stripe.complete(session(v)).livemode = true; // webhook-ul nu vine, iar omul nu se mai întoarce pe site
  db("UPDATE utilizatori SET stripe_citit = 0 WHERE id = ?", [v.id]);
  await runPhp(site, "verifica_abonamentele();");
  assert.equal(db("SELECT stare FROM abonamente WHERE utilizator = ?", [v.id])[0]?.stare, "trialing");
});

test("Stripe lent: o singură cerere îl așteaptă, restul site-ului răspunde, apoi nimeni nu-l mai întreabă o vreme", async () => {
  const v = await account();
  await v.plan("porneste");
  db("UPDATE utilizatori SET stripe_citit = 0 WHERE id = ?", [v.id]);
  stripe.delay = 9000;
  const calls = stripe.requests.length;
  const start = performance.now();
  const many = await Promise.all(Array.from({ length: 12 }, () => v.cont("stare").then((r) => [r.status, performance.now() - start])));
  assert.ok(many.every(([status]) => status === 200));
  assert.equal(stripe.requests.length - calls, 1, "din 12 cereri, una singură întreabă, fără repetare");
  assert.ok(Math.max(...many.map((x) => x[1])) < 6500, JSON.stringify(many));
  db("UPDATE utilizatori SET stripe_citit = 0 WHERE id = ?", [v.id]);
  const again = performance.now();
  await v.cont("stare");
  assert.equal((await v.plan("porneste")).status, 503);
  assert.ok(performance.now() - again < 1000, "în pauză");
  assert.equal(stripe.requests.length - calls, 1);
});

test("proba a doua oară, după ștergerea contului: nu, nici cu altă scriere a adresei", async () => {
  const start = async (address) => {
    const v = await account(address);
    await v.plan("porneste");
    return Object.assign(v, { trial: session(v).form.subscription_data.trial_period_days });
  };
  const known = db("SELECT amprenta FROM probe_folosite").map((m) => m.amprenta); // rândul nou, nu „ultimul”: două pot avea aceeași secundă
  const v = await start("un.parinte+iamlio@gmail.com");
  assert.equal(v.trial, "7");
  stripe.complete(session(v)).livemode = true;
  await send("checkout.session.completed", session(v));
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  const added = db("SELECT * FROM probe_folosite").filter((m) => !known.includes(m.amprenta));
  assert.equal(added.length, 1);
  const [mark] = added;
  assert.match(mark.amprenta, /^[a-f0-9]{64}$/);
  const again = await start("unparinte@googlemail.com");
  assert.equal(again.trial, undefined);
  assert.equal((await again.cont("stare")).data.abonament.proba_disponibila, false);
  assert.equal((await start("alt.parinte@gmail.com")).trial, "7");
  db("UPDATE probe_folosite SET timp = ? WHERE amprenta = ?", [now() - 731 * DAY, mark.amprenta]);
  await runPhp(site, "curata_baza();");
  assert.deepEqual(db("SELECT * FROM probe_folosite WHERE amprenta = ?", [mark.amprenta]), [], "după 24 de luni se șterge");
  assert.equal((await again.cont("stare")).data.abonament.proba_disponibila, true);
});

test("„porneste” în timpul ștergerii contului: 401 și nicio plată; fără client nu se întreabă nimic la Stripe", async () => {
  const v = await subscriber();
  const twin = visitor(base);
  Object.assign(twin.jar, v.jar);
  let racing;
  stripe.before = async (method, path) => {
    if (method === "DELETE" && !racing) { racing = twin.plan("porneste"); await new Promise((r) => setTimeout(r, 400)); }
  };
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.equal((await racing).status, 401);
  const calls = stripe.requests.length;
  const out = await runPhp(site, `foreach (['', null] as $c) { foreach ([function () use ($c) { sincronizeaza(['id' => 'x', 'stripe_client' => $c]); },
    function () use ($c) { stripe('GET', 'subscriptions', ['customer' => $c, 'status' => 'all']); }, function () use ($c) { inchide_platile(['stripe_client' => $c]); }] as $pas) {
    try { $pas(); echo 'PERICOL'; } catch (EroareStripe $e) { echo $e->cod, ';'; } } }`);
  assert.equal(out, "client lipsa;".repeat(6));
  assert.equal(stripe.requests.length, calls);
});

test("o plată contestată la bancă: abonamentul nu se mai reînnoiește, accesul plătit rămâne, panoul o arată", async () => {
  const v = await subscriber();
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_d", customer: v.sub.customer });
  stripe.charges.ch_contestat = { id: "ch_contestat", object: "charge", customer: v.sub.customer };
  const dispute = { id: "dp_1", object: "dispute", charge: "ch_contestat", payment_intent: "pi_x", status: "needs_response" };
  assert.equal((await send("charge.dispute.created", dispute)).data.folosit, true);
  assert.equal(v.sub.cancel_at_period_end, true);
  const state = await plan(v);
  assert.deepEqual([state.stare, state.acces], ["anulat", "tot"]);
  const { dispute: shown } = (await (await admin()).fetch("api/admin.php")).data.conturi.stripe;
  assert.deepEqual(shown.map((d) => d.client), [v.sub.customer]);
  const row = () => db("SELECT * FROM contestatii WHERE id = 'dp_1'")[0];
  assert.equal((await v.cont("date")).data.contestatii.length, 1);
  await v.cont("sterge", { parola: PASSWORD });
  assert.equal(row().client, v.sub.customer, "cât e deschisă, clientul mai trebuie");
  await send("charge.dispute.closed", { ...dispute, status: "lost" });
  assert.equal(row().client, null, "încheiată și fără cont: clientul se uită");
  assert.ok(row().rezolvat);
  db("UPDATE contestatii SET rezolvat = ? WHERE id = 'dp_1'", [now() - 390 * DAY]);
  await runPhp(site, "curata_baza();");
  assert.ok(row());
  db("UPDATE contestatii SET rezolvat = ? WHERE id = 'dp_1'", [now() - 397 * DAY]);
  await runPhp(site, "curata_baza();");
  assert.equal(row(), undefined, "după 13 luni de la rezolvare se șterge");
  // vestea încheierii s-a pierdut: întreținerea întreabă
  stripe.disputes.dp_2 = { id: "dp_2", object: "dispute", status: "won" };
  db("INSERT INTO contestatii (id, live, client, creat, verificat) VALUES ('dp_2', 1, 'cus_sters', 5, 5)");
  await runPhp(site, "verifica_contestatiile(); curata_baza();");
  const [second] = db("SELECT * FROM contestatii WHERE id = 'dp_2'");
  assert.ok(second.rezolvat && second.client === null);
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
  try { assert.equal((await send("checkout.session.completed", session(v), event)).status, 503); } finally { wakeStripe(); }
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
  await v.cont("inregistrare", { email: "maria.pop@exemplu.ro", termeni: true });
  const { code } = await smtp.wait("maria.pop@exemplu.ro", /Confirmă/);
  for (const parola of ["","1234567890", "parola1234", "Password123!", "aaaaaaaaaaaa", "qwertyuiop", "maria.pop2024", "scurta"]) {
    const res = await v.cont("confirmare", { cod: code, parola });
    assert.deepEqual([res.status, res.data.camp], [400, "parola"], parola);
  }
  assert.equal((await v.cont("inregistrare", { email: "nu e email", termeni: true })).data.camp, "email");
  assert.equal((await v.cont("inregistrare", { email: "x@exemplu.ro\r\nBcc: y@exemplu.ro", termeni: true })).data.camp, "email");
  assert.equal((await v.cont("inregistrare", { email: newEmail() })).data.camp, "termeni");
  assert.equal((await v.cont("confirmare", { cod: code, parola: PASSWORD })).status, 200, "o parolă respinsă nu consumă codul");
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
  for (const [action, body] of [["inregistrare", { termeni: true }], ["parola-uitata", {}], ["retrimite", {}], ["intrare", { parola: "alta parola gresita" }]]) {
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

test("cine înregistrează adresa altcuiva nu rămâne cu nimic: parola o alege cine deschide mailul", async () => {
  for (const victimFirst of [false, true]) {
    const email = newEmail();
    const thief = () => visitor(base).cont("inregistrare", { email, parola: "parola hotului rau", termeni: true, progres: { v: 1, progres: { v: 1, a: { bate: { s: 3 } } } } });
    if (victimFirst) await register(email);
    for (const r of await Promise.all([1, 2, 3, 4, 5].map(thief))) assert.equal(r.status, 200); // consumă și limita de mailuri
    if (!victimFirst) await register(email);
    const first = await codeFor(email, /Confirmă/);
    assert.equal(db("SELECT parola FROM utilizatori WHERE email = ?", [email])[0].parola, "");
    const v = visitor(base);
    assert.deepEqual([(await v.cont("confirmare", { cod: first })).data.camp, (await v.cont("stare")).data.autentificat], ["parola", false]);
    assert.equal((await v.cont("confirmare", { cod: first, parola: PASSWORD })).data.stare.autentificat, true);
    assert.equal((await login(email, "parola hotului rau")).res.status, 401);
    assert.equal((await login(email, "")).res.status, 401);
    assert.equal((await login(email)).res.status, 200);
    assert.deepEqual((await v.cont("progres")).data.date?.progres?.a ?? {}, {}, "nici progresul nu e al altcuiva");
    for (const m of smtp.mails.filter((x) => x.to === email && x.code)) assert.equal((await visitor(base).cont("confirmare", { cod: m.code, parola: "parola hotului rau" })).status, 400);
  }
});

test("parola schimbată, resetată sau „ieși de peste tot” anulează toate codurile, și pe cele din mailurile neplecate", async () => {
  const change = {
    "schimba-parola": async (v) => (await v.cont("schimba-parola", { veche: PASSWORD, noua: "o parola noua noua" })).status,
    "iesire-peste-tot": async (v) => (await v.cont("iesire-peste-tot", {})).status,
    "parola-noua": async (v) => {
      await v.cont("parola-uitata", { email: v.email });
      return (await visitor(base).cont("parola-noua", { cod: await codeFor(v.email, /Parolă nouă/), parola: "o parola noua noua" })).status;
    },
  };
  for (const [name, run] of Object.entries(change)) {
    const v = await account();
    const thief = await login(v.email);
    const target = newEmail();
    assert.equal((await thief.cont("schimba-email", { parola: PASSWORD, email: target })).status, 200);
    const code = await codeFor(target, /noua adresă/);
    // și unul care încă așteaptă la poștă
    const late = newEmail();
    db("INSERT INTO mailuri (id, catre, sablon, date, utilizator, incercari, urmatoarea, stare, creat) VALUES (?, ?, 'email-nou', ?, ?, 0, ?, 'asteapta', ?)",
      [`${count}`.padStart(32, "0"), late, JSON.stringify({ email: late }), v.id, now() + 9999, now()]);
    assert.equal(await run(v), 200, name);
    assert.equal((await thief.cont("confirmare", { cod: code })).data.eroare, "cod-gresit", name);
    assert.deepEqual(db("SELECT id FROM mailuri WHERE catre = ?", [late]), [], name);
    assert.equal(db("SELECT email FROM utilizatori WHERE id = ?", [v.id])[0].email, v.email);
  }
});

test("schimbarea adresei: cea veche află imediat și poate opri, și înainte, și după confirmare", async () => {
  for (const confirmedFirst of [false, true]) {
    const v = await account();
    const thief = await login(v.email);
    const target = newEmail();
    await thief.cont("schimba-email", { parola: PASSWORD, email: target });
    const stop = await codeFor(v.email, /vrea să schimbe adresa/);
    const code = await codeFor(target, /noua adresă/);
    if (confirmedFirst) {
      assert.equal((await thief.cont("confirmare", { cod: code })).status, 200);
      assert.equal((await thief.cont("stare")).data.email, target);
      assert.equal((await v.cont("stare")).data.autentificat, false, "celelalte sesiuni se închid");
      await thief.cont("schimba-parola", { veche: PASSWORD, noua: "parola hotului rau" }); // nu poate șterge oprirea
    }
    assert.equal((await visitor(base).cont("confirmare", { cod: stop })).status, 400, "codul de oprire nu confirmă nimic");
    assert.equal((await visitor(base).cont("opreste-email", { cod: code })).status, 400);
    const stopped = await visitor(base).cont("opreste-email", { cod: stop });
    assert.deepEqual([stopped.status, stopped.data], [200, { ok: true }]);
    assert.equal((await visitor(base).cont("opreste-email", { cod: stop })).status, 400, "o singură dată");
    assert.equal(db("SELECT email FROM utilizatori WHERE id = ?", [v.id])[0].email, v.email);
    assert.equal((await thief.cont("stare")).data.autentificat, false);
    assert.equal((await thief.cont("confirmare", { cod: code })).status, 400);
    for (const p of [PASSWORD, "parola hotului rau", ""]) assert.equal((await login(v.email, p)).res.status, 401, "nici parola știută de hoț");
    const fresh = await codeFor(v.email, /Parolă nouă/);
    assert.equal((await v.cont("parola-noua", { cod: fresh, parola: "alta parola a mea" })).status, 200);
    assert.equal((await login(v.email, "alta parola a mea")).res.status, 200);
  }
});

test("limitele de mailuri: pe fel și numai când pleacă unul; nimeni nu blochează resetarea altcuiva", async () => {
  const v = await account();
  await Promise.all(Array.from({ length: 6 }, (_, i) => visitor(base).cont(i % 2 ? "inregistrare" : "retrimite", { email: v.email, termeni: true })));
  await v.cont("parola-uitata", { email: v.email });
  assert.ok(await codeFor(v.email, /Parolă nouă/));
  // de pe altă rețea merge și după ce una și-a consumat încercările; o adresă fără cont nu consumă nimic
  const limits = `require_once $argv[1] . '/api/mailuri.php'; $go = function ($net, $n) { $_SERVER['REMOTE_ADDR'] = $net; $ok = 0;
    for ($i = 0; $i < $n; $i++) { $ok += voie_mail('resetare', 'cineva@exemplu.ro') ? 1 : 0; } return $ok; };
    echo json_encode([$go('203.0.113.5', 50), $go('198.51.100.7', 2)]);`;
  assert.deepEqual(JSON.parse(await runPhp(site, limits)), [3, 2]);
  const nobody = newEmail();
  const before = db("SELECT COUNT(*) AS n FROM limite")[0].n;
  await visitor(base).cont("parola-uitata", { email: nobody });
  assert.equal(db("SELECT COUNT(*) AS n FROM limite")[0].n - before, 1, "numai „prima cerere de azi”, ținută minte pentru orice adresă");
});

test("limita de mailuri pe zi: înregistrarea spune același lucru oricui, restul merge, iar panoul o arată", async () => {
  const known = await account();
  const [sent] = JSON.parse(await runPhp(site, `$ok = 0; for ($i = 0; $i < 605; $i++) { $_SERVER['REMOTE_ADDR'] = '203.0.113.' . ($i % 200);
    $ok += voie_mail($i % 2 ? 'ai-deja-cont' : 'confirmare', "om$i@exemplu.ro") ? 1 : 0; } echo json_encode([$ok]);`));
  assert.equal(sent, 599, "„confirmă” și „ai deja cont” au aceeași limită (una a luat-o contul de mai sus)");
  for (const email of [known.email, newEmail()]) {
    const res = await visitor(base).cont("inregistrare", { email, termeni: true });
    assert.deepEqual([res.status, res.data.eroare], [503, "indisponibil"], email);
  }
  assert.deepEqual((await (await admin()).fetch("api/admin.php")).data.conturi.mailuri.limita, ["inregistrare"]);
  for (const email of [known.email, newEmail()]) {
    const res = await visitor(base).cont("retrimite", { email });
    assert.deepEqual([res.status, res.data.eroare], [503, "indisponibil"], `retrimite ${email}`);
    assert.match(res.data.mesaj, /nu pot trimite mailul/);
  }
  await known.cont("parola-uitata", { email: known.email });
  assert.ok(await codeFor(known.email, /Parolă nouă/), "celelalte feluri merg");
  // cererea din cont nu depinde de ce fac alții
  await runPhp(site, `foreach (array_keys(MAILURI_LIMITE) as $fel) { for ($i = 0; $i < 700; $i++) { sub_limita('mail-zi', $fel, 1, 86400); } }`);
  const target = newEmail();
  assert.equal((await known.cont("schimba-email", { parola: PASSWORD, email: target })).status, 200);
  assert.ok(await codeFor(target, /noua adresă/));
  db("DELETE FROM setari WHERE cheie LIKE 'mail_limita_%'");
});

test("resetările pe zi: după limită, o rezervă pentru prima cerere a unei adrese, apoi 503 la fel pentru oricine", async () => {
  const [used, fresh, late] = [await account(), await account(), await account()];
  const forgot = async (email) => { const r = await visitor(base).cont("parola-uitata", { email }); return [r.status, r.data.eroare]; };
  const fill = (n) => runPhp(site, `for ($i = 0; $i < ${n}; $i++) { sub_limita('mail-zi', 'resetare', 1, 86400); }`);
  const [neverA, neverB] = [newEmail(), newEmail()];
  db("DELETE FROM limite");
  for (const email of [used.email, neverA]) assert.deepEqual(await forgot(email), [200, undefined]);
  await fill(400);
  for (const email of [used.email, neverA]) assert.deepEqual(await forgot(email), [503, "indisponibil"], "a mai cerut azi");
  const count = smtp.mails.length;
  for (const email of [fresh.email, neverB]) assert.deepEqual(await forgot(email), [200, undefined], "prima cerere");
  await until(() => smtp.mails.slice(count).some((m) => m.to === fresh.email && /Parolă nouă/.test(m.subject)), "rezerva chiar trimite");
  for (const email of [fresh.email, neverB]) assert.deepEqual(await forgot(email), [503, "indisponibil"], "a doua");
  await fill(100);
  for (const email of [late.email, newEmail()]) assert.deepEqual(await forgot(email), [503, "indisponibil"], "s-a terminat și rezerva");
  db("DELETE FROM limite");
  db("DELETE FROM setari WHERE cheie LIKE 'mail_limita_%'");
});

test("„am uitat parola” la o înregistrare neterminată nu consumă resetările pe zi ale celorlalți", async () => {
  const [email, real] = [newEmail(), await account()];
  await visitor(base).cont("inregistrare", { email, termeni: true });
  const left = async () => JSON.parse(await runPhp(site, `$n = 0; while (sub_limita('mail-zi', 'resetare', 500, 86400)) { $n++; } echo json_encode($n);`));
  db("DELETE FROM limite");
  const count = smtp.mails.length;
  await visitor(base).cont("parola-uitata", { email });
  await until(() => smtp.mails.slice(count).some((m) => m.to === email), "linkul de confirmare vine din nou");
  assert.equal(await left(), 500);
  db("DELETE FROM limite");
  await visitor(base).cont("parola-uitata", { email: real.email });
  assert.equal(await left(), 499, "o resetare adevărată se numără");
  db("DELETE FROM limite");
});

test("o rețea nu poate consuma limita tuturor, nici cu un /48 întreg de IPv6; cererile din cont au limita contului", async () => {
  const v = await account();
  const [v4, v6, mapped] = JSON.parse(await runPhp(site, `$count = function ($address, $n) { $ok = 0; for ($i = 0; $i < $n; $i++) {
      $_SERVER['REMOTE_ADDR'] = $address($i); $ok += retea_sub_limita('proba-retea', 5, 86400) ? 1 : 0; } return $ok; };
    echo json_encode([$count(function () { return '203.0.113.5'; }, 8), $count(function ($i) { return '2001:db8:1:' . dechex($i + 1) . '::1'; }, 18),
      network_of('::ffff:192.0.2.7')]);`));
  assert.deepEqual([v4, v6, mapped], [5, 15, "192.0.2.7"]);
  // 100 de cereri pe zi de pe o rețea, cu sau fără cont la adresa scrisă
  await runPhp(site, `$_SERVER['REMOTE_ADDR'] = '127.0.0.1'; for ($i = 0; $i < 100; $i++) { limita_retelei('mail-cereri', 1000, 86400); }`);
  const all = async (functions, status) => {
    for (const f of functions) for (const email of [v.email, newEmail()]) assert.equal((await visitor(base).cont(f, { email, termeni: true })).status, status, f);
  };
  await all(["inregistrare", "retrimite"], 429);
  await all(["parola-uitata"], 200); // resetarea are contorul ei, mai larg la IPv4: școli, operatori mobili
  const resets = (address) => `$_SERVER['REMOTE_ADDR'] = '${address}'; $ok = 0; for ($i = 0; $i < 400; $i++) {
    if ($i % 50 === 0) { interogare('DELETE FROM limite WHERE cheie = ?', [cheie_limita('parola-uitata', retea_curenta(), 3600)]); }
    ob_start(); $ok++; limita_resetarilor(); }`;
  const room = async (address) => Number(/OK(\d+)/.exec(await runPhp(site, `register_shutdown_function(function () { global $ok; while (ob_get_level()) { ob_end_clean(); } echo 'OK' . ($ok - 1); }); ${resets(address)}`))[1]);
  assert.deepEqual([await room("203.0.113.77"), await room("2001:db8:77:1::1")], [300, 100]);
  await runPhp(site, `$_SERVER['REMOTE_ADDR'] = '127.0.0.1'; for ($i = 0; $i < 300; $i++) { limita_retelei('mail-cereri-resetare', 1000, 86400); }`);
  await all(["parola-uitata"], 429);
  assert.equal((await v.cont("schimba-email", { parola: PASSWORD, email: newEmail() })).status, 200, "din cont merge");
  await runPhp(site, `$_SERVER['REMOTE_ADDR'] = '127.0.0.1'; for ($i = 0; $i < 30; $i++) { limita_retelei('retragere', 1000, 3600); }`);
  assert.equal((await visitor(base).plan("retragere", { nume: "X", email: v.email, confirmare: true })).status, 429);
  assert.equal((await v.plan("retragere", { nume: "X", email: v.email, confirmare: true })).data.eroare, "fara-abonament", "din cont nu contează rețeaua");
});

test("confirmarea unei retrageri nu se pierde: peste limită așteaptă la rând", async () => {
  const email = newEmail();
  const ask = async () => (await visitor(base).plan("retragere", { nume: "X", email, confirmare: true })).data.numar;
  const numbers = [];
  const mails = () => smtp.mails.filter((m) => m.to === email);
  const waiting = () => db("SELECT urmatoarea, date FROM mailuri WHERE catre = ? AND stare = 'asteapta' AND incercari = 0", [email]);
  for (let i = 1; i <= 5; i++) {
    numbers.push(await ask());
    await runPhp(site, "fclose(lock_resource('mailuri')); trimite_mailurile();"); // și dacă cererea a găsit coada ocupată
    if (i <= 3) await until(() => mails().length === i, "primele trei");
    else await until(() => waiting().length === 1 && waiting()[0].urmatoarea > now() + 1000, "una singură așteaptă");
  }
  assert.equal(JSON.parse(waiting()[0].date).cereri.length, 2, "cu ambele numere");
  db("DELETE FROM limite"); // a trecut ora
  db("UPDATE mailuri SET urmatoarea = 0 WHERE catre = ? AND stare = 'asteapta'", [email]);
  await runPhp(site, "trimite_mailurile();");
  await until(() => mails().length === 4, "a plecat și ultima");
  assert.ok(numbers.every((n) => mails().some((m) => m.text.includes(n))), "toate numerele");
  assert.ok(numbers.slice(3).every((n) => mails()[3].text.includes(n)));
});

test("un mail pus chiar cât altă cerere trimite pleacă îndată, nu la următoarea vizită", async () => {
  const [first, second] = [newEmail(), newEmail()];
  db("DELETE FROM mailuri");
  smtp.onMail = (m) => {
    if (m.to === first) db("INSERT INTO mailuri (id, catre, sablon, date, stare, urmatoarea, creat) VALUES (?, ?, 'proba-se-termina', '{}', 'asteapta', ?, ?)", [`t${++count_ids}`, second, now(), now()]);
  };
  try { await runPhp(site, `pune_mail('${first}', 'proba-se-termina', []); trimite_mailurile();`); } finally { smtp.onMail = null; }
  assert.ok(smtp.mails.some((m) => m.to === second));
});

test("coada de mailuri: retragerile cerute în serie nu țin pe loc o resetare", async () => {
  const v = await account();
  db("DELETE FROM limite");
  db("DELETE FROM mailuri");
  // sute de adrese, plus una care și-a atins limita, toate mai vechi în coadă decât resetarea
  await runPhp(site, `for ($i = 0; $i < 60; $i++) { pune_confirmarea_retragerii($i < 40 ? "fals$i@exemplu.ro" : 'plin@exemplu.ro', ['creat' => time(), 'id' => "FALS$i"]); }
    for ($i = 0; $i < 3; $i++) { voie_mail('retragere-publica', 'plin@exemplu.ro'); }
    for ($i = 0; $i < 12; $i++) { pune_mail("alt$i@exemplu.ro", 'proba-se-termina', []); }
    interogare("UPDATE mailuri SET urmatoarea = CASE WHEN catre = 'plin@exemplu.ro' THEN 1 WHEN sablon = 'retragere-publica' THEN 2 ELSE 3 END");
    pune_mail('${v.email}', 'resetare', [], '${v.id}');`);
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE catre = 'plin@exemplu.ro'")[0].n, 1, "o singură confirmare în așteptare pe adresă");
  const start = smtp.mails.length;
  await runPhp(site, "trimite_mailurile();");
  await until(() => smtp.mails.length - start === 13, "o rundă");
  const sent = smtp.mails.slice(start).map((m) => m.to);
  assert.equal(sent[0], v.email, "resetarea pleacă prima");
  assert.equal(sent.filter((to) => to.startsWith("alt")).length, 9);
  assert.equal(sent.filter((to) => to.startsWith("fals")).length, 3, "cea amânată nu ocupă un loc");
  // la limita pe zi, retragerile noi rămân la rând, neatinse
  await runPhp(site, "for ($i = 0; $i < 300; $i++) { sub_limita('mail-zi', 'retragere-publica', 1, 86400); } trimite_mailurile();");
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE sablon = 'retragere-publica' AND stare = 'asteapta' AND incercari = 0")[0].n, 38);
  assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE sablon = 'retragere-publica' AND urmatoarea = 2")[0].n, 37, "își păstrează rândul");
  db("DELETE FROM mailuri");
  db("DELETE FROM limite");
  db("DELETE FROM setari WHERE cheie LIKE 'mail_limita_%'");
});

test("un mail cu cod care a așteptat nu mai dă un cod după oprire, parolă nouă sau altă adresă", async () => {
  const hold = async (run) => { smtp.refuse = true; try { await run(); } finally { smtp.refuse = false; } };
  const release = async () => { db("UPDATE mailuri SET urmatoarea = 0 WHERE stare = 'asteapta'"); await runPhp(site, "trimite_mailurile();"); };
  // drumul găsit la audit: A→H, H→H2 amânat, oprire, parolă nouă, reîncercare
  const v = await account();
  const thief = await login(v.email);
  const [h, h2] = [newEmail(), newEmail()];
  await thief.cont("schimba-email", { parola: PASSWORD, email: h });
  const stop = await codeFor(v.email, /vrea să schimbe adresa/);
  await thief.cont("confirmare", { cod: await codeFor(h, /noua adresă/) });
  await smtp.wait(v.email, /s-a schimbat/);
  await hold(async () => {
    await thief.cont("schimba-email", { parola: PASSWORD, email: h2 });
    await thief.cont("parola-uitata", { email: h });
    await until(() => db("SELECT incercari FROM mailuri WHERE utilizator = ? AND stare = 'asteapta'", [v.id]).every((m) => m.incercari > 0), "încercate");
  });
  assert.equal((await visitor(base).cont("opreste-email", { cod: stop })).status, 200);
  assert.equal((await v.cont("parola-noua", { cod: await codeFor(v.email, /Parolă nouă/), parola: "alta parola a mea" })).status, 200);
  await smtp.wait(h, /a revenit la cea dinainte/);
  const count = smtp.mails.filter((m) => [h, h2].includes(m.to)).length;
  await release();
  const late = smtp.mails.filter((m) => [h, h2].includes(m.to)).slice(count);
  assert.deepEqual(late.filter((m) => m.code), [], "niciun cod pentru intrus");
  assert.deepEqual(db("SELECT fel FROM coduri WHERE utilizator = ? AND folosit IS NULL", [v.id]), []);
  assert.equal(db("SELECT email FROM utilizatori WHERE id = ?", [v.id])[0].email, v.email);

  // un rând pus în coadă de o cerere care a citit contul înainte de schimbare: altă generație sau altă adresă
  for (const [sablon, catre, generatie] of [["resetare", h, "generatie"], ["resetare", v.email, "generatie - 1"], ["email-nou", h2, "generatie - 1"]]) {
    db(`INSERT INTO mailuri (id, utilizator, catre, sablon, date, stare, urmatoarea, creat, generatie) SELECT ?, id, ?, ?, ?, 'asteapta', 0, 0, ${generatie} FROM utilizatori WHERE id = ?`,
      [`t${++count_ids}`, catre, sablon, JSON.stringify({ email: h2 }), v.id]);
  }
  await release();
  assert.deepEqual(db("SELECT fel FROM coduri WHERE utilizator = ? AND folosit IS NULL", [v.id]), []);
});

test("intrusul nu poate opri oprirea: nici schimbând parola cât mailul așteaptă, nici cu un cod de oprire al lui", async () => {
  const v = await account();
  const thief = await login(v.email);
  const [h, h2] = [newEmail(), newEmail()];
  smtp.refuse = true;
  try {
    await thief.cont("schimba-email", { parola: PASSWORD, email: h });
    await thief.cont("schimba-parola", { veche: PASSWORD, noua: "parola hotului rau" });
    await until(() => db("SELECT incercari FROM mailuri WHERE utilizator = ? AND sablon = 'email-cerut'", [v.id])[0].incercari > 0, "încercat");
  } finally { smtp.refuse = false; }
  db("UPDATE mailuri SET urmatoarea = 0 WHERE stare = 'asteapta'");
  await runPhp(site, "trimite_mailurile();");
  const mine = await codeFor(v.email, /vrea să schimbe adresa/);
  await thief.cont("schimba-email", { parola: "parola hotului rau", email: h });
  await thief.cont("confirmare", { cod: await codeFor(h, /noua adresă/) });
  await thief.cont("schimba-email", { parola: "parola hotului rau", email: h2 });
  assert.equal((await thief.cont("opreste-email", { cod: await codeFor(h, /vrea să schimbe adresa/) })).status, 200);
  assert.equal((await visitor(base).cont("opreste-email", { cod: mine })).status, 200, "adresa cea mai veche are ultimul cuvânt");
  assert.equal(db("SELECT email FROM utilizatori WHERE id = ?", [v.id])[0].email, v.email);
});

test("cod-despre: arată mascat al cui cont e, fără să folosească codul", async () => {
  const { email } = await register("ioana.pop@domeniu.exemplu.ro");
  const code = await codeFor(email, /Confirmă/);
  const about = (cod) => visitor(base).cont("cod-despre", { cod });
  for (let i = 0; i < 2; i++) assert.deepEqual((await about(code)).data, { email_mascat: "i•••@d•••.ro", scop: "confirmare" });
  assert.equal((await visitor(base).cont("confirmare", { cod: code, parola: PASSWORD })).status, 200);
  assert.deepEqual([(await about(code)).data.eroare, (await about("a".repeat(64))).data.eroare], ["cod-gresit", "cod-gresit"]);
  const v = await login(email);
  await v.cont("parola-uitata", { email });
  assert.deepEqual((await about(await codeFor(email, /Parolă nouă/))).data, { email_mascat: "i•••@d•••.ro", scop: "parola-noua" });
  await v.cont("schimba-email", { parola: PASSWORD, email: "x@nou.example" });
  assert.deepEqual((await about(await codeFor("x@nou.example", /noua adresă/))).data, { email_mascat: "i•••@d•••.ro", scop: "email-nou", email_nou_mascat: "x•••@n•••.example" });
  assert.deepEqual((await about(await codeFor(email, /vrea să schimbe adresa/))).data, { email_mascat: "i•••@d•••.ro", scop: "opreste-email" });
});

test("progresul cu semnul altui cont: 409 și nimic scris", async () => {
  const [a, b] = [await account(), await account()];
  const sign = (await a.cont("stare")).data.cont;
  const date = progress({ bate: { s: 2 } });
  for (const cont of [sign, "", 5, "x"]) {
    const res = await b.cont("progres", { date, cont });
    assert.deepEqual([res.status, res.data.eroare], [409, "alt-cont"], String(cont));
  }
  const empty = (await b.cont("progres")).data;
  assert.deepEqual([empty.versiune, empty.cont], [0, (await b.cont("stare")).data.cont]);
  assert.equal((await a.cont("progres", { date, cont: sign })).status, 200);
  assert.equal((await b.cont("progres", { date })).status, 200, "semnul e opțional");
});

test("adresa nouă ajunge la Stripe și dacă Stripe nu mergea atunci", async () => {
  const v = await subscriber();
  const target = newEmail();
  await v.cont("schimba-email", { parola: PASSWORD, email: target });
  const code = await codeFor(target, /noua adresă/);
  stripe.down = true;
  assert.equal((await v.cont("confirmare", { cod: code })).status, 200);
  const customer = stripe.customers[v.sub.customer];
  await until(() => existsSync(join(site, "api/data/stripe-pauza.txt")), "încercarea căzută");
  assert.equal(customer.email, v.email);
  wakeStripe();
  await runPhp(site, "trimite_adresele();");
  assert.equal(customer.email, target);
  const calls = stripe.requests.length;
  await runPhp(site, "trimite_adresele();");
  assert.equal(stripe.requests.length, calls, "o singură dată");
});

test("prea multe înregistrări neconfirmate: cele vechi fac loc, altfel se așteaptă; conturile bune nu se ating", async () => {
  const fill = (created) => runPhp(site, `tranzactie(function () { for ($i = 0; $i < 3000; $i++) { adauga('utilizatori', ['id' => id_nou(), 'email' => "gol${created}-$i@exemplu.ro", 'parola' => '',
    'creat' => ${created}, 'acord_versiune' => 'x', 'acord_timp' => 1, 'stare' => 'activ']); } });`);
  const v = await account();
  try {
    await fill(now());
    for (const email of [newEmail(), v.email]) assert.equal((await visitor(base).cont("inregistrare", { email, termeni: true })).status, 503, "la fel cu și fără cont");
    assert.equal((await login(v.email)).res.status, 200);
    db("UPDATE utilizatori SET creat = ? WHERE email LIKE 'gol%'", [now() - 2 * DAY]);
    assert.equal((await visitor(base).cont("inregistrare", { email: newEmail(), termeni: true })).status, 200);
  } finally { db("DELETE FROM utilizatori WHERE email LIKE 'gol%'"); }
});

test("intrarea: greșelile altora nu îl opresc pe cel care a mai intrat de pe acest dispozitiv; reușitele nu se numără", async () => {
  const v = await account();
  await Promise.all(Array.from({ length: 12 }, () => login(v.email, "parola gresita rau")));
  assert.equal((await login(v.email)).res.status, 429, "un dispozitiv nou, de pe aceeași rețea, așteaptă");
  await v.cont("iesire", {});
  assert.equal((await v.cont("intrare", { email: v.email, parola: PASSWORD })).status, 200);
  const other = visitor(base); // semnul altui cont sau unul inventat nu ajută
  Object.assign(other.jar, (await account()).jar);
  assert.equal((await other.cont("intrare", { email: v.email, parola: PASSWORD })).status, 429);
  other.jar.iamlio_stiut = v.jar.iamlio_stiut.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  assert.equal((await other.cont("intrare", { email: v.email, parola: PASSWORD })).status, 429);
  // resetarea parolei deschide dispozitivul nou
  await other.cont("parola-uitata", { email: v.email });
  await other.cont("parola-noua", { cod: await codeFor(v.email, /Parolă nouă/), parola: "alta parola a mea" });
  assert.equal((await other.cont("intrare", { email: v.email, parola: "alta parola a mea" })).status, 200);
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await other.cont("intrare", { email: v.email, parola: "parola gresita rau" })).status);
  assert.equal(codes.at(-1), 429, "și dispozitivul cunoscut are o limită");
  db("DELETE FROM limite");
  for (let i = 0; i < 15; i++) assert.equal((await login(v.email, "alta parola a mea")).res.status, 200);
});

test("corpul cererii: mare → 413 și fără să coste nimic; limita rețelei vine înaintea lui", async () => {
  const big = JSON.stringify({ email: "x".repeat(6000) });
  for (const f of ["inregistrare", "intrare", "parola-uitata", "confirmare", "retrimite"]) assert.equal((await visitor(base).post(`api/cont.php?f=${f}`, big)).status, 413, f);
  assert.equal((await visitor(base).plan("retragere", { nume: "x".repeat(6000) })).status, 413);
  await Promise.all(Array.from({ length: 60 }, () => visitor(base).cont("retrimite", { email: "x" })));
  assert.equal((await visitor(base).post("api/cont.php?f=retrimite", big)).status, 429);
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
  assert.equal((await v.cont("stare")).data.autentificat, false, "confirmată din alt browser: toate celelalte ies din cont");
  assert.equal((await v.cont("intrare", { email: fresh, parola: "o parola noua noua" })).status, 200);
  await smtp.wait(v.email, /Adresa contului tău s-a schimbat/);
  assert.equal((await login(fresh, "o parola noua noua")).res.status, 200);
  const everywhere = visitor(base);
  await everywhere.cont("intrare", { email: fresh, parola: "o parola noua noua" });
  assert.equal((await v.cont("iesire-peste-tot", {})).status, 200);
  assert.equal((await everywhere.cont("stare")).data.autentificat, false);
});

// ---------- progresul ----------

const STORY = "lio-si-steluta-cazatoare";
let IDS;
const progress = (a, more = {}) => ({ v: 1, progres: { v: 1, a }, unitati: [], favorite: {}, pagini: {}, ...more });

test("progresul: se unește fără să piardă o stea, în orice ordine, și de pe două dispozitive deodată", async () => {
  const v = await account();
  await v.cont("progres", { date: progress({ hraneste: { s: 2, p: "2026-10-01", u: "2026-10-02" } }) });
  const first = await v.cont("progres");
  assert.deepEqual(first.data.date.progres.a, { hraneste: { s: 2, p: "2026-10-01", u: "2026-10-02" } });
  const a = progress({ hraneste: { s: 1, n: 3, p: "2026-09-01", u: "2026-09-01" }, piata: { s: 3 } }, { unitati: ["cuvinte-lume", "bat-din-labe"], favorite: { [STORY]: [1, 100] }, pagini: { [STORY]: [4, 50] } });
  const b = progress({ piata: { s: 1 } }, { unitati: ["ascult"], favorite: { [STORY]: [0, 200] }, pagini: { [STORY]: [9, 40] } });
  await Promise.all([v.cont("progres", { date: a }), v.cont("progres", { date: b })]);
  const { data } = await v.cont("progres");
  assert.deepEqual(data.date, { v: 1, progres: { v: 1, a: { hraneste: { s: 2, n: 3, p: "2026-09-01", u: "2026-10-02" }, piata: { s: 3 } } }, unitati: ["ascult", "bat-din-labe", "cuvinte-lume"],
    favorite: { [STORY]: [0, 200] }, pagini: { [STORY]: [4, 50] } });
  assert.equal(data.versiune, 3);
  const again = await v.cont("progres", { date: a });
  assert.equal(again.data.versiune, 3, "nimic nou → aceeași versiune");
  assert.equal((await v.cont("stare")).data.progres_versiune, 3);
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => v.cont("progres", { date: progress({ [IDS.activitati.filter((x) => !/^(hraneste|piata)$/.test(x))[i]]: { s: 1 } }) })));
  assert.ok(many.every((r) => r.status === 200), many.map((r) => r.status).join());
  assert.equal(Object.keys((await v.cont("progres")).data.date.progres.a).length, 14, "douăsprezece deodată: niciuna pierdută");
});

test("progresul: date stricate sau uriașe nu strică nimic", async () => {
  const v = await account();
  await v.cont("progres", { date: progress({ bate: { s: 2 } }) });
  const bad = { v: 99, progres: { v: 9, a: { "../../etc": { s: 3 }, "<img>": { s: 3 }, bate: { s: "x", n: -4, p: "2026-13-45", u: "9999-01-01" }, "bate-1": { s: 1e99, n: 1e99 }, "bate-2": [1], "bate-3": "x" } },
    unitati: [1, null, "bat-din-labe", { a: 1 }, "bat-din-labe"], favorite: { x: "y", z: [1], [STORY]: [7, 1e30] }, pagini: "nimic", altceva: { mare: 1 } };
  const res = await v.cont("progres", { date: bad });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.data.date.progres.a, { bate: { s: 2 }, "bate-1": { s: 3, n: 99 }, "bate-2": { s: 0 } });
  assert.deepEqual([res.data.date.unitati, res.data.date.pagini, Object.keys(res.data.date.favorite)], [["bat-din-labe"], {}, [STORY]]);
  assert.ok(!res.text.includes("altceva"));
  assert.equal((await v.cont("progres", { date: "text" })).status, 400);
  assert.equal((await v.post("api/cont.php?f=progres", "{stricat")).status, 400);
  assert.equal((await v.cont("progres", { date: { x: "y".repeat(400000) } })).status, 413);
  // tot ce se poate termina pe site încape; nume inventate nu se salvează deloc
  const full = { v: 1, progres: { v: 1, a: Object.fromEntries(IDS.activitati.map((x) => [x, { s: 3, n: 12, p: "2026-10-01", u: "2026-12-30" }])) },
    unitati: IDS.unitati, favorite: Object.fromEntries(IDS.povesti.map((x) => [x, [1, 1798600000]])), pagini: Object.fromEntries(IDS.povesti.map((x) => [x, [12, 1798600000]])) };
  const whole = await v.cont("progres", { date: full });
  assert.deepEqual([whole.status, Object.keys(whole.data.date.progres.a).length, Object.keys(whole.data.date.favorite).length], [200, IDS.activitati.length, IDS.povesti.length]);
  assert.ok(JSON.stringify(full).length < 60000, "limita de mărime are loc de creștere");
  const size = () => db("SELECT LENGTH(progres) AS n FROM profiluri WHERE utilizator = ?", [v.id])[0].n;
  const before = size();
  await v.cont("progres", { date: progress(Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`fisier-ascuns-${i}`, { s: 1 }])), { unitati: ["orice"], favorite: { "text-lung": [1, 5] } }) });
  assert.equal(size(), before, "contul nu e un loc de ținut date");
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
    `api/data/continut/${name}/story.json`, `api/data/secrete.php`, `api/data/conturi.sqlite`, "api/data/seif.php", `api/data/${basename(safeOf(site))}/conturi.sqlite`];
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
  try { assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 503); } finally { wakeStripe(); }
  assert.equal((await v.cont("stare")).data.autentificat, true);
  assert.equal(v.sub.status, "trialing");
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.equal(v.sub.status, "canceled");
  for (const table of ["sesiuni", "coduri", "abonamente", "profiluri", "mailuri", "jurnal"]) assert.deepEqual(db(`SELECT * FROM ${table} WHERE utilizator = ?`, [v.id]), [], table);
  assert.deepEqual(db("SELECT id FROM utilizatori WHERE id = ?", [v.id]), []);
  assert.equal((await v.cont("stare")).data.autentificat, false);
  await smtp.wait(v.email, /a fost șters/);
});

test("mail de confirmare cerut din nou: contul gata primește „ai deja cont”, cel neterminat alt link, iar răspunsul e același", async () => {
  const ready = await account();
  const { email } = await register();
  await smtp.wait(email, /Confirmă/);
  const answers = [];
  for (const address of [ready.email, email, newEmail()]) answers.push((await visitor(base).cont("retrimite", { email: address })).text);
  assert.equal(new Set(answers).size, 1, answers.join());
  const mail = await smtp.wait(ready.email, /Ai deja un cont/);
  assert.match(mail.text, /#intrare[\s\S]*/);
  assert.match(mail.text, /Am uitat parola/);
  assert.ok(!/#confirmare=/.test(mail.text));
  await until(() => smtp.mails.filter((m) => m.to === email && /Confirmă/.test(m.subject)).length === 2, "al doilea link de confirmare");
});

test("mailurile de contract: cine oferă accesul, prețul, retragerea și termenii, chiar în mail; la activ și suma luată", async () => {
  const v = await subscriber();
  const begun = await smtp.wait(v.email, /Au început cele 7 zile gratuite/);
  assert.match(begun.text, /Azi nu plătești nimic/);
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_contract", customer: v.sub.customer });
  const active = await smtp.wait(v.email, /Accesul complet e activ/);
  assert.match(active.text, /Prima plată: 9,99 lei, pe \d+ \S+ \d{4}/);
  const operator = JSON.parse(readFileSync(join(site, "api/data/abonament.json"), "utf-8")).operator;
  for (const { text } of [begun, active]) {
    assert.ok(text.includes(operator.identitate) && text.includes(operator.adresa), "cine oferă accesul");
    for (const part of [/9,99 lei pe lună/, /în 14 zile de la prima plată, adică până pe \d+ \S+ \d{4}/, /retragere\.html/, /termeni\.html/, /Anulează accesul complet/]) assert.match(text, part);
  }
});

test("„7 zile gratuite” din mailul de bun venit: numai pentru cine le mai are", async () => {
  const v = await subscriber();
  assert.match((await smtp.wait(v.email, /Bine ai venit/)).text, /7 zile gratuite/);
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  const old = smtp.mails.filter((m) => m.to === v.email).map((m) => m.code);
  const from = smtp.mails.length;
  await register(v.email);
  const cod = await codeFor(v.email, /Confirmă/, old);
  assert.equal((await visitor(base).cont("confirmare", { cod, parola: PASSWORD })).status, 200);
  await until(() => smtp.mails.slice(from).some((m) => /Bine ai venit/.test(m.subject)), "al doilea bun venit");
  const again = smtp.mails.slice(from).find((m) => /Bine ai venit/.test(m.subject));
  assert.ok(!/gratuite, apoi/.test(again.text), again.text);
  assert.match(again.text, /costă 9,99 lei pe lună/);
});

test("starea pentru pagina contului: facturile rămân după încheiere, termenul de retragere trece", async () => {
  const v = await subscriber();
  let s = await plan(v);
  assert.deepEqual([s.facturi, s.platit], [true, false]);
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_stare", customer: v.sub.customer });
  s = await plan(v);
  assert.deepEqual([s.facturi, s.platit], [true, true]);
  assert.ok(Date.parse(s.retragere_pana) > Date.now());
  db("UPDATE abonamente SET creat = ?, proba_sfarsit = ? WHERE utilizator = ?", [now() - 40 * DAY, now() - 15 * DAY, v.id]);
  assert.equal((await plan(v)).retragere_pana, null);
  stripe.end(v.sub);
  await send("customer.subscription.deleted", v.sub);
  s = await plan(v);
  assert.deepEqual([s.facturi, s.platit, s.acces], [true, false, "gratuit"]);
});

test("ștergerea la câteva zile după plată: mailul spune cum se întorc banii; sau retragerea și ștergerea dintr-un singur pas", async () => {
  const paid = async () => {
    const v = await subscriber();
    stripe.renew(v.sub);
    await send("invoice.paid", { id: "in_" + v.id, customer: v.sub.customer });
    return v;
  };
  const plain = await paid();
  assert.equal((await plain.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.match((await smtp.wait(plain.email, /a fost șters/)).text, /Până pe \d+ \S+ \d{4} te mai poți retrage[\s\S]*retragere\.html/);

  const v = await paid();
  assert.equal((await v.cont("sterge", { parola: PASSWORD, retragere: true })).data.camp, "nume");
  stripe.down = true;
  let first;
  try { first = await v.cont("sterge", { parola: PASSWORD, retragere: true, nume: "Un Părinte" }); } finally { wakeStripe(); }
  assert.equal(first.status, 503);
  assert.equal((await v.cont("stare")).data.autentificat, true, "contul rămâne cât plata nu s-a putut opri");
  const rows = () => db("SELECT id, din_cont, stare FROM retrageri WHERE email = ?", [v.email]);
  assert.equal(rows().length, 1, "declarația e înregistrată din prima");
  const done = await v.cont("sterge", { parola: PASSWORD, retragere: true, nume: "Un Părinte" });
  assert.equal(done.status, 200, done.text);
  assert.deepEqual([rows().length, done.data.numar], [1, rows()[0].id], "a doua încercare nu face altă cerere");
  assert.ok(first.data.mesaj.includes(done.data.numar));
  assert.equal(v.sub.status, "canceled");
  assert.deepEqual(db("SELECT id FROM utilizatori WHERE id = ?", [v.id]), []);
  assert.match((await smtp.wait(v.email, /a fost șters/)).text, new RegExp(`cererea ${done.data.numar}[\\s\\S]*se întorc`));
  const boss = await admin();
  assert.equal((await boss.admin("retragere-returneaza", { id: done.data.numar })).status, 200, "banii se pot întoarce și după ștergere");

  const late = await paid();
  db("UPDATE abonamente SET creat = ?, proba_sfarsit = ? WHERE utilizator = ?", [now() - 40 * DAY, now() - 15 * DAY, late.id]);
  assert.equal((await late.cont("sterge", { parola: PASSWORD, retragere: true, nume: "X" })).data.eroare, "termen-depasit");
  assert.equal((await late.cont("stare")).data.autentificat, true);
});

test("dovada acordului: rămâne 3 ani numai pentru cine a pornit accesul complet, fără adresă", async () => {
  const count = () => Number(db("SELECT COUNT(*) AS n FROM acorduri")[0].n);
  const before = count();
  const free = await account();
  assert.equal((await free.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.equal(count(), before, "cont gratuit: nu rămâne nimic");
  const v = await subscriber();
  assert.equal((await v.cont("sterge", { parola: PASSWORD })).status, 200);
  assert.equal(count(), before + 1);
  const row = db("SELECT * FROM acorduri ORDER BY sters DESC")[0];
  assert.ok(Number(row.pornit) > 0 && Number(row.timp) > 0 && !JSON.stringify(db("SELECT * FROM acorduri")).includes("@"));
  db("UPDATE acorduri SET sters = ?", [now() - 1094 * DAY]);
  await runPhp(site, "curata_baza();");
  assert.equal(count(), before + 1);
  db("UPDATE acorduri SET sters = ?", [now() - 1097 * DAY]);
  await runPhp(site, "curata_baza();");
  assert.equal(count(), 0);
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
  const refunds = await Promise.all(RESERVE.slice(0, 2).map((cod) => boss.admin("retragere-returneaza", { id: row.id, cod })));
  assert.deepEqual(refunds.map((r) => r.status).sort(), [200, 409]);
  assert.equal(stripe.refunds.filter((r) => stripe.payments.find((p) => p.payment.payment_intent === r.payment_intent && stripe.invoices[p.invoice].subscription === v.sub.id)).length, 1);
  assert.equal((await visitor(base).admin("retragere-returneaza", { id: row.id })).status, 401);
});

test("panoul: clientul și suma se văd înainte de returnare; a doua cerere spune „deja returnată”; cine a anulat nu mai e la „plătesc”", async () => {
  const boss = await admin(), v = await subscriber();
  const users = async () => (await boss.fetch("api/admin.php?f=useri")).data;
  const before = await users();
  stripe.renew(v.sub);
  await send("invoice.paid", { id: "in_p", customer: v.sub.customer });
  const paying = await users();
  assert.deepEqual([paying.platesc_acum - before.platesc_acum, paying.pleaca - before.pleaca], [1, 0]);
  assert.ok(paying.pe_luna_bani > before.pe_luna_bani);
  assert.equal((await v.plan("anuleaza")).status, 200);
  const leaving = await users();
  assert.deepEqual([leaving.platesc_acum - before.platesc_acum, leaving.pleaca - before.pleaca, leaving.pe_luna_bani - before.pe_luna_bani], [0, 1, 0]);

  const ask = { nume: "Un Părinte", email: v.email, confirmare: true };
  const [a, b] = [(await visitor(base).plan("retragere", ask)).data.numar, (await visitor(base).plan("retragere", ask)).data.numar];
  const row = (await boss.fetch("api/admin.php")).data.conturi.retrageri.find((r) => r.id === a);
  assert.ok(Math.abs(row.termen - now() - 14 * DAY) < 60);
  const seen = (await boss.admin("retragere-arata", { id: a })).data;
  assert.deepEqual([seen.nume, seen.email, seen.plati.length, seen.deja], ["Un Părinte", v.email, 1, false]);
  assert.ok(seen.plati[0].suma > 0);
  assert.match((await boss.admin("retragere-returneaza", { id: a })).data.mesaj, /lei se întorc pe card/);
  assert.equal((await boss.admin("retragere-arata", { id: b })).data.deja, true);
  assert.match((await boss.admin("retragere-returneaza", { id: b })).data.mesaj, /deja returnată/);
  const second = (await boss.fetch("api/admin.php")).data.conturi.retrageri.find((r) => r.id === b);
  assert.deepEqual([second.stare, second.suma], ["deja-returnata", null]);
  assert.equal((await boss.post("api/admin.php?f=retragere-inchide", { id: b }, { "X-Semn": boss.sign })).status, 403, "închiderea cere parola și codul");
  const log = readFileSync(join(site, "api/data/admin-jurnal.log"), "utf-8");
  assert.ok(log.includes("retragere-arata") && !log.includes(v.email));
});

test("proprietarul primește un mail la o cerere de retragere, fără datele clientului și cel mult unul pe oră", async () => {
  const file = join(site, "api/data/parola.json"), kept = readFileSync(file, "utf-8"), client = newEmail();
  writeFileSync(file, JSON.stringify({ ...JSON.parse(kept), email: "proprietar@exemplu.ro" }));
  try {
    for (let i = 0; i < 3; i++) await visitor(base).plan("retragere", { nume: "Ana Client", email: client, confirmare: true });
    const mail = await smtp.wait("proprietar@exemplu.ro", /cerere de retragere/);
    assert.match(mail.text, /14 zile/);
    assert.ok(!(mail.text + mail.html).includes(client) && !(mail.text + mail.html).includes("Ana Client"));
    assert.equal(db("SELECT COUNT(*) AS n FROM mailuri WHERE sablon = 'panou-retragere'")[0].n, 1);
  } finally { writeFileSync(file, kept); }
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

test("retragerile false nu ascund una adevărată; toate primesc confirmare, intră în „datele mele” și se șterg după 3 ani", async () => {
  const v = await subscriber();
  const real = await v.plan("retragere", { nume: "Un Părinte", email: v.email, confirmare: true });
  await runPhp(site, `for ($i = 0; $i < 80; $i++) { adauga('retrageri', ['id' => 'FALS' . $i, 'nume' => 'x', 'email' => "f$i@exemplu.ro", 'live' => 1, 'din_cont' => 0, 'creat' => time() + 5, 'stare' => 'noua']); }`);
  const list = (await (await admin()).fetch("api/admin.php")).data.conturi.retrageri;
  assert.equal(list[0].id, real.data.numar);
  assert.ok(list.length >= 81);
  const stranger = newEmail();
  await visitor(base).plan("retragere", { nume: "X", email: stranger, confirmare: true });
  await smtp.wait(stranger, /cererea ta de retragere/);

  const mine = (await v.cont("date")).data;
  assert.deepEqual(mine.retrageri.map((r) => r.numar), [real.data.numar]);
  assert.ok(mine.mailuri.some((m) => m.fel === "retragere" && m.catre === v.email));
  assert.ok(!/"cod|amprenta/.test(JSON.stringify(mine.mailuri)));
  db("UPDATE retrageri SET creat = ? WHERE id LIKE 'FALS%'", [now() - 1097 * DAY]);
  await runPhp(site, "curata_baza();");
  assert.equal(db("SELECT COUNT(*) AS n FROM retrageri WHERE id LIKE 'FALS%'")[0].n, 0);
  assert.equal(db("SELECT COUNT(*) AS n FROM retrageri WHERE id = ?", [real.data.numar])[0].n, 1);
});

// ---------- administrarea și întreținerea ----------

test("„Pregătește Stripe”: de oricâte ori, fără dubluri; panoul arată starea fără nicio cheie", async () => {
  const boss = await admin();
  const counts = () => [Object.keys(stripe.products).length, Object.values(stripe.prices).filter((p) => p.lookup_key).length, Object.keys(stripe.portals).length, Object.keys(stripe.webhooks).length];
  assert.deepEqual(counts(), [1, 1, 1, 1]);
  assert.equal((await boss.admin("stripe-pregateste")).status, 200);
  assert.deepEqual(counts(), [1, 1, 1, 1]);
  const [hook] = Object.values(stripe.webhooks);
  assert.deepEqual([hook.url, hook.api_version, hook.enabled_events.length], [`${base}/api/stripe.php`, VERSION, 10]);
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
  const copy = () => readdirSync(join(safeOf(site), "copii")).find((f) => /^conturi-\d{4}-\d\d-\d\d\.sqlite$/.test(f));
  for (let i = 0; i < 60 && !(existsSync(join(safeOf(site), "copii")) && copy()); i++) await new Promise((r) => setTimeout(r, 50));
  const file = join(safeOf(site), "copii", copy());
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(safeOf(site), "conturi.sqlite")).mode & 0o777, 0o600);
  assert.ok(Number(execFileSync("php", ["-r", "echo (new PDO('sqlite:' . $argv[1]))->query('SELECT COUNT(*) FROM utilizatori')->fetchColumn();", "--", file])) > 0);
});

test("un fișier întreg rămas de la o publicare veche nu ocolește încuietoarea", async () => {
  writeFileSync(join(site, LOCKED_STORY), readFileSync(join(ROOT, "build/site", LOCKED_STORY)));
  writeFileSync(join(site, LESSONS), readFileSync(join(ROOT, "build/site", LESSONS)));
  try {
    const guest = visitor(base);
    assert.equal((await guest.fetch(LOCKED_STORY)).status, 402);
    assert.equal((await guest.fetch(LESSONS)).data.lectii.length, 1);
  } finally { [LOCKED_STORY, LESSONS].forEach((f) => rmSync(join(site, f))); }
});

test("fără extensiile pentru conturi, partea gratuită merge", async () => {
  const other = await freePort();
  const bare = await startPhp(site, other, { args: ["-n"] });
  try {
    const guest = visitor(`http://127.0.0.1:${other}`);
    assert.equal((await guest.cont("stare")).status, 503, "chiar lipsește ceva");
    assert.equal((await guest.fetch(LESSONS)).data.lectii.length, 1);
    assert.equal((await guest.fetch(LOCKED_STORY)).status, 402);
    guest.jar.iamlio_sesiune = "a".repeat(64);
    assert.equal((await guest.fetch(LESSONS)).data.lectii.length, 1);
    assert.equal((await guest.fetch(LOCKED_STORY)).status, 503);
  } finally { bare.stop(); }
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
