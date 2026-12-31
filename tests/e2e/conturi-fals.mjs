// Pentru testele conturilor: un site cu abonamentul pus, pe PHP-ul adevărat, cu un Stripe fals și un server de mail fals, amândouă
// pe calculatorul de test. Răspunsurile Stripe au formele din docs.stripe.com (versiunea 2026-12-16.endive); nicio cerere nu
// pleacă în afară, iar cheile sunt inventate.
import { execFile, execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const ADMIN = "parola-admin-de-test";
export const VERSION = "2026-12-16.endive";
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const id = (prefix) => `${prefix}_${randomBytes(12).toString("hex")}`;

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const list = (url, data) => ({ object: "list", url, has_more: false, data });

// ---------- Stripe ----------

// „a[b][0][c]=x” → { a: { b: { 0: { c: "x" } } } }
function parseForm(text) {
  const out = {};
  for (const [key, value] of new URLSearchParams(text)) {
    const path = key.replace(/\]/g, "").split("[");
    let at = out;
    path.slice(0, -1).forEach((k) => { at = at[k] ??= {}; });
    at[path.at(-1)] = value;
  }
  return out;
}

export async function fakeStripe(key = "sk_test_fals") {
  const s = { key, requests: [], products: {}, prices: {}, portals: {}, webhooks: {}, customers: {}, sessions: {}, subscriptions: {}, invoices: {},
    payments: [], refunds: [], replies: {}, charges: {}, disputes: {}, down: false, delay: 0, before: null };

  const fail = (code, error) => { throw { code, body: { error: { type: "invalid_request_error", ...error } } }; };
  const get = (kind, name) => s[kind][name] || fail(404, { code: "resource_missing", message: `No such ${kind}: '${name}'` });

  function handle(method, path, form) {
    const [kind, name, action] = path;
    if (kind === "products") {
      if (method === "GET") return get("products", name);
      if (name) return Object.assign(get("products", name), form, { active: form.active !== "false" });
      if (s.products[form.id]) fail(400, { code: "resource_already_exists" });
      return s.products[form.id] = { id: form.id, object: "product", active: true, name: form.name, livemode: false, metadata: {} };
    }
    if (kind === "prices") {
      if (method === "GET") {
        const keys = Object.values(form.lookup_keys || {});
        return list("/v1/prices", Object.values(s.prices).filter((p) => p.active && keys.includes(p.lookup_key)));
      }
      const taken = Object.values(s.prices).find((p) => p.lookup_key === form.lookup_key);
      if (taken && form.transfer_lookup_key !== "true") fail(400, { message: "lookup_key taken" });
      if (taken) taken.lookup_key = null;
      const price = { id: id("price"), object: "price", active: true, currency: form.currency, lookup_key: form.lookup_key, product: form.product,
        recurring: { interval: form.recurring.interval, interval_count: 1, trial_period_days: null, usage_type: "licensed" }, type: "recurring",
        unit_amount: Number(form.unit_amount), livemode: false };
      return s.prices[price.id] = price;
    }
    if (kind === "billing_portal" && name === "configurations") {
      if (method === "GET") return list("/v1/billing_portal/configurations", Object.values(s.portals));
      if (action) return Object.assign(get("portals", action), form);
      const made = { id: id("bpc"), object: "billing_portal.configuration", active: true, is_default: false, livemode: false, ...form };
      return s.portals[made.id] = made;
    }
    if (kind === "billing_portal" && name === "sessions") {
      get("customers", form.customer);
      return { id: id("bps"), object: "billing_portal.session", customer: form.customer, configuration: form.configuration, locale: form.locale,
        return_url: form.return_url, url: "https://billing.stripe.com/p/session?secret=test_fals" };
    }
    if (kind === "webhook_endpoints") {
      if (method === "GET") return list("/v1/webhook_endpoints", Object.values(s.webhooks).map(({ secret, ...rest }) => rest));
      if (method === "DELETE") { get("webhooks", name); delete s.webhooks[name]; return { id: name, object: "webhook_endpoint", deleted: true }; }
      const made = { id: id("we"), object: "webhook_endpoint", api_version: form.api_version || null, enabled_events: Object.values(form.enabled_events),
        livemode: false, metadata: {}, secret: `whsec_${randomBytes(16).toString("hex")}`, status: "enabled", url: form.url };
      return s.webhooks[made.id] = made;
    }
    if (kind === "customers") {
      if (name) return Object.assign(get("customers", name), form);
      const made = { id: id("cus"), object: "customer", email: form.email, livemode: false, metadata: form.metadata || {} };
      return s.customers[made.id] = made;
    }
    if (kind === "charges" || kind === "disputes") return get(kind, name);
    if (kind === "checkout") {
      if (method === "GET" && action) return get("sessions", action);
      if (method === "GET") {
        const open = Object.values(s.sessions).filter((x) => (!form.customer || x.customer === form.customer) && (!form.status || x.status === form.status));
        return list("/v1/checkout/sessions", open.reverse());
      }
      if (path[3] === "expire") {
        const session = get("sessions", action);
        if (session.status !== "open") fail(400, { message: "Only Checkout Sessions with a status in [\"open\"] can be expired." });
        session.status = "expired";
        return session;
      }
      get("customers", form.customer);
      get("prices", form.line_items[0].price);
      const made = { id: `cs_test_${randomBytes(20).toString("hex")}`, object: "checkout.session", client_reference_id: form.client_reference_id,
        customer: form.customer, livemode: false, locale: form.locale, mode: form.mode, payment_method_collection: form.payment_method_collection,
        payment_status: "unpaid", status: "open", subscription: null, success_url: form.success_url, form };
      made.url = `https://checkout.stripe.com/c/pay/${made.id}`;
      return s.sessions[made.id] = made;
    }
    if (kind === "subscriptions") {
      if (method === "GET" && !name) {
        if (!s.customers[form.customer]) fail(400, { code: "resource_missing", param: "customer" });
        return list("/v1/subscriptions", Object.values(s.subscriptions).filter((x) => x.customer === form.customer && (form.status === "all" || x.status !== "canceled")).reverse());
      }
      const sub = get("subscriptions", name);
      if (method === "GET") return sub;
      if (sub.status === "canceled") fail(404, { code: "resource_missing" });
      if (method === "DELETE") return s.end(sub);
      if ("cancel_at_period_end" in form) sub.cancel_at_period_end = form.cancel_at_period_end === "true";
      if ("cancel_at" in form) sub.cancel_at = form.cancel_at === "" ? null : Number(form.cancel_at);
      return sub;
    }
    if (kind === "invoices") return list("/v1/invoices", Object.values(s.invoices).filter((x) => x.subscription === form.subscription && x.status === form.status).reverse());
    if (kind === "invoice_payments") return list("/v1/invoice_payments", s.payments.filter((p) => p.invoice === form.invoice));
    if (kind === "refunds") {
      if (s.refunds.some((r) => r.payment_intent === form.payment_intent)) fail(400, { code: "charge_already_refunded" });
      const made = { id: id("re"), object: "refund", payment_intent: form.payment_intent, reason: form.reason, status: "succeeded" };
      s.refunds.push(made);
      return made;
    }
    return fail(404, { message: "Unrecognized request URL" });
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const url = new URL(req.url, "http://stripe");
      const path = url.pathname.split("/").slice(2);
      const form = parseForm(req.method === "POST" ? Buffer.concat(chunks).toString() : url.search);
      const idem = req.headers["idempotency-key"];
      s.requests.push({ method: req.method, path: path.join("/"), form, version: req.headers["stripe-version"], idem });
      if (s.delay) await new Promise((r) => setTimeout(r, s.delay));
      if (s.before) await s.before(req.method, path.join("/")); // ce se întâmplă între timp, în altă filă
      const send = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      if (s.down) return send(503, { error: { type: "api_error", message: "down" } });
      if (req.headers.authorization !== `Bearer ${s.key}`) return send(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided" } });
      const same = JSON.stringify([req.url, form]);
      if (idem && s.replies[idem]) {
        return s.replies[idem].same === same ? send(...s.replies[idem].reply) : send(400, { error: { type: "idempotency_error" } });
      }
      let reply;
      try { reply = [200, structuredClone(handle(req.method, path, form))]; } catch (e) { if (!e.code) throw e; reply = [e.code, e.body]; }
      if (idem && reply[0] < 400) s.replies[idem] = { same, reply };
      return send(...reply);
    });
  });
  s.url = `http://127.0.0.1:${await listen(server)}`;
  s.close = () => { server.closeAllConnections(); server.close(); };

  // ---------- ce se întâmplă la Stripe, nu pe site ----------

  s.end = (sub) => Object.assign(sub, { status: "canceled", canceled_at: now(), ended_at: now() });

  // Clientul termină pagina de plată: abonament nou, cu sau fără probă.
  s.complete = (session) => {
    const f = session.form;
    const trial = Number(f.subscription_data.trial_period_days || 0);
    const start = now(), end = start + (trial || 30) * DAY;
    const sub = { id: id("sub"), object: "subscription", cancel_at: null, cancel_at_period_end: false, canceled_at: null, created: start, currency: "ron",
      customer: session.customer, default_payment_method: f.payment_method_collection === "always" ? id("pm") : null, ended_at: null,
      items: { object: "list", data: [{ id: id("si"), object: "subscription_item", current_period_start: start, current_period_end: end, price: s.prices[f.line_items[0].price] }] },
      livemode: false, metadata: f.subscription_data.metadata, status: trial ? "trialing" : "active", trial_start: trial ? start : null, trial_end: trial ? end : null };
    s.subscriptions[sub.id] = sub;
    Object.assign(session, { status: "complete", payment_status: trial ? "no_payment_required" : "paid", subscription: sub.id });
    s.invoice(sub, trial ? 0 : 999);
    return sub;
  };

  s.invoice = (sub, amount) => {
    const invoice = { id: id("in"), object: "invoice", amount_paid: amount, customer: sub.customer, status: "paid", subscription: sub.id };
    s.invoices[invoice.id] = invoice;
    if (amount) s.payments.push({ id: id("inpay"), object: "invoice_payment", amount_paid: amount, invoice: invoice.id, status: "paid", payment: { type: "payment_intent", payment_intent: id("pi") } });
    return invoice;
  };

  // Proba s-a încheiat: prima plată reușește sau nu.
  s.renew = (sub, paid = true) => {
    const start = now() - 60;
    Object.assign(sub.items.data[0], { current_period_start: start, current_period_end: start + 30 * DAY });
    sub.trial_end = sub.trial_end && start;
    sub.status = paid ? "active" : "past_due";
    if (paid) s.invoice(sub, 999);
  };

  s.event = (type, object, more = {}) => ({ id: id("evt"), object: "event", api_version: VERSION, created: now(), livemode: false, type, data: { object }, ...more });
  s.sign = (body, { secret, t = now(), extra = "" } = {}) =>
    `t=${t},${extra}v1=${createHmac("sha256", secret ?? Object.values(s.webhooks)[0].secret).update(`${t}.${body}`).digest("hex")},v0=nimic`;
  return s;
}

// ---------- serverul de mail ----------

export async function fakeSmtp() {
  const m = { mails: [], refuse: false, onMail: null };
  const server = net.createServer((socket) => {
    let text = "", data = false, login = 0;
    const say = (line) => socket.write(`${line}\r\n`);
    socket.on("error", () => {});
    say("220 mail fals");
    socket.on("data", (chunk) => {
      text += chunk;
      for (;;) {
        if (data) {
          const end = text.indexOf("\r\n.\r\n");
          if (end < 0) return;
          m.mails.push(readMail(text.slice(0, end)));
          if (m.onMail) m.onMail(m.mails.at(-1));
          text = text.slice(end + 5);
          data = false;
          say("250 primit");
          continue;
        }
        const end = text.indexOf("\r\n");
        if (end < 0) return;
        const line = text.slice(0, end);
        text = text.slice(end + 2);
        if (login) { login = login === 1 ? 2 : 0; say(login ? "334 UGFzc3dvcmQ6" : "235 bine"); }
        else if (/^EHLO/.test(line)) { socket.write("250-mail fals\r\n250 AUTH LOGIN\r\n"); }
        else if (line === "AUTH LOGIN") { login = 1; say("334 VXNlcm5hbWU6"); }
        else if (/^RCPT/.test(line) && m.refuse) say("451 mai târziu");
        else if (line === "DATA") { data = true; say("354 spune"); }
        else if (line === "QUIT") { say("221 pa"); socket.end(); return; }
        else say("250 bine");
      }
    });
  });
  m.port = await listen(server);
  m.close = () => server.close();
  // așteaptă un mail (pleacă după răspunsul paginii)
  m.wait = async (to, subject) => {
    for (let i = 0; i < 100; i++) {
      const found = m.mails.findLast((x) => x.to === to && subject.test(x.subject));
      if (found) return found;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`niciun mail „${subject}” către ${to}; primite: ${m.mails.map((x) => `${x.to}: ${x.subject}`).join(" | ")}`);
  };
  return m;
}

function readMail(raw) {
  const [head] = raw.split("\r\n\r\n", 1);
  const parts = [...raw.matchAll(/Content-Type: text\/(plain|html)[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)];
  const text = Object.fromEntries(parts.map((p) => [p[1], Buffer.from(p[2], "base64").toString()]));
  const subject = Buffer.from(/^Subject: =\?UTF-8\?B\?(.+)\?=/m.exec(head)[1], "base64").toString();
  return { to: /^To: <(.+)>/m.exec(head)[1], subject, head, text: text.plain, html: text.html, code: /#(?:confirmare|parola-noua|email-nou|opreste-email)=([a-f0-9]{64})/.exec(text.plain)?.[1] };
}

// ---------- site-ul ----------

// O copie a lui build/site cu abonamentul pus. more: { images: true } păstrează imaginile și vocile (pentru teste în browser).
export function prepareSite(mode, base, { images = false, env = {} } = {}) {
  // într-un folder al lui: seiful conturilor se face lângă site
  const site = join(mkdtempSync(join(tmpdir(), "iamlio-cont-")), "site");
  mkdirSync(site);
  cpSync(join(ROOT, "build/site"), site, { recursive: true, filter: (path) => images || !/\.(mp3|webp)$/.test(path) });
  if (mode !== "oprit") {
    execFileSync("python3", [join(ROOT, "scripts/stories.py"), "abonament", site],
      { env: { ...process.env, ABONAMENT: mode, ABONAMENT_TEST: "1", SITE_URL: base, ...env }, stdio: ["ignore", "ignore", "inherit"] });
  }
  const salt = "sare";
  const hash = execFileSync("php", ["-r", `echo hash('sha256', '${salt}${ADMIN}');`]).toString();
  writeFileSync(join(site, "api/data/parola.json"), JSON.stringify({ salt, hash }));
  return site;
}

export function writeSecrets(site, secrets) {
  writeFileSync(join(site, "api/data/secrete.php"), `<?php\nreturn json_decode('${JSON.stringify(secrets)}', true);\n`);
}

export function freePort() {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

export async function startPhp(site, port, { args = [], env = {} } = {}) {
  // fără opcache: testele schimbă fișierul de secrete și îl vor citit pe loc
  const server = spawn("php", [...args, "-d", "opcache.enable=0", "-S", `127.0.0.1:${port}`, "-t", site, join(ROOT, "tests/e2e/ruter.php")],
    { stdio: "ignore", env: { ...process.env, PHP_CLI_SERVER_WORKERS: "6", ...env }, detached: true });
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/robots.txt`); await r.arrayBuffer(); if (r.ok) break; } catch { /* încă pornește */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  return { stop: () => { try { process.kill(-server.pid, "SIGKILL"); } catch { /* deja oprit */ } } };
}

// SQL direct în baza site-ului (SQLite sau MySQL), prin baza.php.
export function sql(site, text, values = []) {
  const out = execFileSync("php", ["-r", `require $argv[1] . '/api/conturi.php'; $v = json_decode($argv[3], true);
    echo json_encode(preg_match('/^\\s*SELECT/i', $argv[2]) ? randuri($argv[2], $v) : interogare($argv[2], $v)->rowCount());`, "--", site, text, JSON.stringify(values)]);
  return JSON.parse(out.toString());
}

// Fără să blocheze testul: Stripe-ul și mailul false răspund din același proces.
export async function runPhp(site, code) {
  return (await promisify(execFile)("php", ["-r", `require $argv[1] . '/api/intretinere.php'; ${code}`, "--", site])).stdout;
}

export const cleanup = (site) => {
  if (site && basename(dirname(site)).startsWith("iamlio-cont-")) rmSync(dirname(site), { recursive: true, force: true });
};

// Folderul cu baza SQLite, cheia și copiile (lângă site sau, dacă acolo nu se poate scrie, în api/data).
export const safeOf = (site) => [dirname(site), join(site, "api/data")].flatMap((dir) =>
  readdirSync(dir).filter((f) => f.startsWith(dir.endsWith("data") ? "seif-" : "iamlio-seif-")).map((f) => join(dir, f)))[0];

// Un vizitator cu cookie-urile lui.
export function visitor(base) {
  const jar = {};
  const v = { jar };
  v.fetch = async (path, options = {}) => {
    const headers = { ...(Object.keys(jar).length ? { Cookie: Object.entries(jar).map(([k, x]) => `${k}=${x}`).join("; ") } : {}), ...options.headers };
    const res = await fetch(`${base}/${path}`, { redirect: "manual", ...options, headers });
    const text = await res.text();
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      if (value === "" || value === "deleted") delete jar[name]; else jar[name] = value;
    }
    let data = null;
    try { data = JSON.parse(text); } catch { /* nu e JSON */ }
    return { status: res.status, headers: res.headers, text, data };
  };
  v.post = (path, body = {}, headers = {}) => v.fetch(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-Iamlio": "1", Origin: base, ...headers } });
  v.cont = (f, body) => (body === undefined ? v.fetch(`api/cont.php?f=${f}`) : v.post(`api/cont.php?f=${f}`, body));
  v.plan = (f, body = {}) => v.post(`api/abonament.php?f=${f}`, body);
  v.admin = (actiune, fields = {}) => v.fetch("api/admin.php", { method: "POST", body: new URLSearchParams({ actiune, ...fields }) });
  return v;
}
