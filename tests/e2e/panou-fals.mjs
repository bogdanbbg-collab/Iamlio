// Pentru testele panoului de administrare: secretele publicate, un telefon deja legat și un client care intră cu codul lui.
// Parola, codurile și cheia sunt inventate, doar pentru teste.
import { createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

const GRAVE = ["telefon-nou", "coduri-noi", "retragere-returneaza", "user-sterge"];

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
