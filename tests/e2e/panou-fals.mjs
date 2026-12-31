// Pentru testele panoului de administrare: secretele publicate, un telefon deja legat și un client care intră cu codul lui.
// Parola, codurile și cheia sunt inventate, doar pentru teste.
import { createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ADMIN = "parola-admin-de-test";
export const ACTIVATION = "cod-activare-de-test";
export const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
export const RESERVE = Array.from({ length: 10 }, (_, i) => `TEST-REZE-RVA${"ABCDEFGHIJ"[i]}`);
export const sites = {}; // adresa → folderul site-ului
const HEAD = "<?php exit; ?>\n";
const data = (site, name) => join(site, "api/data", name);

function fingerprint(text, id) {
  const salt = randomBytes(8).toString("hex");
  return { alg: "pbkdf2-sha256", iter: 100000, salt, hash: pbkdf2Sync(text, salt, 100000, 32, "sha256").toString("hex"), id };
}

// Ce pune publicarea în api/data/parola.json. Telefonul se leagă abia la prima intrare cu freshCode.
export function adminAccess(site, { password = ADMIN, activation = ACTIVATION, email = "", id = "activare-1" } = {}) {
  writeFileSync(data(site, "parola.json"), JSON.stringify({ ...(password ? fingerprint(password, "parola-1") : {}),
    ...(activation ? { activare: fingerprint(activation.replace(/[\s-]/g, "").toLowerCase(), id) } : {}), ...(email ? { email } : {}) }));
}

function bindPhone(site) {
  const { id } = JSON.parse(readFileSync(data(site, "parola.json"), "utf-8")).activare;
  if (!existsSync(data(site, "cheie.txt"))) writeFileSync(data(site, "cheie.txt"), randomBytes(32).toString("hex"));
  const key = readFileSync(data(site, "cheie.txt"), "utf-8").trim();
  writePhone(site, { secret: SECRET, legat: 1, activare: id, ultimul: 0,
    coduri: RESERVE.map((c) => createHmac("sha256", key).update(`cod-de-rezerva|${c.replace(/-/g, "")}`).digest("hex")) });
}

export const readPhone = (site) => JSON.parse(readFileSync(data(site, "admin-pas2.php"), "utf-8").slice(HEAD.length));
export const writePhone = (site, phone) => writeFileSync(data(site, "admin-pas2.php"), HEAD + JSON.stringify(phone));

export function totp(secret, step = Math.floor(Date.now() / 30000)) {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(counter).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

// Codul de acum, bun din nou: testele nu pot aștepta 30 de secunde între două intrări.
export function freshCode(site) {
  if (!existsSync(data(site, "admin-pas2.php"))) bindPhone(site);
  writePhone(site, { ...readPhone(site), ultimul: 0 });
  return totp(readPhone(site).secret);
}

const GRAVE = ["telefon-nou", "coduri-noi", "retragere-returneaza", "retragere-inchide", "user-sterge"];

// v.admin("intrare") intră în panou; celelalte acțiuni primesc singure semnul sesiunii și, la cele grave, parola și codul.
export function adminClient(v, base) {
  return async (action, fields = {}) => {
    if (action === "intrare") {
      const r = await v.post("api/admin.php?f=intrare", { parola: ADMIN, ...fields, cod: fields.cod ?? freshCode(sites[base]) });
      if (r.data?.semn) v.sign = r.data.semn;
      return r;
    }
    const again = GRAVE.includes(action) ? { parola: ADMIN, cod: fields.cod || freshCode(sites[base]) } : {};
    return v.post(`api/admin.php?f=${action}`, { ...again, ...fields }, { "X-Semn": v.sign || "" });
  };
}

// Ziua din România, acum n zile.
export function dayBack(n) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Date inventate, dar plauzibile, pentru 70 de zile: aceleași la fiecare rulare.
export function sampleData(site) {
  let seed = 7;
  const rnd = (min, max) => { seed = (seed * 16807) % 2147483647; return min + Math.floor(seed / 2147483647 * (max - min + 1)); };
  const read = (path) => JSON.parse(readFileSync(join(site, path), "utf-8"));
  const { stories } = read("stories/index.json"), { jocuri } = read("assets/jocuri/index.json"), { lectii } = read("assets/lectii/index.json");
  const visits = {}, reads = {}, votes = {};
  mkdirSync(data(site, "masurare"), { recursive: true });
  for (let n = 69; n >= 0; n--) {
    const day = dayBack(n), weekend = [0, 6].includes(new Date(day).getUTCDay()), people = Math.round((130 - n) * (weekend ? 0.9 : 0.6) + rnd(0, 18)) * (n ? 1 : 0.5) | 0;
    visits[day] = { vizitatori: people, afisari: { acasa: people, povesti: people * 0.6 | 0, poveste: people * 1.1 | 0, jocuri: people * 0.8 | 0, invata: people * 0.5 | 0, prezentare: people * 0.2 | 0, altele: 2 } };
    reads[day] = Object.fromEntries(stories.slice(0, 14).map((s, i) => [s.id, rnd(0, Math.max(1, 12 - i))]));
    if (n > 40) continue; // măsurarea nouă a început mai târziu
    const hist = (length, best) => Array.from({ length }, (_, i) => Math.max(0, rnd(0, 9) - 3 * Math.abs(i - best)));
    const hours = {};
    for (let hour = 7; hour < 23; hour++) hours[hour] = rnd(0, hour > 17 && hour < 22 ? 40 : weekend ? 22 : 9);
    writeFileSync(data(site, `masurare/zi-${day}.json`), JSON.stringify({
      i: { direct: people * 0.4 | 0, google: people * 0.3 | 0, retele: people * 0.12 | 0, ai: rnd(0, 6), "alt-site": 3, cautare: rnd(0, 1) }, t: { "gradinita-exemplu.ro": 2, "blog.exemplu.ro": 1 },
      d: { telefon: people * 0.6 | 0, tableta: people * 0.25 | 0, calculator: people * 0.15 | 0 }, o: hours,
      a: Object.fromEntries([...jocuri.slice(0, 12).flatMap((g) => [1, 2, 3].map((l) => [`${g.id}-${l}`, l])), ...lectii.slice(0, 20).map((l, i) => [`lectie-${l.id}`, i % 3 + 1])]
        .map(([id, hard]) => { const start = rnd(0, 7 - hard), done = Math.max(0, start - rnd(0, hard)); return [id, [start, done, done * hard, done, done * rnd(80, 300)]]; })),
      p: Object.fromEntries(stories.slice(0, 14).map((s) => { let left = reads[day][s.id]; return [s.id, Array.from({ length: s.pages + 2 }, (_, i) => (left = Math.max(0, left - (i === 4 ? rnd(0, 3) : rnd(0, 9) > 8 ? 1 : 0))))]; })),
      v: Object.fromEntries(["acasa", "povesti", "poveste", "jocuri", "invata"].flatMap((p) => ["telefon", "tableta", "calculator"].map((d, i) => [`${p}|${d}`, { l: hist(11, p === "jocuri" ? 6 - i : 3 - i), i: hist(10, 2 + (p === "jocuri") * 4 - i), c: hist(10, 1) }]))) }));
  }
  stories.slice(0, 12).forEach((s) => { votes[s.id] = { 1: rnd(0, 3), 2: rnd(1, 9), 3: rnd(4, 40) }; });
  const total = Object.values(reads).reduce((all, d) => { Object.entries(d).forEach(([id, n]) => { all[id] = (all[id] || 0) + n; }); return all; }, {});
  const write = (name, value) => writeFileSync(data(site, name), JSON.stringify(value));
  write("vizite.json", { zile: visits, azi: dayBack(0) });
  write("citiri.json", { citiri: total, zile: reads, recente: {}, ore: {} });
  write("pareri.json", { totaluri: votes, recente: {} });
  const now = new Date().toISOString();
  write("erori.json", { zi: dayBack(0), azi: 3, grupuri: {
    a: { tip: "js", mesaj: '<img src=x onerror="window.spart=1"> eroare de test', sursa: "assets/js/joaca.js", linie: 120, numar: 4, prima: now, ultima: now, pagini: ["/jocuri/", "javascript:alert(1)"], browsere: { "Safari · telefon": 3, "Chrome · tabletă": 1 } },
    b: { tip: "imagine", mesaj: "nu s-a încărcat assets/img/lume/lio.webp", sursa: "", linie: 0, numar: 1, prima: now, ultima: now, pagini: ["/"], browsere: { "Samsung · telefon": 1 } } } });
  const info = read("api/data/admin-info.json");
  const resource = (id, folosit, limita, resetare, more = {}) => ({ id, nume: `Resursa ${id}`, folosit, limita, unitate: "caractere", resetare, nota: `nota ${id}`, estimat: false, ...more });
  info.consum = { actualizat: now, resurse: [resource("voce", 200000, 800000, "2099-01-01T00:00:00+00:00"), resource("cloudflare", 19, 20, "2001-01-01T00:00:00+00:00", { unitate: "imagini", estimat: true }),
    resource("openai", 95, 100, "2099-01-01T00:00:00+00:00", { unitate: "lei" }), resource("pollinations", 0.002, null, null, { unitate: "pollen" })] };
  info.disponibilitate = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [dayBack(14 - i), [i === 6 ? 7 : 8, 8]]));
  info.verificare = [{ id: "poveste-de-verificat", title: "O poveste de verificat" }];
  info.personal = [{ id: "ana-k7p2qx", title: "Ana și dragonul", for: "Ana", approved: false }];
  write("admin-info.json", info);
}
