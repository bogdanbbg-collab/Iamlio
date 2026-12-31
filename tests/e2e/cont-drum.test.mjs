// Tot drumul unui părinte, în browser, pe serverul PHP adevărat (tests/e2e/ruter.php), cu Stripe și mailul imitate (conturi-fals.mjs):
// cont nou → mail → parolă → probă → totul deschis → alt dispozitiv → anulare → încuiat; apoi retragere, resetare, email, ștergere.
// Rulare: python3 scripts/stories.py stage && node --test tests/e2e/cont-drum.test.mjs
import { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "./cadere.mjs";
import { ADMIN, cleanup, fakeSmtp, fakeStripe, freePort, prepareSite, sql, startPhp, visitor, writeSecrets } from "./conturi-fals.mjs";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const PASSWORD = "trei cuvinte la rand";
const LOCKED = "/poveste.html?id=lio-si-omul-de-zapada";

let site, base, php, stripe, smtp, browser, count = 0, contexts = [];

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  [stripe, smtp] = await Promise.all([fakeStripe("sk_live_fals"), fakeSmtp()]);
  site = prepareSite("pornit", base, { images: true });
  writeSecrets(site, { STRIPE_SECRET_KEY: "sk_live_fals", STRIPE_API: stripe.url, SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.port), SMTP_CRIPTARE: "fara",
    SMTP_USER: "u", SMTP_PASSWORD: "p", SMTP_FROM: "contact@iamlio.ro" });
  php = await startPhp(site, port);
  const boss = visitor(base);
  await boss.admin("intrare", { parola: ADMIN });
  assert.equal((await boss.admin("stripe-pregateste")).status, 200);
  browser = await engine.launch();
});

after(async () => {
  await browser?.close();
  php?.stop();
  stripe?.close();
  smtp?.close();
  cleanup(site);
});

beforeEach(() => { sql(site, "DELETE FROM limite"); });
afterEach(async () => { for (const c of contexts) await c.close(); contexts = []; });

// ---------- ajutoare ----------

// Un dispozitiv nou, cu pagina Stripe imitată: la deschiderea ei, clientul „plătește” și se întoarce (sau renunță).
async function device({ pays = true, stars } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", locale: "ro-RO" });
  contexts.push(context);
  await context.addInitScript((data) => {
    if (location.protocol === "about:") return; // pagina goală dintre două linkuri
    const d = new Date();
    localStorage.setItem("iamlio-bun-venit", [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-"));
    if (!data || localStorage.getItem("iamlio-stele")) return;
    localStorage.setItem("iamlio-stele", JSON.stringify(data));
    localStorage.setItem("iamlio-progres", JSON.stringify({ v: 1, a: Object.fromEntries(Object.entries(data).map(([id, s]) => [id, { s, n: 1, p: "2026-01-01", u: "2026-01-01" }])) }));
  }, stars);
  await context.route("https://checkout.stripe.com/**", (route) => {
    const session = stripe.sessions[new URL(route.request().url()).pathname.split("/").pop()];
    if (pays) stripe.complete(session).livemode = true; // la `pornit`, cheia e „live” (una inventată)
    // o pagină care trimite înapoi, nu un 302: WebKit nu acceptă redirecționări în răspunsurile inventate
    const back = JSON.stringify(pays ? session.success_url : session.form.cancel_url).replace(/</g, "\\u003c");
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><title>Stripe</title><script>location.replace(${back})</script>` });
  });
  const p = await context.newPage();
  p.problems = [];
  p.on("pageerror", (e) => p.problems.push(e.message));
  return p;
}

const heading = (p, text) => p.locator("main h1", { hasText: text }).waitFor({ timeout: 15000 });
const go = async (p, path) => { await p.goto(base + path); await p.evaluate(() => window.Cont?.ready); };
// aceeași pagină cu alt „#”: ca atunci când se deschide un link din mail
const link = async (p, path) => { await p.goto("about:blank"); await go(p, path); };
const row = (email) => sql(site, "SELECT * FROM utilizatori WHERE email = ?", [email])[0];
const locked = async (p) => { await go(p, LOCKED); await p.locator(".incuiat-pagina").waitFor(); };
const opened = async (p) => { await go(p, LOCKED); await p.locator("#book img").first().waitFor(); assert.equal(await p.locator(".incuiat-pagina").count(), 0); };

async function register(p, email) {
  await link(p, "/cont/#inregistrare");
  await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))])); // când sosesc literele, rândurile se mai mută
  await p.fill("[name=email]", email);
  await p.check("[name=termeni]");
  await p.press("[name=email]", "Enter");
  await heading(p, "Uită-te în mail");
  return (await smtp.wait(email, /Confirmă/)).code;
}

async function confirm(p, code) {
  await link(p, `/cont/#confirmare=${code}`);
  await p.fill("[name=parola]", PASSWORD);
  await p.press("[name=parola]", "Enter");
  await heading(p, "Contul tău");
}

async function login(p, email, password = PASSWORD) {
  await link(p, "/cont/#intrare");
  await p.fill("[name=email]", email);
  await p.fill("[name=parola]", password);
  await p.press("[name=parola]", "Enter");
}

async function subscribe(p) {
  await go(p, "/cont/");
  await p.check("[name=incepere]");
  await p.getByRole("button", { name: "Comandă cu obligație de plată" }).click();
  await heading(p, "Gata, totul e deschis!");
}

async function account(options) {
  const email = `drum${++count}@exemplu.ro`;
  const p = await device(options);
  await confirm(p, await register(p, email));
  return { p, email };
}

// ---------- drumul ----------

test("cont nou, probă, alt dispozitiv, anulare și din nou încuiat", async () => {
  const email = "mara@exemplu.ro";
  const p = await device({ stars: { "hraneste-1": 2 } });
  await locked(p);
  const code = await register(p, email);
  await login(p, email); // încă neconfirmat: aceeași greșeală ca la o parolă rea, cu drumul spre un mail nou
  await p.locator(".cont-stare", { hasText: /\S/ }).waitFor();
  await p.getByText("Nu am primit mailul").waitFor();

  await link(p, `/cont/#confirmare=${code}`);
  await p.fill("[name=parola]", "parola12345");
  await p.press("[name=parola]", "Enter");
  await p.locator(".camp-greseala", { hasText: /\S/ }).waitFor();
  await p.fill("[name=parola]", PASSWORD); // codul a rămas bun
  await p.press("[name=parola]", "Enter");
  await heading(p, "Contul tău");
  await p.waitForFunction(() => localStorage.getItem("iamlio-cont-trimis"));
  await locked(p); // cont fără acces complet: tot partea gratuită

  await subscribe(p);
  const form = Object.values(stripe.sessions).at(-1).form;
  assert.equal(form.subscription_data.trial_period_days, "7");
  assert.match(await p.locator("main").innerText(), /Zilele gratuite țin până pe/);
  await opened(p);
  await go(p, "/jocuri/");
  await p.locator(".tile").first().waitFor();
  assert.equal(await p.locator(".lacat").count(), 0);
  await p.locator(".tile").nth(1).click();
  await p.locator("body.is-playing").waitFor();

  const tablet = await device({ stars: { "hraneste-2": 3 } });
  await login(tablet, email);
  await heading(tablet, "Contul tău");
  await tablet.waitForFunction(() => { const s = localStorage.getItem("iamlio-stele"); return s.includes("hraneste-1") && s.includes("hraneste-2"); });
  await opened(tablet);
  await go(p, "/jocuri/");
  await p.waitForFunction(() => localStorage.getItem("iamlio-stele").includes("hraneste-2"));

  await go(p, "/cont/");
  await p.getByRole("button", { name: "Anulează accesul complet" }).click();
  await p.getByRole("button", { name: "Da, anulează" }).click();
  await p.getByText("Accesul complet e anulat").waitFor();
  await smtp.wait(email, /anulat/);
  await opened(p); // până la sfârșitul probei rămâne deschis
  await go(p, "/cont/");
  await p.getByRole("button", { name: "Reia accesul complet" }).click();
  await p.getByText("merge mai departe").waitFor();
  await p.getByRole("button", { name: "Anulează accesul complet" }).click();
  await p.getByRole("button", { name: "Da, anulează" }).click();
  await p.getByText("Accesul complet e anulat").waitFor();

  const sub = Object.values(stripe.subscriptions).at(-1); // proba s-a terminat
  stripe.end(sub);
  const body = JSON.stringify(stripe.event("customer.subscription.deleted", sub, { livemode: true }));
  const hook = await fetch(`${base}/api/stripe.php`, { method: "POST", body, headers: { "Content-Type": "application/json", "Stripe-Signature": stripe.sign(body) } });
  assert.equal(hook.status, 200);
  await locked(p);
  await go(p, "/cont/");
  await p.getByText("Progresul copilului e păstrat").waitFor();
  assert.ok(!/7 zile gratuit/.test(await p.locator("#abonament").innerText()), "proba e o singură dată");
  assert.match(await p.locator("#abonament").innerText(), /Azi plătești 9,99 lei/);
  assert.deepEqual([...p.problems, ...tablet.problems], []);
});

test("renunțarea în pagina Stripe nu deschide nimic", async () => {
  const { p } = await account({ pays: false });
  await p.check("[name=incepere]");
  await p.getByRole("button", { name: "Comandă cu obligație de plată" }).click();
  await p.getByText("nu ai plătit nimic").waitFor();
  await locked(p);
});

test("retragerea din cont oprește pe loc; fără intrare în cont, doar se înregistrează", async () => {
  const { p, email } = await account();
  await subscribe(p);
  const send = async (page) => {
    await go(page, "/retragere.html");
    await page.fill("[name=nume]", "Mara Pop");
    await page.fill("[name=email]", email);
    await page.getByRole("button", { name: "Retrage-te din contract aici" }).click();
    await page.getByRole("button", { name: "Confirmă retragerea" }).click();
    await page.getByText("Am primit retragerea ta").waitFor();
  };
  const stranger = await device();
  await send(stranger);
  await stranger.getByText("O verific și îți răspund").waitFor();
  await opened(p);
  await send(p);
  await p.getByText("Plata lunară s-a oprit").waitFor();
  const number = await p.locator(".retragere-sigur p", { hasText: "Numărul cererii" }).locator("strong").innerText();
  assert.ok((await smtp.wait(email, /retragere/)).text.length > 50);
  assert.equal(sql(site, "SELECT nume FROM retrageri WHERE id = ?", [number])[0].nume, "Mara Pop");
  await locked(p);
});

test("parola uitată: linkul din mail, parola nouă, celelalte dispozitive ies din cont", async () => {
  const { p, email } = await account();
  const other = await device();
  await link(other, "/cont/#parola-uitata");
  await other.fill("[name=email]", email);
  await other.press("[name=email]", "Enter");
  await heading(other, "Uită-te în mail");
  const { code } = await smtp.wait(email, /Parolă nouă/);
  await link(other, `/cont/#parola-noua=${code}`);
  await other.fill("[name=parola]", "alte trei cuvinte bune");
  await other.press("[name=parola]", "Enter");
  await other.getByText("Parola e schimbată. Intră cu ea.").waitFor();
  await login(other, email, "alte trei cuvinte bune");
  await heading(other, "Contul tău");
  await go(p, "/cont/");
  await heading(p, "Intră în cont");
});

test("emailul: schimbat din mail, apoi oprit de pe adresa veche", async () => {
  const { p, email } = await account();
  const fresh = `nou-${email}`;
  await p.getByText("Schimbă emailul", { exact: true }).first().click();
  const form = p.locator("form", { hasText: "Emailul nou" });
  await form.locator("[name=email]").fill(fresh);
  await form.locator("[name=parola]").fill(PASSWORD);
  await form.locator(".pill").click();
  await p.getByText(`Am trimis un mail la ${fresh}`).waitFor();
  const { code } = await smtp.wait(fresh, /nou/);
  let stop;
  for (let i = 0; i < 100 && !stop; i++) { stop = smtp.mails.findLast((m) => m.to === email && /#opreste-email=/.test(m.text)); await p.waitForTimeout(50); }
  assert.ok(stop?.code, "adresa veche primește linkul de oprire");

  const phone = await device();
  await link(phone, `/cont/#email-nou=${code}`);
  await phone.getByRole("button", { name: "Confirmă emailul" }).click();
  await phone.getByText("Emailul e schimbat.").waitFor();
  assert.ok(row(fresh) && !row(email));

  await link(phone, `/cont/#opreste-email=${stop.code}`);
  await phone.getByRole("button", { name: "Nu eu am cerut asta" }).click();
  await heading(phone, "Contul rămâne al tău");
  assert.ok(row(email) && !row(fresh));
  await go(p, "/cont/");
  await heading(p, "Intră în cont");
  const reset = await smtp.wait(email, /Parolă nouă/);
  await link(phone, `/cont/#parola-noua=${reset.code}`);
  await phone.fill("[name=parola]", "parola cea noua si buna");
  await phone.press("[name=parola]", "Enter");
  await login(phone, email, "parola cea noua si buna");
  await heading(phone, "Contul tău");
});

test("ștergerea contului oprește plata, iar proba nu se mai dă a doua oară", async () => {
  const { p, email } = await account();
  await subscribe(p);
  await go(p, "/cont/");
  await p.getByText("Șterge contul", { exact: true }).click();
  const form = p.locator("form", { hasText: "Șterge contul definitiv" });
  await form.locator("[name=parola]").fill(PASSWORD);
  await form.locator(".pill").click();
  await heading(p, "Contul e șters");
  assert.equal(row(email), undefined);
  assert.equal(Object.values(stripe.subscriptions).at(-1).status, "canceled");
  await locked(p);
  smtp.mails.length = 0;
  await confirm(p, await register(p, email));
  assert.match(await p.locator("#abonament").innerText(), /Azi plătești 9,99 lei/);
});
