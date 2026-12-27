// Imaginile „oficiale” ale site-ului, făcute din Lio 3D (public/assets/img/lume/lio.webp):
// - public/assets/img/og-image.jpg (1200×630): apare când cineva trimite un link spre iamlio.ro;
// - public/assets/img/og-silabe.jpg: același lucru pentru pagina /metoda/silabe/;
// - iconițele aplicației: public/assets/img/icon-180/192/512.png, icon-maskable-512.png, public/favicon.png și favicon.ico.
// Rulare, după ce se schimbă lio.webp: node scripts/og_image.mjs (?v= din pagini se pune singur la publicare)
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(ROOT, "package.json"));
const { chromium } = require("playwright");

const IMG = join(ROOT, "public/assets/img");
const webp = (name) => `data:image/webp;base64,${readFileSync(join(IMG, "lume", `${name}.webp`)).toString("base64")}`;
const font = (name) => `data:font/woff2;base64,${readFileSync(join(ROOT, "public/assets/fonts", name)).toString("base64")}`;
const M = "#7A3305";
const og = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: "Baloo 2"; src: url(${font("baloo2-latin.woff2")}) format("woff2"); font-weight: 400 800; }
@font-face { font-family: "Baloo 2"; src: url(${font("baloo2-latin-ext.woff2")}) format("woff2"); font-weight: 400 800;
  unicode-range: U+0100-024F, U+0259, U+1E00-1EFF, U+2020, U+20A0-20AB, U+20AD-20CF, U+2113, U+2C60-2C7F, U+A720-A7FF; }
body { position: relative; margin: 0; width: 1200px; height: 630px; overflow: hidden; font-family: "Baloo 2", sans-serif;
  background: radial-gradient(circle at 10% 0, rgba(255, 236, 160, .8), transparent 45%), url(${webp("pajiste-scena")}) 50% 72% / cover; }
img { position: absolute; bottom: 34px; filter: drop-shadow(0 12px 12px rgba(40, 50, 0, .4)); }
.lio { left: 62px; height: 548px; } .mia { left: 520px; height: 190px; } .hopi { right: 60px; height: 170px; } .pufi { right: 54px; top: 26px; bottom: auto; height: 118px; }
div { position: absolute; left: 500px; right: 40px; top: 150px; text-align: center; }
h1 { margin: 0; font-size: 108px; line-height: 1; font-weight: 800; color: #fff; white-space: nowrap; -webkit-text-stroke: 16px ${M}; paint-order: stroke fill; filter: drop-shadow(0 8px 0 ${M}) drop-shadow(0 10px 10px rgba(60, 25, 0, .4)); }
h1 span { color: #FFDD57; }
p { display: inline-block; margin: 26px 0 0; padding: 8px 30px; border-radius: 99px; background: #fff; color: #2B2D42; font-size: 36px; white-space: nowrap; line-height: 1.25; font-weight: 700; box-shadow: 0 8px 20px rgba(60, 40, 0, .25); }
</style></head><body><img class="pufi" src="${webp("pufi")}"><img class="lio" src="${webp("lio")}"><img class="mia" src="${webp("mia")}"><img class="hopi" src="${webp("hopi")}">
<div><h1>Lumea lui <span>Lio</span></h1><p>Povești, jocuri și lecții pentru copii</p></div></body></html>`;

const paw = '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="16.4" rx="6.2" ry="5.2"/><ellipse cx="4.2" cy="11.2" rx="2.4" ry="3.1"/>' +
  '<ellipse cx="9" cy="5.8" rx="2.5" ry="3.4"/><ellipse cx="15" cy="5.8" rx="2.5" ry="3.4"/><ellipse cx="19.8" cy="11.2" rx="2.4" ry="3.1"/></svg>';
const silabe = og.replace(/<\/style>[\s\S]*/, `
.bate { left: 70px; height: 560px; bottom: 26px; }
h1 { font-size: 104px; }
p { font-size: 38px; }
.urme { position: static; display: flex; justify-content: center; gap: 120px; margin-top: 26px; }
.urme span { display: grid; justify-items: center; width: 150px; color: #fff; font-size: 74px; font-weight: 800; line-height: 1; -webkit-text-stroke: 12px ${M}; paint-order: stroke fill; }
.urme svg { width: 104px; fill: #C9560F; filter: drop-shadow(0 0 0 #fff) drop-shadow(0 5px 5px rgba(60, 25, 0, .4)); }
</style></head><body><img class="bate" src="${webp("lio-bate-2")}">
<div style="top:84px"><h1>Bat din <span>labe!</span></h1><p>Cum înveți copilul silabele</p><div class="urme"><span>${paw}ca</span><span>${paw}să</span></div></div></body></html>`);

// capul lui Lio pe un fundal cald, plin; k = cât din lățimea iconiței ocupă coama
const icon = (size, k, round) => {
  const scale = size * k / 418; // în lio.webp (426×633), coama are 418 px lățime, cu centrul la (212, 180)
  return `<!doctype html><style>body { margin: 0; } div { position: relative; overflow: hidden; width: ${size}px; height: ${size}px; ${round ? "border-radius: 50%;" : ""}
  background: radial-gradient(circle at 50% 38%, #FFF0C2, #FFC65A 72%, #F5A63A); }
  img { position: absolute; width: ${426 * scale}px; left: ${size / 2 - 212 * scale}px; top: ${size * .52 - 180 * scale}px; }</style><div><img src="${webp("lio")}"></div>`;
};

const browser = await chromium.launch();
async function draw(html, width, height, transparent, type = "png") {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  const png = await page.screenshot({ omitBackground: Boolean(transparent), type, ...(type === "jpeg" ? { quality: 88 } : {}) });
  await page.close();
  return png;
}
writeFileSync(join(IMG, "og-image.jpg"), await draw(og, 1200, 630, false, "jpeg"));
writeFileSync(join(IMG, "og-silabe.jpg"), await draw(silabe, 1200, 630, false, "jpeg"));
for (const size of [180, 192, 512]) writeFileSync(join(IMG, `icon-${size}.png`), await draw(icon(size, .86), size, size));
writeFileSync(join(IMG, "icon-maskable-512.png"), await draw(icon(512, .68), 512, 512));
writeFileSync(join(ROOT, "public/favicon.png"), await draw(icon(96, 1, true), 96, 96, true));
// favicon.ico (pentru browserele care îl cer singure): un PNG de 48 px într-un antet ICO
const small = await draw(icon(48, 1, true), 48, 48, true);
const head = Buffer.alloc(22);
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head.writeUInt8(48, 6); head.writeUInt8(48, 7);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(small.length, 14); head.writeUInt32LE(22, 18);
writeFileSync(join(ROOT, "public/favicon.ico"), Buffer.concat([head, small]));
await browser.close();
console.log("og-image.jpg, og-silabe.jpg, icon-*.png, favicon.png, favicon.ico");
