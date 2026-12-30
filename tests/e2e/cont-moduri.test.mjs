// Modurile `oprit` și `proba` ale abonamentului: la primul, site-ul e cel de azi; la al doilea, lumea vede tot ca azi, iar
// conturile există doar pentru administratorul care a intrat în probă. Rulare: ca la cont.test.mjs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ADMIN, ROOT, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, safeOf, startPhp, visitor, writeSecrets } from "./conturi-fals.mjs";

const LOCKED_STORY = "stories/lio-si-omul-de-zapada/story.json";
const API = ["api/cont.php?f=stare", "api/abonament.php?f=porneste", "api/stripe.php", `api/continut.php?f=${LOCKED_STORY}`];
const open = [];

async function start(mode, options, server) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const site = prepareSite(mode, base, options);
  const php = await startPhp(site, port, server);
  open.push(() => { php.stop(); cleanup(site); });
  return { base, site };
}

let stripe, smtp;
before(async () => { [stripe, smtp] = await Promise.all([fakeStripe(), fakeSmtp()]); });
after(() => { open.forEach((close) => close()); stripe.close(); smtp.close(); });

test("oprit: site-ul de azi, fără nicio urmă de cont și fără PHP în calea conținutului", async () => {
  const site = join(ROOT, "build/site");
  for (const file of ["assets/cont.json", "api/data/abonament.json", "api/data/abonament-pornit", "api/data/secrete.php", "api/data/continut"]) {
    assert.ok(!existsSync(join(site, file)), file);
  }
  assert.equal(readFileSync(join(site, ".htaccess"), "utf-8"), readFileSync(join(ROOT, "public/.htaccess"), "utf-8"));
  assert.ok(!readFileSync(join(site, ".htaccess"), "utf-8").includes("continut.php"));
  const { base } = await start("oprit");
  const guest = visitor(base);
  assert.ok((await guest.fetch(LOCKED_STORY)).data.pages.length > 5);
  for (const path of API) {
    const res = await (path.includes("porneste") ? guest.post(path) : guest.fetch(path));
    assert.deepEqual([res.status, res.data.eroare], [404, "oprit"], path);
  }
  const boss = visitor(base);
  await boss.admin("intrare", { parola: ADMIN });
  assert.deepEqual((await boss.fetch("api/admin.php")).data.conturi, { mod: "oprit" });
  assert.equal((await boss.admin("proba-intra")).status, 409);
  assert.deepEqual(boss.jar.iamlio_proba, undefined);
});

test("oprit: `abonament` nu schimbă nimic, iar secretele nu se scriu nici dacă sunt în mediu", () => {
  const site = prepareSite("oprit", "http://x");
  try {
    const list = () => execFileSync("bash", ["-c", "find . -type f -print0 | sort -z | xargs -0 sha1sum | sha1sum"], { cwd: site }).toString();
    const before = list();
    const out = execFileSync("python3", [join(ROOT, "scripts/stories.py"), "abonament", site, "--secrete"],
      { env: { ...process.env, ABONAMENT: "", STRIPE_SECRET_KEY: "sk_live_x" } }).toString();
    assert.equal(list(), before);
    assert.match(out, /oprit/);
  } finally { cleanup(site); }
});

test("proba: lumea vede site-ul de azi; administratorul intră în probă și vede conturile și încuietorile", async () => {
  const { base, site } = await start("proba");
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_test_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara" });
  const guest = visitor(base);
  assert.ok((await guest.fetch(LOCKED_STORY)).data.pages.length > 5);
  assert.equal((await guest.fetch("api/cont.php?f=stare")).status, 404);
  assert.equal((await guest.admin("proba-intra")).status, 401, "doar administratorul");
  guest.jar.iamlio_proba = `${Math.floor(Date.now() / 1000) + 9999}.${"0".repeat(64)}`; // cookie inventat
  assert.equal((await guest.fetch("api/cont.php?f=stare")).status, 404);
  assert.ok((await guest.fetch(LOCKED_STORY)).data.pages.length > 5, "un cookie inventat nu schimbă nimic");
  assert.equal((await guest.fetch("api/stripe.php")).status, 405, "webhook-ul ascultă, fără cookie");

  const boss = visitor(base);
  await boss.admin("intrare", { parola: ADMIN });
  assert.equal((await boss.admin("proba-intra")).status, 200);
  assert.equal(boss.jar.iamlio_proba_ui, "1");
  assert.equal((await boss.fetch("api/admin.php")).data.conturi.in_proba, true);
  assert.equal((await boss.fetch(LOCKED_STORY)).status, 402);
  assert.equal((await boss.fetch("stories/lio-si-steluta-cazatoare/story.json")).status, 200);
  assert.ok((await boss.fetch("assets/lectii/index.json")).data.lectii.length > 100);
  assert.equal((await boss.cont("stare")).data.acces, "gratuit");
  assert.equal((await boss.admin("stripe-pregateste")).status, 200);

  const email = "tester@exemplu.ro";
  await boss.cont("inregistrare", { email, termeni: true });
  await boss.cont("confirmare", { cod: (await smtp.wait(email, /Confirmă/)).code, parola: "trei cuvinte la rand" });
  assert.match((await boss.plan("porneste")).data.adresa, /checkout/);
  stripe.complete(Object.values(stripe.sessions).at(-1));
  const body = JSON.stringify(stripe.event("checkout.session.completed", Object.values(stripe.sessions).at(-1)));
  assert.equal((await fetch(`${base}/api/stripe.php`, { method: "POST", body, headers: { "Stripe-Signature": stripe.sign(body) } })).status, 200);
  assert.equal((await boss.cont("stare")).data.acces, "tot");
  assert.equal((await boss.fetch(LOCKED_STORY)).status, 200);

  // o cheie adevărată în probă ar lua bani adevărați
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_live_fals", STRIPE_API: stripe.url });
  const calls = stripe.requests.length;
  assert.equal((await boss.plan("porneste")).data.eroare, "stripe-nepregatit");
  assert.equal(stripe.requests.length, calls, "nicio cerere la Stripe cu ea");
  assert.match((await boss.fetch("api/admin.php")).data.conturi.stripe.problema, /live/);
  assert.equal((await boss.admin("proba-iesi")).status, 200);
  assert.equal((await boss.fetch(LOCKED_STORY)).status, 200);
  assert.equal((await boss.fetch("api/cont.php?f=stare")).status, 404);
});

test("PROBA_CARD=optional: proba pornește fără card și se oprește singură", async () => {
  const { base, site } = await start("proba", { env: { PROBA_CARD: "optional" } });
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_test_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara" });
  const boss = visitor(base);
  await boss.admin("intrare", { parola: ADMIN });
  await boss.admin("proba-intra");
  await boss.admin("stripe-pregateste");
  await boss.cont("inregistrare", { email: "faracard@exemplu.ro", termeni: true });
  await boss.cont("confirmare", { cod: (await smtp.wait("faracard@exemplu.ro", /Confirmă/)).code, parola: "trei cuvinte la rand" });
  await boss.plan("porneste");
  const { form } = Object.values(stripe.sessions).at(-1);
  assert.equal(form.payment_method_collection, "if_required");
  assert.equal(form.subscription_data.trial_settings.end_behavior.missing_payment_method, "cancel");
});

test("api/data vizibil pe internet (server care nu respectă .htaccess): conturile refuză înainte de a scrie ceva", async () => {
  const { base, site } = await start("pornit", {}, { env: { FARA_HTACCESS: "1" } });
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_live_fals", STRIPE_API: stripe.url });
  const guest = visitor(base);
  assert.equal((await guest.fetch("api/data/abonament.json")).status, 200, "chiar se vede");
  assert.equal((await guest.cont("inregistrare", { email: "x@exemplu.ro", termeni: true })).status, 503);
  const files = [...readdirSync(dirname(site)), ...readdirSync(join(site, "api/data"))];
  assert.deepEqual(files.filter((f) => /sqlite|seif-|seif\.php|^cheie/.test(f)), []);
  assert.equal((await guest.fetch("stories/lio-si-steluta-cazatoare/story.json")).status, 200, "partea gratuită merge");
  const boss = visitor(base);
  await boss.admin("intrare", { parola: ADMIN });
  assert.match((await boss.fetch("api/admin.php")).data.conturi.problema, /api\/data se vede pe internet/);
});

test("seiful: lângă site, cu nume aleator; pierdut, refuză în loc să facă o bază goală; mutat împreună cu site-ul, se regăsește", async () => {
  const { base, site } = await start("pornit");
  writeSecrets(site, {});
  const guest = visitor(base);
  // o cerere care are nevoie de bază: 401 când merge
  const works = async () => (await guest.cont("intrare", { email: "nimeni@exemplu.ro", parola: "parola gresita rau" })).status;
  assert.equal(await works(), 401);
  const safe = safeOf(site), sign = join(site, "api/data/seif.php");
  assert.equal(dirname(safe), dirname(site), "în afara rădăcinii web");
  assert.match(safe, /iamlio-seif-[a-f0-9]{32}$/);
  assert.ok(existsSync(join(safe, "conturi.sqlite")) && !existsSync(join(site, "api/data/conturi.sqlite")));
  const key = readFileSync(join(safe, "cheie.txt"), "utf-8");
  rmSync(sign); // semnul pierdut: îl găsește și îl scrie la loc
  assert.equal(await works(), 401);
  assert.ok(readFileSync(sign, "utf-8").includes(safe));
  assert.equal(readFileSync(join(safeOf(site), "cheie.txt"), "utf-8"), key);
  writeFileSync(sign, "<?php return '/nu/mai/exista';\n"); // server mutat: altă cale
  assert.equal(await works(), 401);
  assert.ok(readFileSync(sign, "utf-8").includes(safe));
  rmSync(safe, { recursive: true });
  assert.equal(await works(), 503);
  assert.equal(safeOf(site), undefined, "nicio bază nouă, goală");
});

test("fără interfața conturilor, abonamentul nu se poate pune", () => {
  const site = prepareSite("oprit", "http://x");
  try {
    if (existsSync(join(ROOT, "scripts/interfata.py"))) return;
    for (const mode of ["proba", "pornit"]) {
      assert.throws(() => execFileSync("python3", [join(ROOT, "scripts/stories.py"), "abonament", site], { env: { ...process.env, ABONAMENT: mode, ABONAMENT_TEST: "" }, stdio: "pipe" }), /interfața conturilor/);
    }
    assert.ok(!existsSync(join(site, "api/data/abonament.json")));
  } finally { cleanup(site); }
});
