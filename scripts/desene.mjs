// Iconițe și desene făcute de noi, pentru ce nu există în Fluent Emoji: formele simple (plate, ca un cerc să nu pară minge)
// și lucrurile din lecții („@prosop”). Rulare: node scripts/desene.mjs <folder> (PNG 256×256); apoi webp în img/iconite și img/lume.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const COLORS = { red: ["#FF6B6B", "#E0303F", "#A81D2E"], blue: ["#5CB3FF", "#1F7FE8", "#0F55AD"], yellow: ["#FFE46B", "#FFC91F", "#D99A00"], orange: ["#FFB45C", "#FF8A1F", "#CC5F00"],
  purple: ["#C08CFF", "#8E4DE8", "#5F27B0"], green: ["#7FE08A", "#2FB457", "#1A7C3A"], brown: ["#B98A66", "#8A5A38", "#5C3820"], black: ["#5A5F6E", "#2E3140", "#14161F"], white: ["#FFFFFF", "#EEF1F6", "#B9C0CE"] };
const SHAPES = { circle: '<circle cx="128" cy="Y" r="108"/>', square: '<rect x="24" y="T" width="208" height="208" rx="26"/>', triangle: '<path d="M128 A L236 B L20 B Z" stroke-width="26" stroke-linejoin="round"/>' };
const LIST = { "1f534": ["circle", "red"], "1f535": ["circle", "blue"], "1f7e1": ["circle", "yellow"], "1f7e0": ["circle", "orange"], "1f7e3": ["circle", "purple"], "1f7e2": ["circle", "green"], "1f7e4": ["circle", "brown"],
  "26ab": ["circle", "black"], "26aa": ["circle", "white"], "1f7e5": ["square", "red"], "1f7e6": ["square", "blue"], "1f7e8": ["square", "yellow"], "1f7e7": ["square", "orange"], "1f7ea": ["square", "purple"],
  "1f7e9": ["square", "green"], "2b1b": ["square", "black"], "2b1c": ["square", "white"], "1f53a": ["triangle", "red"] };
const at = (shape, dy) => SHAPES[shape].replace("Y", 124 + dy).replace("T", 20 + dy).replace("A", 32 + dy).replaceAll("B", 218 + dy);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 256, height: 256 } });
for (const [code, [shape, color]] of Object.entries(LIST)) {
  const [light, main, dark] = COLORS[color];
  const line = shape === "triangle" ? (c) => `stroke="${c}"` : () => "";
  await page.setContent(`<body style="margin:0;background:none"><svg width="256" height="256"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="256" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${main}"/></linearGradient></defs>
    <g fill="${dark}" ${line(dark)}>${at(shape, 8)}</g><g fill="url(#g)" ${line("url(#g)")}>${at(shape, 0)}</g></svg>`);
  await page.screenshot({ path: `${process.argv[2]}/${code}.png`, omitBackground: true });
}

// g(nume, culoare de sus, culoare de jos): umplerea fiecărei părți
const G = { wood: ["#C98F5A", "#8A5630"], leaf: ["#8FDC6B", "#3FA548"], pale: ["#F3EFA6", "#D6C95B"], soil: ["#9A6A45", "#6B432A"], sky: ["#CDEBFF", "#8CC8F5"], sea: ["#58B8F2", "#2380D0"],
  sand: ["#FFE3A0", "#EDB85C"], snow: ["#FFFFFF", "#D3E6F5"], red: ["#FF6B6B", "#D92F3E"], blue: ["#5CB3FF", "#1F7FE8"], yellow: ["#FFE46B", "#FFB91F"], green: ["#7FE08A", "#2FB457"], cream: ["#FFF6E2", "#EED9AE"],
  bean: ["#C2475A", "#7E1F33"], root: ["#FFF3D9", "#E3C28E"], purple: ["#C08CFF", "#8E4DE8"], teal: ["#8BE0D6", "#3BB0A6"], dark: ["#6B4A35", "#3F2A1E"] };
const f = (n) => `fill="url(#${n})"`;
const s = (n, w) => `fill="none" stroke="url(#${n})" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const cube = (x, y, c, a = 74) => `<rect x="${x}" y="${y}" width="${a}" height="${a}" rx="12" ${f(c)}/><rect x="${x + 14}" y="${y + 14}" width="${a - 28}" height="${a - 28}" rx="8" fill="#fff" opacity=".28"/>`;
const DRAWINGS = {
  prosop: `<rect x="22" y="34" width="212" height="16" rx="8" ${f("wood")}/><path d="M58 40h140v170q0 12-12 12H70q-12 0-12-12Z" ${f("teal")}/><path d="M58 164h140v14H58ZM58 188h140v8H58Z" fill="#fff" opacity=".75"/><path d="M58 40h140v22H58Z" fill="#fff" opacity=".25"/>`,
  copacradacini: `<path d="M20 146h216v94q0 8-8 8H28q-8 0-8-8Z" ${f("soil")}/><path d="M20 140h216v14H20Z" ${f("leaf")}/><g ${s("root", 11)}><path d="M128 146v84M122 152q-14 34-58 44M134 152q14 34 58 44M120 160q-10 40-34 66M136 160q10 40 34 66"/><path d="M84 190q-20 0-36 18M172 190q20 0 36 18" stroke-width="7"/></g><path d="M108 74h40l8 78q-28 14-56 0Z" ${f("wood")}/><g ${f("leaf")}><circle cx="86" cy="66" r="42"/><circle cx="170" cy="66" r="42"/><circle cx="128" cy="46" r="42"/><circle cx="128" cy="84" r="36"/></g>`,
  bobincoltit: `<path d="M14 118h228v112q0 12-12 12H26q-12 0-12-12Z" ${f("soil")}/><path d="M146 152q26 24 8 48-10 14-4 32" ${s("root", 17)}/><path d="M74 134q8-40 58-36 46 4 44 42-2 30-36 28-14-2-26-12-12 14-28 6-16-8-12-28Z" ${f("bean")}/><path d="M92 124q10-14 34-12" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none" opacity=".5"/>`,
  plantapalida: `<path d="M74 176h108l-12 62q-2 10-12 10H98q-10 0-12-10Z" fill="url(#wood)"/><rect x="66" y="166" width="124" height="22" rx="9" ${f("wood")}/><path d="M128 166q-8-60 4-96 6-22 34-34" ${s("pale", 9)}/><path d="M166 36q30-10 36 14-24 10-36-14ZM126 112q-32-14-42 10 26 14 42-10ZM128 78q24-24 42-4-18 22-42 4Z" ${f("pale")}/>`,
  ouafluture: `<path d="M128 14q104 60 78 160-20 62-78 68-58-6-78-68Q24 74 128 14Z" ${f("leaf")}/><path d="M128 40v190M128 92l44-26M128 92 84 66M128 146l54-28M128 146l-54-28M128 196l40-22M128 196l-40-22" stroke="#2C8038" stroke-width="5" opacity=".55" fill="none"/>${[[100, 118], [122, 108], [112, 136], [136, 130], [92, 142], [126, 156], [148, 152]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="9" ry="11" ${f("cream")}/>`).join("")}`,
  delta: `<rect x="10" y="10" width="236" height="236" rx="34" ${f("leaf")}/><path d="M10 190q60-22 118-8 60 14 118-6v36q0 34-34 34H44q-34 0-34-34Z" ${f("sea")}/><g ${s("sea", 18)}><path d="M150 14q-46 34-22 76v104"/><path d="M128 92q-10 44-66 100M128 92q14 44 72 96" stroke-width="15"/><path d="M96 144q4 26-4 48M164 146q-4 24 4 44" stroke-width="10"/></g>`,
  iglu: `<path d="M18 206q0-154 110-154t110 154Z" ${f("snow")}/><g stroke="#9DBFDA" stroke-width="5" fill="none"><path d="M36 134q92-20 184 0M22 174q106-20 212 0M62 90q66-16 132 0M128 54v32M94 86v36M162 86v36M62 128v38M194 128v38M44 168v38M212 168v38"/></g><path d="M80 208v-34q0-46 48-46t48 46v34Z" ${f("snow")} stroke="#9DBFDA" stroke-width="5"/><path d="M98 208v-28q0-30 30-30t30 30v28Z" ${f("dark")}/><rect x="6" y="204" width="244" height="22" rx="11" ${f("snow")}/>`,
  iurta: `<path d="M28 124h200v92q0 8-8 8H36q-8 0-8-8Z" ${f("cream")}/><path d="M14 126Q50 50 112 40h32q62 10 98 86Z" ${f("snow")}/><rect x="106" y="28" width="44" height="20" rx="9" ${f("wood")}/><path d="M28 134h200v16H28ZM28 190h200v10H28Z" ${f("red")}/><rect x="98" y="142" width="60" height="82" rx="6" ${f("blue")}/><path d="M128 142v82" stroke="#0F55AD" stroke-width="5"/><rect x="8" y="220" width="240" height="16" rx="8" ${f("leaf")}/>`,
  martisor: `<g fill="none" stroke-width="12" stroke-linecap="round"><path id="a" d="M128 104Q40 20 34 74q-2 46 94 30Q216 20 222 74q2 46-94 30Q112 150 88 182M128 104q16 46 40 78" stroke="#D92F3E"/><path d="M128 104Q40 20 34 74q-2 46 94 30Q216 20 222 74q2 46-94 30Q112 150 88 182M128 104q16 46 40 78" stroke="#fff" stroke-dasharray="1 25"/></g><circle cx="128" cy="104" r="15" ${f("red")}/>${[[84, 206, "red"], [172, 206, "snow"]].map(([x, y, c]) => `<path d="M${x - 16} 178h32l8 44q-24 16-48 0Z" ${f(c)} stroke="#C9A6A6" stroke-width="3"/>`).join("")}`,
  piramida: `<rect x="8" y="206" width="240" height="26" rx="13" ${f("sand")}/><circle cx="212" cy="48" r="24" ${f("yellow")}/><path d="M112 42 16 212h144Z" ${f("sand")}/><path d="M112 42 160 212h74Z" fill="#C98F45"/><path d="M94 74h28M76 106h56M58 138h84M40 170h110" stroke="#C98F45" stroke-width="4" opacity=".6"/>`,
  masa: `<path d="M48 116h26l-8 120H44ZM182 116h26l4 120h-22ZM84 116h16v84H86ZM156 116h16l-2 84h-14Z" ${f("dark")}/><path d="M42 74h172l30 40q2 14-10 14H22q-12 0-10-14Z" ${f("wood")}/><path d="M42 74h172l12 16H30Z" fill="#fff" opacity=".22"/>`,
  patratelipite: `<path d="M8 74h120v118H22q-14 0-14-14V88q0-14 14-14Z" ${f("purple")}/><path d="M128 74h106q14 0 14 14v90q0 14-14 14H128Z" ${f("purple")}/><path d="M128 74v118" stroke="#fff" stroke-width="5" stroke-dasharray="12 9"/>`,
  cuburi: cube(52, 168, "blue") + cube(130, 168, "yellow") + cube(91, 90, "red") + cube(91, 12, "green"),
  hora: `<ellipse cx="128" cy="140" rx="84" ry="62" fill="none" stroke="#FFD2A6" stroke-width="9"/>` + Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * 2 * Math.PI, x = 128 + 84 * Math.cos(a), y = 118 + 62 * Math.sin(a); return [y, x, i]; }).sort((a, b) => a[0] - b[0]).map(([y, x, i]) => `<path d="M${x - 21} ${y + 50}q2-46 21-46t21 46Z" ${f(["red", "blue", "yellow", "green"][i % 4])}/><circle cx="${x}" cy="${y - 6}" r="17" fill="#FFD2A6"/><path d="M${x - 17} ${y - 8}a17 17 0 0 1 34 0q-17-10-34 0Z" ${f("dark")}/>`).join(""),
  sorcova: `<path d="M127 116l2 128" ${s("wood", 13)}/><path d="M128 160q-34 4-46 34 34 4 46-22M128 160q34 4 46 34-34 4-46-22" ${f("red")}/>${[[128, 54, "red"], [82, 82, "yellow"], [174, 82, "blue"], [98, 126, "purple"], [158, 126, "green"], [128, 94, "snow"]].map(([x, y, c]) => [0, 72, 144, 216, 288].map((d) => `<circle cx="${x + 17 * Math.sin((d * Math.PI) / 180)}" cy="${y - 17 * Math.cos((d * Math.PI) / 180)}" r="15" ${f(c)}/>`).join("") + `<circle cx="${x}" cy="${y}" r="11" ${f("yellow")}/>`).join("")}`,
  mercur: `<circle cx="128" cy="128" r="92" fill="#8E8A86"/><circle cx="120" cy="118" r="80" fill="#B4AFA9"/><g fill="#8E8A86"><circle cx="92" cy="92" r="18"/><circle cx="154" cy="120" r="24"/><circle cx="100" cy="158" r="14"/><circle cx="146" cy="74" r="10"/></g>`,
};
for (const [name, body] of Object.entries(DRAWINGS)) {
  const defs = Object.entries(G).map(([n, [a, b]]) => `<linearGradient id="${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("");
  await page.setContent(`<body style="margin:0;background:none"><svg width="256" height="256"><defs>${defs}</defs>${body}</svg>`);
  await page.screenshot({ path: `${process.argv[2]}/${name}.png`, omitBackground: true });
}
await browser.close();
