// Serverul fals al conturilor, după planificare/conturi/SPEC.md (secțiunile 3 și 5): ține totul în memorie și nu trimite mailuri.
// Fișierele vin întâi din `folder` (paginile pregătite de scripts/interfata.py), apoi din build/site.
import { createServer } from "node:http";
import { cpSync, mkdirSync, readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, extname } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".mp3": "audio/mpeg", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml" };

// Paginile unui mod, fără imagini, voci și povești (acelea se servesc din site-ul deja pregătit).
export function prepare(root, folder, mode) {
  const site = join(root, "build/site");
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(site)) if (/\.(html|txt|xml)$/.test(name)) cpSync(join(site, name), join(folder, name));
  for (const name of ["povesti", "jocuri", "invata", "metoda", "p", "assets/js", "assets/css", "assets/jocuri", "assets/lectii"]) {
    cpSync(join(site, name), join(folder, name), { recursive: true, filter: (f) => !f.endsWith(".jpg") });
  }
  mkdirSync(join(folder, "stories"), { recursive: true });
  cpSync(join(site, "stories/index.json"), join(folder, "stories/index.json"));
  execFileSync("python3", [join(root, "scripts/interfata.py"), folder, mode], { env: { ...process.env, ABONAMENT_TEST: "1" }, stdio: "pipe" });
}

const EMPTY = () => ({ v: 1, progres: { v: 1, a: {} }, unitati: [], favorite: {}, pagini: {} });
const NEWER = (a, b) => { // [valoare, timp]: câștigă ultima schimbare
  const out = { ...a };
  for (const [id, y] of Object.entries(b || {})) if (!out[id] || y[1] > out[id][1] || (y[1] === out[id][1] && y[0] > out[id][0])) out[id] = y;
  return out;
};

export function merge(a, b) {
  const out = EMPTY();
  const x = a.progres.a, y = (b.progres || { a: {} }).a;
  for (const id of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const p = x[id] || {}, q = y[id] || {};
    const e = out.progres.a[id] = { s: Math.max(p.s || 0, q.s || 0) };
    if (p.n || q.n) e.n = Math.max(p.n || 0, q.n || 0);
    if (p.p || q.p) e.p = [p.p, q.p].filter(Boolean).sort()[0];
    if (p.u || q.u) e.u = [p.u, q.u].filter(Boolean).sort().pop();
  }
  out.unitati = [...new Set([...a.unitati, ...(b.unitati || [])])].sort();
  out.favorite = NEWER(a.favorite, b.favorite);
  out.pagini = NEWER(a.pagini, b.pagini);
  return out;
}

export async function start(folder, site, { cookie = "iamlio_sesiune" } = {}) {
  const config = JSON.parse(readFileSync(join(folder, "assets/cont.json"), "utf-8"));
  const free = config.gratuit;
  const s = { conturi: {}, sesiuni: {}, cereri: [], coduri: {}, pana: null, retrageri: [], config };
  const DAY = 86400;
  const now = () => Math.floor(Date.now() / 1000);

  s.cont = (email, more = {}) => (s.conturi[email] = { id: "c" + (Object.keys(s.conturi).length + 1), email, parola: "parola-buna-1", confirmat: true,
    abonament: { stare: "fara", pana_la: null, se_reinnoieste: false, proba_disponibila: true, facturi: false, platit: false, retragere_pana: null }, versiune: 0, date: EMPTY(), ...more });
  s.abonament = (email, stare, days = 5, more = {}) => {
    s.conturi[email].abonament = { stare, pana_la: now() + days * DAY, se_reinnoieste: !["anulat", "expirat"].includes(stare), proba_disponibila: false,
      facturi: true, platit: stare === "activ", retragere_pana: stare === "expirat" ? null : new Date(Date.now() + 9 * DAY * 1000).toISOString(), ...more };
  };
  s.sesiune = (email) => { const code = "s" + Math.random().toString(36).slice(2); s.sesiuni[code] = email; return code; };
  s.cookie = cookie;

  const full = (a) => !!a && (["proba", "activ", "plata-esuata"].includes(a.abonament.stare) || (a.abonament.stare === "anulat" && a.abonament.pana_la > now()));

  function api(file, f, body, me, setCookie) {
    const bad = (status, eroare, mesaj, camp) => [status, { eroare, mesaj, camp }];
    const enter = (email) => { const code = s.sesiune(email); setCookie(code); return [200, { ok: true }]; };
    const mine = () => me || null;
    if (file === "cont") {
      if (f === "stare") {
        return [200, me ? { autentificat: true, cont: me.id, email: me.email, confirmat: true, acces: full(me) ? "tot" : "gratuit", abonament: me.abonament, progres_versiune: me.versiune }
          : { autentificat: false, email: null, confirmat: false, acces: "gratuit", abonament: { stare: "fara", pana_la: null, se_reinnoieste: false, proba_disponibila: true }, progres_versiune: 0 }];
      }
      if (f === "inregistrare") {
        if (body.parola || body.progres) return bad(400, "date-gresite", "Doar emailul și termenii.");
        if (!body.termeni) return bad(400, "termeni", "Bifează acordul.", "termeni");
        if (!s.conturi[body.email]) { s.cont(body.email, { parola: null, confirmat: false }); s.coduri["cod-" + body.email.split("@")[0]] = ["confirmare", body.email]; }
        return [200, { ok: true }];
      }
      if (f === "retrimite" || f === "parola-uitata") { // un cont gata primește „ai deja cont”, nu un cod de confirmare
        const known = s.conturi[body.email];
        if (known && (f !== "retrimite" || !known.confirmat)) s.coduri["alt-cod"] = [f === "retrimite" ? "confirmare" : "resetare", body.email];
        return [200, { ok: true }];
      }
      if (f === "cod-despre") { // al cui cont e codul, fără să-l folosească; s.faraDespre: un server care nu știe încă
        const found = s.coduri[body.cod];
        if (s.faraDespre) return bad(404, "necunoscut", "Nu există așa ceva.");
        return found ? [200, { email_mascat: found[1].replace(/^(.).*@(.).*\./, "$1•••@$2•••."), scop: found[0] === "resetare" ? "parola-noua" : found[0],
          ...(found[0] === "email-nou" ? { email_nou_mascat: "z•••@e•••.ro" } : {}) }] : bad(400, "cod-gresit", "Linkul a expirat sau a fost deja folosit.");
      }
      if (f === "confirmare" || f === "parola-noua") {
        const found = s.coduri[body.cod];
        if (!found || (f === "parola-noua") !== (found[0] === "resetare")) return bad(400, "cod-gresit", "Linkul a expirat sau a fost deja folosit.");
        if (found[0] === "confirmare" && body.parola === "parola12345") return bad(400, "parola-slaba", "Parola asta e folosită de prea mulți. Alege alta.", "parola");
        if (found[0] === "confirmare" && (body.parola || "").length < 10) return bad(400, "parola-slaba", "Parola are nevoie de cel puțin 10 caractere.", "parola");
        delete s.coduri[body.cod];
        if (found[0] === "email-nou") return [200, { ok: true }]; // fără sesiune
        if (f === "parola-noua") {
          s.conturi[found[1]].parola = body.parola;
          for (const [code, email] of Object.entries(s.sesiuni)) if (email === found[1]) delete s.sesiuni[code];
          return [200, { ok: true }];
        }
        Object.assign(s.conturi[found[1]], { confirmat: true, parola: body.parola });
        return enter(found[1]);
      }
      if (f === "opreste-email") {
        if (!s.coduri[body.cod] || s.coduri[body.cod][0] !== "opreste-email") return bad(400, "cod-gresit", "Linkul a expirat sau a fost deja folosit.");
        delete s.coduri[body.cod];
        return [200, { ok: true }];
      }
      if (f === "intrare") {
        const a = s.conturi[body.email];
        if (!a || a.parola !== body.parola) return bad(401, "gresit", "Emailul sau parola nu se potrivesc.");
        return enter(body.email);
      }
      if (!mine()) return bad(401, "neautentificat", "Intră în cont.");
      if (f === "iesire" || f === "iesire-peste-tot") { for (const [c, e] of Object.entries(s.sesiuni)) if (e === me.email && (f !== "iesire" || c === me.sesiune)) delete s.sesiuni[c]; return [200, { ok: true }]; }
      if (f === "progres") { if (body && body.cont !== me.id) return bad(409, "alt-cont", "E deschis alt cont."); if (body) { me.date = merge(me.date, body.date); me.versiune++; } return [200, { versiune: me.versiune, date: me.date }]; }
      if (f === "date") return [200, { email: me.email, progres: me.date }];
      if (["schimba-parola", "schimba-email", "sterge"].includes(f)) {
        if ((body.veche || body.parola) !== me.parola) return bad(403, "parola-gresita", "Parola nu e bună.", f === "schimba-parola" ? "veche" : "parola");
        if (f === "schimba-parola") me.parola = body.noua;
        if (f === "sterge" && body.retragere) {
          if (!body.nume) return bad(400, "nume", "Scrie numele tău.", "nume");
          s.retrageri.push({ nume: body.nume, email: me.email });
        }
        if (f === "sterge") { delete s.conturi[me.email]; for (const [c, e] of Object.entries(s.sesiuni)) if (e === me.email) delete s.sesiuni[c]; }
        return [200, { ok: true, ...(body.retragere ? { numar: "A1B2C3D4", primit: new Date().toISOString() } : {}) }];
      }
    }
    if (file === "abonament") {
      if (f === "retragere") { s.retrageri.push(body); return [200, { ok: true, numar: "A1B2C3D4", primit: new Date().toISOString(), oprit: !!me }]; }
      if (!mine()) return bad(401, "neautentificat", "Intră în cont.");
      if (f === "porneste") return [200, { adresa: "https://checkout.stripe.com/c/pay/cs_test_1" }];
      if (f === "portal") return [200, { adresa: "https://billing.stripe.com/p/session/1" }];
      if (f === "anuleaza") { Object.assign(me.abonament, { se_reinnoieste: false }); return [200, { ok: true }]; }
      if (f === "reia") { Object.assign(me.abonament, { se_reinnoieste: true }); return [200, { ok: true }]; }
    }
    return [404, { eroare: "necunoscut" }];
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith("/")) path += "index.html";
    let raw = "";
    for await (const part of req) raw += part;
    const code = (new RegExp(`${cookie}=([^;]+)`).exec(req.headers.cookie || "") || [])[1];
    const me = code && s.sesiuni[code] ? Object.assign(s.conturi[s.sesiuni[code]] || {}, { sesiune: code }) : null;
    const send = (status, body, headers = {}) => { res.writeHead(status, { "Cache-Control": "no-store", ...headers }); res.end(body); };
    const json = (status, body, headers) => send(status, JSON.stringify(body), { "Content-Type": "application/json", ...headers });

    const asked = /^\/api\/(cont|abonament)\.php$/.exec(path);
    if (asked) {
      const f = url.searchParams.get("f");
      s.cereri.push({ f, metoda: req.method, corp: raw ? JSON.parse(raw) : null });
      if (s.pana && s.pana(f)) return json(503, {});
      if (s.atarna && s.atarna(f)) await new Promise((r) => setTimeout(r, s.atarna(f))); // un server care răspunde foarte târziu
      if (req.method === "POST" && (req.headers["x-iamlio"] !== "1" || !/^application\/json/.test(req.headers["content-type"]))) return json(403, { eroare: "origine" });
      const headers = {};
      const [status, body] = api(asked[1], f, raw ? JSON.parse(raw) : null, me, (c) => { headers["Set-Cookie"] = `${cookie}=${c}; Path=/; HttpOnly; SameSite=Lax`; });
      return json(status, body, headers);
    }
    if (path.startsWith("/api/")) return json(200, { citiri: {} });

    const file = [join(folder, path), join(site, path)].find((f) => existsSync(f) && statSync(f).isFile());
    if (!file) return send(404, "nu e");
    const story = /^\/stories\/([a-z0-9-]+)\/story\.json$/.exec(path);
    if (story && s.pana && code && !free.povesti.includes(story[1])) return json(503, { eroare: "indisponibil" }); // ca api/continut.php
    if (story && !full(me) && !free.povesti.includes(story[1])) return json(402, { incuiat: true });
    if (!full(me) && /^\/assets\/jocuri\/(?!index)[a-z-]+\.json$/.test(path)) {
      const data = JSON.parse(readFileSync(file, "utf-8"));
      return json(200, { ...data, jocuri: data.jocuri.filter((g) => free.jocuri.includes(g.id)) });
    }
    if (!full(me) && /^\/assets\/lectii\/[a-z]+-\d-\d\.json$/.test(path)) {
      const data = JSON.parse(readFileSync(file, "utf-8"));
      return json(200, { ...data, lectii: data.lectii.filter((l) => free.lectii.includes(l.id)), ...(data.recapitulari ? { recapitulari: [] } : {}) });
    }
    send(200, readFileSync(file), { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  s.adresa = `http://127.0.0.1:${server.address().port}`;
  s.opreste = () => { server.closeAllConnections(); server.close(); };
  return s;
}
