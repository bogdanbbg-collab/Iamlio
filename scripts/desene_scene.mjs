// Desenele mecanicilor SCENĂ și LABIRINT (public/assets/js/mecanici.js): camerele, curtea, copilul, Lio din spate și de sus, harta Europei și
// micile imagini din lecțiile lor („@liosubmasa”). Rulare: node scripts/desene_scene.mjs <folder> (PNG); apoi webp, sub același nume,
// în public/assets/img/lume. Locurile de atins din scene sunt în mecanici.js (SCENES), în unitățile desenului de aici.
// Webp: calitate 82 (scenele) și 85 (imaginile mici), cu pillow.
// Conturul Europei e din Natural Earth (domeniu public); vezi „sursa” din harta-europei.json.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const read = (path) => readFileSync(new URL(path, import.meta.url));
const picture = (name) => `data:image/webp;base64,${read(`../public/assets/img/${name}.webp`).toString("base64")}`;
const EUROPE = JSON.parse(read("harta-europei.json"));

const G = { wood: ["#D9A06B", "#A36A3D"], dark: ["#8A5A38", "#5C3820"], soil: ["#C99A6B", "#A97848"], red: ["#FF7B7B", "#D92F3E"], blue: ["#6DBBFF", "#2B86E6"], yellow: ["#FFE46B", "#FFB91F"], green: ["#8FE09A", "#35B25B"],
  teal: ["#7FDCD0", "#2FA195"], purple: ["#C9A0FF", "#8E4DE8"], cream: ["#FFF9EC", "#F0DDB6"], wall: ["#FFF1D2", "#FFE3B0"], floor: ["#E9BE8C", "#D9A267"], skin: ["#F7CFA6", "#EBB585"], snow: ["#FFFFFF", "#DCE8F3"],
  fur: ["#FFD25E", "#E9A52B"], mane: ["#B9742C", "#7E4715"], hair: ["#7A4B2C", "#4C2C18"], sea: ["#BFE6FA", "#8FCBF0"], leaf: ["#8FDC6B", "#3FA548"], grey: ["#8A90A3", "#565C70"] };
const f = (n) => `fill="url(#${n})"`;
const s = (n, w) => `fill="none" stroke="url(#${n})" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
const shadow = (x, y, rx, ry = 12) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#5A3410" opacity=".2"/>`;
const image = (name, x, y, h, ratio = 1) => `<image href="${picture(name)}" x="${x - h * ratio / 2}" y="${y - h}" width="${h * ratio}" height="${h}"/>`; // x = mijlocul, y = jos
const lio = (x, y, h) => image("lume/lio", x, y, h, 428 / 636);
const teddy = (x, y, h) => image("iconite/1f9f8", x, y, h);

// ---------- mobila: fiecare are spatele („back”) și ce stă în fața cuiva ascuns („front”) ----------

const bed = {
  back: `${shadow(148, 376, 140)}<rect x="22" y="250" width="250" height="122" fill="#7A4A25" opacity=".32"/><path d="M14 150q0-20 20-20h10q20 0 20 20v226H14Z" ${f("wood")}/><rect x="36" y="208" width="236" height="62" rx="20" ${f("snow")}/><rect x="60" y="186" width="82" height="46" rx="20" ${f("cream")} stroke="#E2C893" stroke-width="3"/>`,
  front: `<path d="M118 222h140q18 0 18 18v44H100v-44q0-18 18-18Z" ${f("teal")}/><path d="M100 262h176v24H100Z" fill="#fff" opacity=".4"/><rect x="30" y="268" width="250" height="24" rx="8" ${f("wood")}/><path d="M30 288h22v88H30ZM258 288h22v88h-22Z" ${f("wood")}/>`,
};
const table = {
  back: `${shadow(460, 376, 126)}<path d="M364 236h20v138h-20ZM536 236h20v138h-20Z" ${f("dark")}/>`,
  front: `<path d="M352 226h20l-4 150h-20ZM548 226h20l4 150h-20Z" ${f("wood")}/><rect x="334" y="212" width="252" height="26" rx="10" ${f("wood")}/><rect x="340" y="214" width="240" height="7" rx="3" fill="#fff" opacity=".35"/>`,
};
const box = (x, y) => ({ // x = mijlocul, y = jos
  back: `${shadow(x, y, 76)}<path d="M${x - 62} ${y - 78}h124v40h-124Z" fill="#7A4A25"/><path d="M${x - 62} ${y - 78}l-26 -20h36l20 20ZM${x + 62} ${y - 78}l26 -20h-36l-20 20Z" fill="#C98F5A"/>`,
  front: `<path d="M${x - 64} ${y - 64}h128v56q0 8-8 8h-112q-8 0-8-8Z" ${f("soil")}/><path d="M${x - 64} ${y - 64}h128v10h-128Z" fill="#fff" opacity=".3"/><path d="M${x - 14} ${y - 64}h28v26l-14-7-14 7Z" fill="#F3DDB8"/>`,
});
const bag = (x, y) => ({
  back: `${shadow(x, y, 70)}<path d="M${x - 34} ${y - 84}q0-58 34-58t34 58" fill="none" stroke="#5F27B0" stroke-width="11"/><path d="M${x - 56} ${y - 88}h112v30h-112Z" fill="#4A2088"/>`,
  front: `<path d="M${x - 60} ${y - 76}h120l10 66q0 10-10 10h-120q-10 0-10-10Z" ${f("purple")}/><path d="M${x} ${y - 52}l6 13 14 2-10 10 3 14-13-7-13 7 3-14-10-10 14-2Z" ${f("yellow")}/>`,
});
const chair = { // fotoliul
  back: shadow(470, 354, 104),
  front: `<path d="M394 200q0-52 52-52h48q52 0 52 52v110H394Z" ${f("red")}/><path d="M410 206q0-42 42-42h36q42 0 42 42v60H410Z" fill="#fff" opacity=".16"/><rect x="398" y="268" width="144" height="44" rx="18" ${f("red")}/><rect x="404" y="270" width="132" height="12" rx="6" fill="#fff" opacity=".28"/><path d="M372 246q0-20 22-20t22 20v102h-44ZM524 246q0-20 22-20t22 20v102h-44Z" ${f("red")}/><rect x="384" y="306" width="172" height="42" rx="12" fill="#C2293A"/>`,
};
const tree = (x, y) => `${shadow(x, y, 76)}<path d="M${x - 20} ${y - 130}h40l12 130h-64Z" ${f("dark")}/><g ${f("leaf")}><circle cx="${x - 52}" cy="${y - 170}" r="50"/><circle cx="${x + 52}" cy="${y - 170}" r="50"/><circle cx="${x}" cy="${y - 208}" r="54"/><circle cx="${x}" cy="${y - 150}" r="48"/></g>`;

const room = (more) => `<rect width="600" height="520" ${f("wall")}/><path d="M0 300h600v220H0Z" ${f("floor")}/><rect y="292" width="600" height="14" fill="#fff" opacity=".8"/><g stroke="#C48D55" stroke-width="3" opacity=".45"><path d="M0 356h600M0 420h600M0 488h600M120 306v50M420 306v50M250 356v64M530 356v64M60 420v68M330 420v68"/></g>${more}`;
const window_ = `<rect x="226" y="34" width="120" height="118" rx="12" fill="#fff"/><rect x="236" y="44" width="100" height="98" rx="6" ${f("sea")}/><circle cx="310" cy="70" r="15" ${f("yellow")}/><path d="M286 44v98M236 93h100" stroke="#fff" stroke-width="7"/>`;
const frame_ = `<rect x="430" y="60" width="74" height="60" rx="8" ${f("wood")}/><rect x="439" y="69" width="56" height="42" rx="4" ${f("leaf")}/><circle cx="480" cy="84" r="7" ${f("yellow")}/>`;

// curtea: copacul, banca, piatra și coșul de nuiele
const bench = {
  back: `${shadow(452, 346, 128)}<path d="M356 150h192v22H356ZM356 184h192v22H356Z" ${f("wood")}/><path d="M368 140h16v110h-16ZM520 140h16v110h-16Z" ${f("dark")}/><path d="M372 250h14v82h-14ZM518 250h14v82h-14Z" ${f("dark")}/>`,
  front: `<path d="M348 250h20v96h-20ZM536 250h20v96h-20Z" ${f("wood")}/><rect x="334" y="232" width="236" height="26" rx="10" ${f("wood")}/><rect x="342" y="235" width="220" height="7" rx="3" fill="#fff" opacity=".35"/>`,
};
const rock = (x, y) => ({ back: shadow(x, y, 88), front: `<path d="M${x - 82} ${y}q-10-34 16-52 12-30 46-30 30-10 52 14 34 8 42 38 12 14 6 30Z" ${f("grey")}/><path d="M${x - 50} ${y - 48}q14-22 40-20" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".35"/><path d="M${x + 20} ${y - 30}q14 6 28 2M${x - 30} ${y - 18}q12 6 24 0" fill="none" stroke="#454A5C" stroke-width="5" stroke-linecap="round" opacity=".5"/>` });
const basket = (x, y) => ({
  back: `${shadow(x, y, 74)}<ellipse cx="${x}" cy="${y - 62}" rx="66" ry="16" fill="#7A4A25"/>`,
  front: `<path d="M${x - 66} ${y - 62}q66 30 132 0l-14 56q-2 8-12 8h-80q-10 0-12-8Z" ${f("soil")}/><path d="M${x - 58} ${y - 34}q58 22 116 0M${x - 52} ${y - 14}q52 18 104 0M${x - 36} ${y - 50}l8 50M${x} ${y - 46}v46M${x + 36} ${y - 50}l-8 50" fill="none" stroke="#7F5530" stroke-width="5" stroke-linecap="round" opacity=".7"/><path d="M${x - 66} ${y - 62}q66 30 132 0" ${s("wood", 12)}/>`,
});
const yard = (more) => `<rect width="600" height="520" ${f("sea")}/><circle cx="312" cy="66" r="32" ${f("yellow")}/><g fill="#fff" opacity=".9"><circle cx="400" cy="62" r="20"/><circle cx="428" cy="52" r="26"/><circle cx="458" cy="64" r="20"/><rect x="398" y="62" width="62" height="22" rx="11"/></g>
  <path d="M0 236q150-50 300-16t300-14v314H0Z" ${f("leaf")}/><path d="M0 372q300-44 600 0v148H0Z" fill="#fff" opacity=".13"/>
  ${[[236, 292, "red"], [270, 360, "yellow"], [566, 402, "red"], [214, 500, "yellow"], [540, 500, "blue"]].map(([x, y, c]) => `<g ${f(c)}>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${x + 7 * Math.cos(a / 57.3)}" cy="${y + 7 * Math.sin(a / 57.3)}" r="5"/>`).join("")}</g><circle cx="${x}" cy="${y}" r="4" fill="#fff"/>`).join("")}${more}`;
const TREE = { back: shadow(120, 336, 76), front: tree(120, 332).replace(/^<ellipse[^>]*>/, "") }, ROCK = rock(110, 494), BASKET = basket(300, 498);

const BOX1 = box(385, 492), BOX2 = box(140, 498), BAG = bag(290, 498);
const all = (part, ...things) => things.map((t) => t[part]).join("");

// ---------- copilul, Lio din spate, Lio și mașina văzuți de sus ----------

const child = `${shadow(280, 540, 120, 13)}
  <path d="M238 330h36v196h-36ZM286 330h36v196h-36Z" ${f("skin")}/>
  <path d="M238 496q-4 10-24 20-14 8-6 20 4 6 14 6h40q12 0 12-12v-34ZM322 496q4 10 24 20 14 8 6 20-4 6-14 6h-40q-12 0-12-12v-34Z" ${f("skin")}/>
  <path d="M212 523v14M220 519v20M229 520v20M239 522v20M348 523v14M340 519v20M331 520v20M321 522v20" stroke="#C98A58" stroke-width="3" stroke-linecap="round"/>
  <path d="M244 414q12 9 24 0M292 414q12 9 24 0" fill="none" stroke="#C98A58" stroke-width="4" stroke-linecap="round"/>
  <path d="M218 336h124l6 58h-60l-8-24-8 24h-60Z" ${f("blue")}/>
  <path d="M222 210 88 318M338 210 472 318" ${s("skin", 30)}/>
  <circle cx="82" cy="326" r="23" ${f("skin")}/><circle cx="478" cy="326" r="23" ${f("skin")}/>
  ${[82, 478].map((x, i) => `<path d="${[[-20, 8, -38, 6], [-18, -6, -36, -16], [-9, -17, -20, -36], [4, -20, 2, -42], [18, -10, 30, -24]].map(([a, b, c, d]) => `M${x + (i ? -a : a)} ${326 + b}L${x + (i ? -c : c)} ${326 + d}`).join("")}" ${s("skin", 12)}/>`).join("")}
  <path d="M236 190h88q18 0 32 12l38 32-28 38-24-18v96H218v-96l-24 18-28-38 38-32q14-12 32-12Z" ${f("yellow")}/>
  <path d="M250 190q30 26 60 0" fill="none" stroke="#fff" stroke-width="8"/><path d="M280 262l9 19 21 3-15 15 4 21-19-10-19 10 4-21-15-15 21-3Z" fill="#fff" opacity=".85"/>
  <rect x="262" y="168" width="36" height="30" rx="14" fill="#E4A974"/>
  <circle cx="206" cy="112" r="17" ${f("skin")}/><circle cx="354" cy="112" r="17" ${f("skin")}/><circle cx="280" cy="104" r="76" ${f("skin")}/>
  <path d="M204 104Q196 24 280 20q84 4 76 84-16-10-26-34-40 18-94 2-10 24-32 32Z" ${f("hair")}/>
  <circle cx="252" cy="110" r="8.500" fill="#2B2D42"/><circle cx="308" cy="110" r="8.500" fill="#2B2D42"/><circle cx="255" cy="107" r="3" fill="#fff"/><circle cx="311" cy="107" r="3" fill="#fff"/>
  <path d="M275 124q5 6 10 0" fill="none" stroke="#C98A58" stroke-width="4" stroke-linecap="round"/><path d="M256 138q24 24 48 0-24 8-48 0Z" fill="#C2413B" stroke="#C2413B" stroke-width="4" stroke-linejoin="round"/>
  <circle cx="232" cy="132" r="11" fill="#F08A76" opacity=".45"/><circle cx="328" cy="132" r="11" fill="#F08A76" opacity=".45"/>`;

const lioBack = `${shadow(280, 536, 130, 14)}
  <path d="M206 330 104 262M354 330 456 262" ${s("fur", 58)}/><circle cx="96" cy="254" r="35" ${f("fur")}/><circle cx="464" cy="254" r="35" ${f("fur")}/>
  <path d="M76 226v-8M94 220v-9M112 224v-8M446 224v-8M464 220v-9M482 226v-8" stroke="#C98A1F" stroke-width="5" stroke-linecap="round"/>
  <path d="M196 470h62v54q0 12-12 12h-50q-18 0-18-18 0-12 18-14ZM364 470h-62v54q0 12 12 12h50q18 0 18-18 0-12-18-14Z" ${f("fur")}/>
  <path d="M182 372q0-92 98-92t98 92v52q0 88-98 88t-98-88Z" ${f("fur")}/>
  <circle cx="176" cy="90" r="42" ${f("fur")}/><circle cx="384" cy="90" r="42" ${f("fur")}/>
  <g ${f("mane")}>${Array.from({ length: 14 }, (_, i) => `<circle cx="${280 + 108 * Math.cos(i * Math.PI / 7)}" cy="${184 + 100 * Math.sin(i * Math.PI / 7)}" r="37"/>`).join("")}<ellipse cx="280" cy="184" rx="118" ry="110"/></g>
  <path d="M280 90q-10 40 0 78M216 124q0 40 24 70M344 124q0 40-24 70M204 206q20 34 52 44M356 206q-20 34-52 44M280 196v56" fill="none" stroke="#6A3A10" stroke-width="7" stroke-linecap="round" opacity=".5"/>
  <path d="M196 286q84 44 168 0l-10 28q-74 34-148 0Z" ${f("teal")}/><path d="M268 312l-22 48 32-16 6 34 14-38 32 14-28-42Z" ${f("teal")}/>
  <path d="M284 458q52 6 60 48 6 26-20 24" ${s("fur", 20)}/><circle cx="322" cy="528" r="19" ${f("mane")}/>`;

// privirea e spre sus: botul și ochii în față, coada în spate
const lioTop = `<path d="M128 196q-4 26 14 34 14 6 12 16" ${s("fur", 13)}/><circle cx="153" cy="244" r="10" ${f("mane")}/>
  <ellipse cx="82" cy="140" rx="17" ry="24" ${f("fur")}/><ellipse cx="174" cy="140" rx="17" ry="24" ${f("fur")}/><ellipse cx="84" cy="196" rx="17" ry="22" ${f("fur")}/><ellipse cx="172" cy="196" rx="17" ry="22" ${f("fur")}/>
  <ellipse cx="128" cy="166" rx="46" ry="54" ${f("fur")}/><path d="M84 138q44 34 88 0l-6 26q-38 26-76 0Z" ${f("teal")}/>
  <g ${f("mane")}>${Array.from({ length: 12 }, (_, i) => `<circle cx="${128 + 52 * Math.cos(i * Math.PI / 6)}" cy="${98 + 46 * Math.sin(i * Math.PI / 6)}" r="21"/>`).join("")}</g>
  <ellipse cx="128" cy="82" rx="46" ry="42" ${f("fur")}/><circle cx="86" cy="98" r="15" ${f("fur")}/><circle cx="170" cy="98" r="15" ${f("fur")}/><circle cx="86" cy="98" r="7" fill="#F0A08A"/><circle cx="170" cy="98" r="7" fill="#F0A08A"/>
  <ellipse cx="128" cy="44" rx="27" ry="21" ${f("cream")}/><path d="M117 28h22q2 13-11 15-13-2-11-15Z" fill="#8A4A33"/><circle cx="106" cy="66" r="8.500" fill="#2B2D42"/><circle cx="150" cy="66" r="8.500" fill="#2B2D42"/><circle cx="108" cy="63" r="3" fill="#fff"/><circle cx="152" cy="63" r="3" fill="#fff"/>`;
const carTop = `<path d="M92 34 66 2h40ZM164 34 190 2h-40Z" fill="#FFE46B" opacity=".75"/><g fill="#2E3140"><rect x="58" y="62" width="18" height="42" rx="7"/><rect x="180" y="62" width="18" height="42" rx="7"/><rect x="58" y="170" width="18" height="42" rx="7"/><rect x="180" y="170" width="18" height="42" rx="7"/></g>
  <path d="M68 62q0-38 38-38h44q38 0 38 38v144q0 32-32 32h-56q-32 0-32-32Z" ${f("red")}/><path d="M82 102q46-24 92 0l-8 34H90Z" ${f("sea")}/><rect x="88" y="142" width="80" height="48" rx="12" fill="#fff" opacity=".3"/><path d="M92 202h72l6 16q-42 12-84 0Z" ${f("sea")}/><ellipse cx="90" cy="38" rx="11" ry="8" ${f("yellow")}/><ellipse cx="166" cy="38" rx="11" ry="8" ${f("yellow")}/>`;

// ---------- harta ----------

const COUNTRIES = { romania: "#F5B921", italia: "#58B368", franta: "#5B8DEF", spania: "#F07F4F", germania: "#A97BE0", polonia: "#EE7FA8" };
const country = (name, color) => `<path d="${EUROPE[name]}" fill="${color}" stroke="#fff" stroke-width="2.200" stroke-linejoin="round"/>`;
const map = (countries) => `<rect y="-40" width="600" height="600" ${f("sea")}/><path d="${EUROPE.uscat}" fill="#F6E7C3" stroke="#F6E7C3" stroke-width="1.600" stroke-linejoin="round"/>${countries}`;
const only = (name) => map(Object.keys(COUNTRIES).map((n) => n === name ? "" : country(n, "#F6E7C3").replace(/#fff/, "#F6E7C3")).join("") + `<path d="${EUROPE[name]}" fill="#E0303F" stroke="#fff" stroke-width="6" paint-order="stroke" stroke-linejoin="round"/>`);

// ---------- ce se desenează: nume → [lățime, înălțime, viewBox, conținut] ----------

// Camera de joacă din „Găsește diferențele”, goală (600 x 400): raftul are scândura la y = 150, comoda la y = 252, podeaua de la y = 270.
const playroom = `<rect width="600" height="400" ${f("wall")}/><g fill="#F6CF8E" opacity=".35">${[45, 135, 225, 315, 405, 495, 585].map((x) => `<rect x="${x - 14}" width="28" height="262"/>`).join("")}</g>
  <path d="M0 268h600v132H0Z" ${f("floor")}/><rect y="256" width="600" height="14" fill="#fff" opacity=".9"/><g stroke="#C48D55" stroke-width="2.500" opacity=".45"><path d="M0 302h600M0 344h600M110 270v32M390 270v32M240 302v42M520 302v42M70 344v56M350 344v56"/></g>
  <rect x="232" y="26" width="136" height="136" rx="14" fill="#fff"/><rect x="243" y="37" width="114" height="114" rx="7" ${f("sea")}/><path d="M243 122q30-22 58-6t56-8v36q0 7-7 7H250q-7 0-7-7Z" ${f("leaf")}/><path d="M300 37v114M243 90h114" stroke="#fff" stroke-width="7"/>
  <path d="M214 20h172" ${s("dark", 7)}/><path d="M218 22h34q2 92-26 142-8 4-14 0 10-70 6-142ZM382 22h-34q-2 92 26 142 8 4 14 0-10-70-6-142Z" ${f("teal")}/>
  <path d="M430 158v22h12zM566 158v22h-12z" ${f("dark")}/><rect x="408" y="150" width="180" height="11" rx="5" ${f("wood")}/><rect x="412" y="151" width="172" height="3" rx="1.500" fill="#fff" opacity=".4"/>
  <ellipse cx="104" cy="332" rx="102" ry="9" fill="#5A3410" opacity=".22"/><rect x="16" y="316" width="16" height="16" ${f("dark")}/><rect x="172" y="316" width="16" height="16" ${f("dark")}/><rect x="10" y="258" width="184" height="62" rx="8" ${f("wood")}/><rect x="2" y="250" width="200" height="13" rx="6" ${f("wood")}/><rect x="7" y="252" width="190" height="3" rx="1.500" fill="#fff" opacity=".4"/>
  <rect x="22" y="270" width="74" height="40" rx="6" fill="#fff" opacity=".28"/><rect x="108" y="270" width="74" height="40" rx="6" fill="#fff" opacity=".28"/><circle cx="59" cy="290" r="5" ${f("dark")}/><circle cx="145" cy="290" r="5" ${f("dark")}/>
  <ellipse cx="372" cy="352" rx="196" ry="40" ${f("purple")}/><ellipse cx="372" cy="350" rx="176" ry="33" fill="#fff" opacity=".35"/><ellipse cx="372" cy="350" rx="140" ry="25" ${f("purple")} opacity=".75"/>`;

const SCENES = {
  "scena-camera": room(window_ + all("back", bed, BOX1, chair)), "scena-camera-fata": all("front", chair, bed, BOX1),
  "scena-odaie": room(window_ + frame_ + all("back", bed, table, BOX2, BAG)), "scena-odaie-fata": all("front", bed, table, BOX2, BAG),
  "scena-curte": yard(all("back", TREE, bench, ROCK, BASKET)), "scena-curte-fata": all("front", TREE, bench, ROCK, BASKET),
  "scena-europa": map(Object.keys(COUNTRIES).map((n) => country(n, COUNTRIES[n])).join("")),
};
const ground = `<ellipse cx="280" cy="520" rx="250" ry="34" ${f("leaf")}/>`;
const FIGURES = { "scena-copil": ground + child, "scena-lio": ground + shadow(280, 536, 120, 13) + lio(280, 540, 520), "scena-liospate": ground + lioBack };

const DRAWINGS = {}; // imagini mici, pătrate: [viewBox, conținut]
const small = (name, view, body, ...size) => { DRAWINGS[name] = [view, body, ...size]; };
const T = "330 90 260 300", spot = (n, x, y, h, behind, things) => (behind ? all("back", things) + n(x, y, h) + all("front", things) : all("back", things) + all("front", things) + n(x, y, h));
small("liopemasa", T, spot(lio, 460, 216, 120, false, table));
small("liosubmasa", T, spot(lio, 460, 374, 128, true, table));
small("liolangamasa", "330 60 360 330", spot(lio, 626, 380, 190, false, table));
small("liopufi", T, all("back", table) + image("lume/pufi", 460, 372, 96, 408 / 303) + all("front", table) + lio(460, 216, 120));
const B = box(120, 270);
small("lioincutie", "0 60 240 240", spot(lio, 120, 262, 170, true, B));
small("liolangacutie", "20 60 290 240", spot(lio, 244, 276, 176, false, B));
small("liosubcutie", "0 40 240 260", `${lio(120, 290, 190)}<g transform="rotate(180 120 120)">${B.front.replace(/<path d="M[^>]*#F3DDB8"\/>/, "")}</g>`.replace("120 120)", "120 160)"));
small("liolangacopac", "0 0 350 300", tree(116, 284) + lio(276, 290, 190));
small("liospatecopac", "0 0 260 300", lio(160, 286, 170) + tree(116, 284));
small("liospatefotoliu", "350 60 240 300", spot(lio, 470, 262, 190, true, chair));
small("liopefotoliu", "350 60 240 300", spot(lio, 470, 300, 170, false, chair));
small("liolangafotoliu", "350 40 360 330", spot(lio, 632, 356, 200, false, chair));
const E = "330 90 260 300", inBag = bag(120, 270);
small("ursulincutie", "0 60 240 240", spot(teddy, 120, 236, 130, true, B));
small("ursulingeanta", "0 60 240 240", spot(teddy, 120, 228, 130, true, inBag));
small("ursulpemasa", E, spot(teddy, 460, 218, 118, false, table));
small("ursulsubmasa", E, spot(teddy, 460, 376, 122, true, table));
small("ursulpepat", "4 90 290 300", spot(teddy, 196, 232, 122, false, bed));
small("ursulsubpat", "4 90 290 300", spot(teddy, 156, 376, 82, true, bed));

const ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#fff" stroke-width="17"/><circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#D92F3E" stroke-width="9"/>`;
small("partecap", "160 -10 240 240", child + ring(280, 102, 96));
small("parteumar", "176 130 208 208", child + ring(350, 222, 27));
small("parteumeri", "176 130 208 208", child + ring(210, 222, 27) + ring(350, 222, 27));
small("parteburta", "176 180 208 208", child + ring(280, 298, 46));
small("partegenunchi", "190 330 180 180", child + ring(254, 416, 21) + ring(306, 416, 21));
small("partedegete", "190 400 180 180", child + ring(224, 530, 24) + ring(336, 530, 24));
small("partebrate", "10 0 540 540", child + `<g transform="rotate(-39 155 264)"><rect x="66" y="232" width="150" height="62" rx="31" fill="none" stroke="#fff" stroke-width="24"/><rect x="66" y="232" width="150" height="62" rx="31" fill="none" stroke="#D92F3E" stroke-width="14"/></g><g transform="rotate(39 405 264)"><rect x="344" y="232" width="150" height="62" rx="31" fill="none" stroke="#fff" stroke-width="24"/><rect x="344" y="232" width="150" height="62" rx="31" fill="none" stroke="#D92F3E" stroke-width="14"/></g>`);

const around = (deg, body) => `<g transform="rotate(${deg} 128 128)">${body}</g>`;
small("liosus", "0 0 256 256", lioTop);
small("masinasus", "0 0 256 256", carTop);
small("liospate", "40 20 480 540", lioBack);
const cross = (deg) => `<rect x="4" y="4" width="248" height="248" rx="34" ${f("leaf")}/><path d="M92 4h72v88h88v72h-88v88H92v-88H4V92h88Z" fill="#FBE9C6"/><g transform="translate(64 64) scale(.5)">${around(deg, lioTop)}</g>`;
small("rascrucesus", "0 0 256 256", cross(0) + image("iconite/1f3e0", 42, 164, 70) + image("iconite/1f333", 214, 164, 70) + image("iconite/1f3aa", 128, 78, 70));
small("rascrucejos", "0 0 256 256", cross(180) + image("iconite/1f3e0", 42, 164, 70) + image("iconite/1f333", 214, 164, 70) + image("iconite/1f3aa", 128, 248, 70));
small("rascrucedreapta", "0 0 256 256", cross(90) + image("iconite/1f3e0", 128, 78, 70) + image("iconite/1f3aa", 214, 164, 70) + image("iconite/1f333", 128, 248, 70));
small("parc", "0 0 256 256", `<ellipse cx="128" cy="222" rx="122" ry="26" ${f("leaf")}/><g transform="translate(-8 40) scale(.62)">${tree(116, 284)}</g><path d="M128 220 150 100h78l22 120" ${s("red", 11)}/><path d="M170 102v76M208 102v76" stroke="#565C70" stroke-width="5"/><rect x="160" y="174" width="58" height="13" rx="6" ${f("yellow")}/>`);
const arrow = (d) => `<rect x="14" y="14" width="228" height="228" rx="54" ${f("blue")}/><path d="${d}" fill="none" stroke="#fff" stroke-width="27" stroke-linecap="round" stroke-linejoin="round"/>`;
small("sageatastanga", "0 0 256 256", arrow("M192 196v-60q0-24-24-24H70M112 66l-46 46 46 46"));
small("sageatadreapta", "0 0 256 256", arrow("M64 196v-60q0-24 24-24h98M144 66l46 46-46 46"));
small("sageatainainte", "0 0 256 256", arrow("M128 200V64M80 110l48-48 48 48"));
small("sageataintoarcere", "0 0 256 256", arrow("M176 200v-82q0-46-44-46t-44 46v62M50 146l38 40 38-40"));
small("semnstop", "0 0 256 256", `<path d="M82 14h92l68 68v92l-68 68H82l-68-68V82Z" fill="#fff"/><path d="M87 26h82l61 61v82l-61 61H87l-61-61V87Z" ${f("red")}/><g transform="translate(38 98) scale(1.060)" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"><path d="M34 6Q8-4 8 14 8 26 20 28 34 32 34 44 32 62 6 52M48 4h32M64 4v52M108 4q-17 0-17 26t17 26 17-26-17-26ZM138 56V4h14q15 0 15 15t-15 15h-14"/></g>`);
const kindergarten = `${shadow(128, 236, 112)}<path d="M30 116h196v120H30Z" ${f("yellow")}/><path d="M14 122 128 34l114 88Z" ${f("red")}/><circle cx="128" cy="92" r="17" fill="#fff"/><path d="M128 78l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z" ${f("yellow")}/><path d="M106 236v-56q0-22 22-22t22 22v56Z" ${f("blue")}/><circle cx="142" cy="202" r="4" fill="#fff"/><rect x="46" y="146" width="44" height="44" rx="8" ${f("sea")} stroke="#fff" stroke-width="6"/><rect x="166" y="146" width="44" height="44" rx="8" ${f("sea")} stroke="#fff" stroke-width="6"/><circle cx="56" cy="218" r="10" ${f("green")}/><circle cx="78" cy="218" r="10" ${f("purple")}/><circle cx="188" cy="218" r="10" ${f("red")}/>`;
small("gradinita", "0 0 256 256", kindergarten);
small("drumharta", "0 0 256 256", `<rect x="4" y="4" width="248" height="248" rx="34" ${f("leaf")}/><path d="M52 214v-72h84V62h70" fill="none" stroke="#FBE9C6" stroke-width="40" stroke-linejoin="round" stroke-linecap="round"/><path d="M52 206v-64h84V62h62" fill="none" stroke="#D2560F" stroke-width="7" stroke-dasharray="2 15" stroke-linecap="round"/>${image("iconite/1f333", 206, 86, 78)}${image("iconite/1f333", 200, 220, 64)}<g transform="translate(8 158) scale(.36)">${kindergarten}</g>${image("iconite/1f333", 58, 104, 60)}`);
for (const name of Object.keys(COUNTRIES)) small(`harta${name}`, "0 -40 600 600", only(name));

// Indicatoarele pentru pietoni, după „Ghidul de educație rutieră” pentru primar (Ministerul Educației și Ministerul Afacerilor Interne, fișa de la
// pagina 37): formele, culorile și siluetele lor nu se „înfrumusețează”, ca să fie recunoscute pe stradă. BLUE și RED: culorile indicatoarelor.
const BLUE = "#0B4EA2", RED = "#DA2128", line = (d, w, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
// omul care merge: 100 de unități înălțime, tălpile la y = 0; k = cât se mărește (negativ pe x = privește spre stânga)
const walker = (x, y, k, c, flip = 1) => `<g transform="translate(${x} ${y}) scale(${k * flip} ${k})"><circle cx="1" cy="-91" r="9.500" fill="${c}"/><path d="M-11 -76q12-6 23 0l3 32q-14 5-28 0Z" fill="${c}"/>
  ${line("M-9 -73 -20 -54 -25 -44", 8, c)}${line("M10 -73 21 -58 21 -45", 8, c)}${line("M-6 -44 -12 -24 -22 -5", 11, c)}${line("M6 -44 12 -24 20 -5", 11, c)}</g>`;
small("semntrecere", "0 0 256 256", `<rect x="6" y="6" width="244" height="244" rx="22" fill="#fff" stroke="#C9CEDA" stroke-width="3"/><rect x="15" y="15" width="226" height="226" rx="15" fill="${BLUE}"/><path d="M128 36 230 212H26Z" fill="#fff"/>
  <path d="M62 170h20l-16 36H42ZM94 170h18l-7 36H80ZM121 170h16l4 36h-24ZM146 170h18l14 36h-25ZM174 170h20l20 36h-24Z" fill="#17181C"/><g stroke="#fff" stroke-width="5" paint-order="stroke">${walker(128, 202, 1.32, "#fff").replace(/stroke-width="(8|11)"/g, (_, w) => `stroke-width="${+w + 5}"`)}</g>${walker(128, 202, 1.32, "#17181C")}`);
small("semndrum", "0 0 256 256", `<circle cx="128" cy="128" r="122" fill="#fff" stroke="#C9CEDA" stroke-width="3"/><circle cx="128" cy="128" r="114" fill="${BLUE}"/>${walker(108, 212, 1.6, "#fff")}
  <g><circle cx="178" cy="124" r="10" fill="#fff"/><path d="M168 138q10-5 20 0l7 36h-33Z" fill="#fff"/>${line("M168 142 150 146", 7, "#fff")}${line("M188 142 198 156 196 164", 7, "#fff")}${line("M172 174 162 206", 9, "#fff")}${line("M184 174 194 206", 9, "#fff")}</g>`);
small("semnsubteran", "0 0 256 256", `<rect x="42" y="6" width="172" height="244" rx="20" fill="#fff" stroke="#C9CEDA" stroke-width="3"/><rect x="50" y="14" width="156" height="228" rx="14" fill="${BLUE}"/><rect x="64" y="30" width="128" height="128" fill="#fff"/>
  <path d="M71 147h27v-6h19v-6h19v-6h19v-6h30" fill="none" stroke="#17181C" stroke-width="7"/><g transform="rotate(-7 128 128)">${walker(125, 128, 0.88, "#17181C", -1)}</g>`);
small("semncopii", "0 0 256 256", `<path d="M128 24 236 214H20Z" fill="${RED}" stroke="${RED}" stroke-width="28" stroke-linejoin="round"/><path d="M128 50 212 200H44Z" fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round"/>
  <g transform="translate(28 38) scale(.77)"><path d="M66 193h126" stroke="#17181C" stroke-width="7" stroke-linecap="round"/>
  <g fill="#17181C"><circle cx="137" cy="88" r="11"/><path d="M134 102q15-5 22 7l11 34-26 9q-9-26-15-40Z"/><path d="M169 132l17-7 7 15-17 8Z"/><circle cx="92" cy="115" r="10"/><path d="M99 108l17-4-6 9 8 5-17 2Z"/><path d="M87 127q9-4 14 2l14 30q-16 8-35 5Z"/></g>
  ${line("M134 108 125 128 114 136 101 133", 7, "#17181C")}${line("M157 112 169 125 170 134", 7, "#17181C")}${line("M147 148 139 165 144 186 135 188", 10, "#17181C")}${line("M157 146 168 160 187 158 190 170", 9, "#17181C")}
  ${line("M88 131 76 145 73 153", 6, "#17181C")}${line("M88 163 85 176 86 187 78 189", 8, "#17181C")}${line("M103 161 114 170 124 165", 7, "#17181C")}</g>`);
small("semninterzis", "0 0 256 256", `<circle cx="128" cy="128" r="122" fill="#fff" stroke="#C9CEDA" stroke-width="3"/><circle cx="128" cy="128" r="100" fill="#fff" stroke="${RED}" stroke-width="30"/>${walker(128, 194, 1.36, "#17181C")}`);

// „Mă spăl pe dinți”: periuța, chiuveta și gura mare (220 x 190), peste care mecanica „urma” pune drumurile din cele patru colțuri
const brush = (paste) => `<g transform="rotate(-38 128 128)"><rect x="-16" y="118" width="190" height="24" rx="12" ${f("teal")}/><rect x="-2" y="122" width="96" height="6" rx="3" fill="#fff" opacity=".45"/><rect x="164" y="116" width="86" height="27" rx="12" ${f("teal")}/>
  <g fill="#fff" stroke="#C4D3E6" stroke-width="2">${[0, 1, 2, 3, 4].map((i) => `<rect x="${171 + i * 14.4}" y="80" width="12.500" height="38" rx="4"/>`).join("")}</g><g fill="#6DBBFF">${[1, 3].map((i) => `<rect x="${171 + i * 14.4}" y="80" width="12.500" height="16" rx="4"/>`).join("")}</g>${paste}</g>`;
// Nuferi culcați pe apă, pentru „Găsește diferențele”: frunza văzută din lateral, floarea deschisă pe ea.
const lily = (out, inn, heart) => {
  const petal = (deg, long, wide, c) => `<path d="M0 0C${-wide} ${-long * .35} ${-wide * .8} ${-long * .8} 0 ${-long}C${wide * .8} ${-long * .8} ${wide} ${-long * .35} 0 0Z" fill="${c}" transform="translate(150 118) rotate(${deg})"/>`;
  return `<ellipse cx="150" cy="140" rx="142" ry="46" fill="#1E6B52" opacity=".45"/><path d="M150 126 278 120A136 42 0 1 1 237 102Z" fill="#3E9B4F"/><path d="M150 126 265 122A122 34 0 1 1 228 108Z" fill="#62BC5F"/><path d="M150 124 36 116M150 124 70 146M150 124 148 158M150 124 226 146" stroke="#3E9B4F" stroke-width="4" stroke-linecap="round"/>`
    + [-84, 84, -62, 62].map((d) => petal(d, 82, 24, out)).join("") + [-38, 38, -14, 14].map((d) => petal(d, 92, 25, out)).join("")
    + [-50, 50, -25, 25, 0].map((d) => petal(d, 68, 20, inn)).join("") + `<ellipse cx="150" cy="106" rx="24" ry="13" fill="${heart}"/>`;
};
small("nufar", "0 16 300 176", lily("#E8479B", "#FF8CC6", "#FFD34D"), 300, 176);
small("nufargalben", "0 16 300 176", lily("#FFC42E", "#FFF0A0", "#F08A1D"), 300, 176);

small("periuta", "0 0 256 256", brush(""));
small("periutapasta", "0 0 256 256", brush(`<path d="M190 84q-9-17 7-23 1-13 17-19-2 10 6 17 13 7 5 25Z" fill="#fff" stroke="#5FA9E0" stroke-width="4" stroke-linejoin="round"/><path d="M196 73q14 5 23-4M203 60q8 3 12-3" fill="none" stroke="#6DBBFF" stroke-width="5" stroke-linecap="round"/>`));
small("bobmazare", "0 0 256 256", `<ellipse cx="128" cy="172" rx="44" ry="8" fill="#5A3410" opacity=".2"/><circle cx="128" cy="134" r="38" ${f("green")}/><path d="M108 124q6-16 22-18" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".75"/>`);
const bubbles = (list) => list.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#A9CBEB" stroke-width="2"/><circle cx="${x - r * 0.3}" cy="${y - r * 0.35}" r="${r * 0.22}" fill="#D6EBFB"/>`).join("");
// Laptele: se copiază peste iconița 🥛 (img/iconite/1f95b.webp), care părea un pahar gol
small("lapte", "0 0 256 256", `<ellipse cx="128" cy="240" rx="62" ry="8" fill="#5A3410" opacity=".2"/><path d="M58 28h140l-18 198q-1 12-14 12H90q-13 0-14-12Z" fill="#BFE0F5" stroke="#4E8FC2" stroke-width="7" stroke-linejoin="round"/><path d="M70 72q58 20 116 0l-14 148q-1 9-10 9H94q-9 0-10-9Z" fill="#FFFEFA"/><path d="M150 82q22-3 34-9l-14 147q-1 9-10 9h-16q8-70 6-147Z" fill="#E6E9F2"/><ellipse cx="128" cy="72" rx="58" ry="15" fill="#fff" stroke="#D3DCEA" stroke-width="3"/><path d="M104 73q22 8 46-1" fill="none" stroke="#D3DCEA" stroke-width="4" stroke-linecap="round"/><path d="M84 44l3 24" stroke="#fff" stroke-width="8" stroke-linecap="round"/>`);
small("chiuveta", "0 0 256 256", `<path d="M106 176h44l8 66H98Z" ${f("sea")} stroke="#4E8FC2" stroke-width="6" stroke-linejoin="round"/><path d="M118 104V66q0-30 32-30 28 0 28 26" fill="none" stroke="#8A97AB" stroke-width="17" stroke-linecap="round"/><path d="M118 104V66q0-30 32-30 28 0 28 26" fill="none" stroke="#DDE6F0" stroke-width="7" stroke-linecap="round"/>
  <path d="M22 122h212q-4 66-70 66H92q-66 0-70-66Z" ${f("sea")} stroke="#4E8FC2" stroke-width="6" stroke-linejoin="round"/><ellipse cx="128" cy="122" rx="106" ry="24" fill="#E3F3FD" stroke="#4E8FC2" stroke-width="5"/><ellipse cx="128" cy="125" rx="84" ry="15" fill="#7DBFE8"/>${bubbles([[92, 122, 14], [116, 116, 17], [142, 121, 15], [164, 124, 11], [128, 128, 12], [104, 130, 9]])}`);
small("paharperiuta", "0 0 256 256", `<ellipse cx="128" cy="238" rx="66" ry="9" fill="#5A3410" opacity=".2"/><g transform="translate(106 222) rotate(-72) scale(.72) translate(16 -130)">${brush("").replace("rotate(-38 128 128)", "")}</g><path d="M72 118h112l-12 112q-1 8-10 8H94q-9 0-10-8Z" fill="#8FCBF0" fill-opacity=".72" stroke="#5FA6D6" stroke-width="4"/><path d="M90 136l7 80" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".8"/>`);
small("liospala", "0 0 256 256", `<clipPath id="rotund"><circle cx="128" cy="128" r="124"/></clipPath><g clip-path="url(#rotund)">${image("lume/lio-cap", 128, 256, 256)}<g transform="translate(292 228) rotate(176) scale(.56)">${brush("").replace("rotate(-38 128 128)", "")}</g></g>${bubbles([[136, 192, 12], [120, 202, 9], [140, 210, 9], [156, 214, 8]])}`);
const ARCH = (a, dy, rx, ry) => { const t = a * Math.PI / 180; return [110 + rx * Math.cos(t), 95 + dy + ry * Math.sin(t)]; };
const teeth = [0, 1].map((low) => [12, 31, 49, 66, 82, 98, 114, 131, 149, 168].map((a) => { // dinții din spate sunt mai lați și mai scunzi
  const angle = low ? a : 180 + a, [x, y] = ARCH(angle, low ? 8 : -8, 74, 58), w = Math.abs(a - 90) > 50 ? 25 : 22;
  return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle + 90})"><rect x="${-w / 2}" y="-15" width="${w}" height="30" rx="8.500" fill="#FFFEF8" stroke="#D9D3C4" stroke-width="1.500"/></g>`;
}).join("")).join("");
DRAWINGS.gura = ["0 0 220 190", `<rect x="4" y="3" width="212" height="184" rx="84" ${f("red")}/><rect x="14" y="13" width="192" height="164" rx="74" fill="#F58A93"/><rect x="34" y="34" width="152" height="122" rx="56" fill="#7C1F33"/><path d="M66 134q44-46 88 0-6 22-44 22t-44-22Z" fill="#F0717F"/><path d="M110 118v26" stroke="#D85567" stroke-width="3" stroke-linecap="round"/>${teeth}`, 660, 570];

small("barcuta", "0 0 256 256", `<ellipse cx="128" cy="232" rx="112" ry="11" fill="#1D5C7A" opacity=".3"/><path d="M122 18h9v160h-9Z" ${f("dark")}/><path d="M138 26q74 70 78 138h-78Z" ${f("snow")}/><path d="M138 104h60q14 30 18 60h-78Z" ${f("red")}/><path d="M114 52q-52 56-66 112h66Z" ${f("cream")}/>
  <path d="M18 176h220q-10 56-58 56H76q-48 0-58-56Z" ${f("wood")}/><path d="M18 176h220l-5 17H23Z" fill="#fff" opacity=".35"/><path d="M131 18l38 12-38 12Z" ${f("yellow")}/><path d="M22 234q14-8 28 0t28 0 28 0 28 0 28 0 28 0 28 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/>`);

// Lecțiile de siguranță (surse: planificare/lectii-valul-2/SURSE-SIGURANTA.md). Telefonul e doar o imagine: nu sună nicăieri.
const phone = (screen) => `<ellipse cx="128" cy="244" rx="58" ry="7" fill="#5A3410" opacity=".2"/><rect x="66" y="10" width="124" height="230" rx="24" fill="#3B4260"/><rect x="66" y="10" width="124" height="230" rx="24" fill="none" stroke="#fff" stroke-width="3" opacity=".3"/><rect x="77" y="28" width="102" height="188" rx="10" fill="#EAF5FD"/><rect x="112" y="17" width="32" height="5" rx="2.500" fill="#8A90A3"/><rect x="108" y="224" width="40" height="6" rx="3" fill="#8A90A3"/>${screen}`;
small("telefon", "0 0 256 256", phone([[86, 44, "red"], [118, 44, "yellow"], [150, 44, "green"], [86, 80, "blue"], [118, 80, "purple"], [150, 80, "teal"]].map(([x, y, c]) => `<rect x="${x}" y="${y}" width="22" height="22" rx="6" ${f(c)}/>`).join("") + `<path d="M77 168q28-26 52-6t50-10v54q0 10-10 10H87q-10 0-10-10Z" ${f("leaf")}/><circle cx="154" cy="134" r="11" ${f("yellow")}/>`));
small("telefonurgente", "0 0 256 256", phone(`${line("M88 72 98 62V106", 12, "#D92F3E")}${line("M113 72 123 62V106", 12, "#D92F3E")}${line("M141 74q2-13 15-13t15 13q0 9-10 18L141 106h31", 12, "#D92F3E")}<circle cx="128" cy="168" r="28" ${f("green")}/><path d="M115 153q5-6 10 1l3 6q1 4-4 7 4 8 12 12 3-5 7-4l6 3q7 5 1 10-9 8-23-4t-12-31Z" fill="#fff"/>`));
small("iesire", "0 0 256 256", `<rect x="8" y="42" width="240" height="172" rx="18" fill="#fff" stroke="#C9CEDA" stroke-width="3"/><rect x="17" y="51" width="222" height="154" rx="11" fill="#00875A"/><path d="M146 70h70v120h-70Z" fill="#fff"/>
  <g><circle cx="128" cy="83" r="12" fill="#fff"/>${line("M117 101 104 138", 21, "#fff")}${line("M121 102 146 116 162 106", 10, "#fff")}${line("M112 100 88 104 78 122", 10, "#fff")}${line("M106 140 132 156 126 188", 13, "#fff")}${line("M101 140 84 166 56 168", 13, "#fff")}</g>`);
const hanger = (x) => `<path d="M${x} 40q0-16 10-16t10 9q0 8-10 12v8" fill="none" stroke="#6B7285" stroke-width="5" stroke-linecap="round"/><path d="M${x - 34} 78 ${x + 10} 53l44 25Z" fill="none" stroke="#C98F5A" stroke-width="8" stroke-linejoin="round"/>`;
small("costumebaie", "0 0 256 256", `<rect x="6" y="22" width="244" height="9" rx="4.500" ${f("dark")}/>${hanger(56)}${hanger(178)}
  <path d="M42 76q4 34 24 34t24-34h14q-2 44-10 62 8 26 14 54-28 0-34 26H58q-6-26-34-26 6-28 14-54-8-18-10-62Z" ${f("purple")}/><path d="M37 144q29 12 58 0l4 13q-33 13-66 0Z" ${f("yellow")}/>
  <path d="M146 78h84l16 92q-20 10-46 7l-12-46-12 46q-26 3-46-7Z" ${f("blue")}/><path d="M146 78h84l2 15h-88Z" fill="#fff" opacity=".7"/><g fill="#fff" opacity=".85"><circle cx="156" cy="128" r="7"/><circle cx="220" cy="128" r="7"/><circle cx="160" cy="156" r="6"/><circle cx="216" cy="156" r="6"/></g>`);
small("medicamente", "0 0 256 256", `${shadow(128, 236, 104, 10)}<path d="M62 44h56v26q24 10 24 36v110q0 18-18 18H56q-18 0-18-18V106q0-26 24-36Z" fill="#B5602B"/><path d="M52 104q2-22 20-28" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".45"/><rect x="54" y="18" width="72" height="34" rx="8" ${f("snow")} stroke="#B9C6D6" stroke-width="3"/><path d="M68 24v22M82 24v22M98 24v22M112 24v22" stroke="#B9C6D6" stroke-width="4"/><rect x="38" y="118" width="104" height="76" fill="#FFFDF6"/><path d="M82 132h16v16h16v16H98v16H82v-16H66v-16h16Z" ${f("teal")}/>
  <g transform="rotate(9 196 170)"><rect x="156" y="116" width="78" height="112" rx="11" ${f("grey")}/><rect x="160" y="120" width="70" height="104" rx="8" fill="#DCE3EC"/>${[0, 1, 2].map((r) => [0, 1].map((c) => `<ellipse cx="${178 + c * 34}" cy="${140 + r * 32}" rx="13" ry="11" fill="#fff" stroke="#A9B5C6" stroke-width="3"/>`).join("")).join("")}</g>`);
small("foarfeca", "0 0 256 256", `<g transform="rotate(20 128 128)"><path d="M119 146 96 20q-3-13 7-9 14 26 38 128Z" ${f("snow")} stroke="#8A90A3" stroke-width="4" stroke-linejoin="round"/><path d="M137 146 160 20q3-13-7-9-14 26-38 128Z" fill="#DCE8F3" stroke="#8A90A3" stroke-width="4" stroke-linejoin="round"/><g fill="none" stroke="url(#red)" stroke-width="17"><ellipse cx="88" cy="194" rx="27" ry="36" transform="rotate(24 88 194)"/><ellipse cx="168" cy="194" rx="27" ry="36" transform="rotate(-24 168 194)"/></g><circle cx="128" cy="140" r="8" ${f("grey")}/></g>`);
small("casca", "0 0 256 256", `${shadow(128, 226, 90, 9)}<path d="M54 156q14 52 66 62M202 156q-16 52-66 62" fill="none" stroke="#3B4260" stroke-width="9" stroke-linecap="round"/><rect x="108" y="206" width="40" height="22" rx="8" ${f("yellow")}/><path d="M18 150q0-116 112-116 108 0 110 104 0 16-16 18-94 12-190 10-16-2-16-16Z" ${f("teal")}/><g fill="#1F6F67"><path d="M56 132q4-54 44-74 8 0 4 10-20 24-22 64-2 10-14 10t-12-10Z"/><path d="M106 132q0-46 22-76 8-6 12 4 10 30 8 72-2 10-20 10t-22-10Z"/><path d="M170 132q0-40-14-68 2-8 12-4 36 24 40 70-2 10-18 11-18 0-20-9Z"/></g><path d="M34 128q6-62 58-82" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".5"/><path d="M20 152q104 12 218-8" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".55"/>`);
const wheel = (x) => `<circle cx="${x}" cy="172" r="45" fill="#fff" fill-opacity=".5" stroke="#3B4260" stroke-width="11"/><path d="M${x - 39} 172h78M${x} 133v78M${x - 28} 144l56 56M${x + 28} 144l-56 56" stroke="#8A90A3" stroke-width="3"/><circle cx="${x}" cy="172" r="8" ${f("grey")}/>`;
small("bicicleta", "0 0 256 256", `${shadow(128, 226, 110, 9)}${wheel(58)}${wheel(198)}<g fill="none" stroke="url(#red)" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"><path d="M58 172 98 104h76L120 172Z"/><path d="M120 172 90 82M198 172 166 72"/></g><path d="M70 78h42q6 0 4-7-20-8-48-5-10 6 2 12Z" fill="#3B4260"/><path d="M166 72q-2-18 14-18h18" fill="none" stroke="#3B4260" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><circle cx="120" cy="172" r="15" ${f("yellow")}/><path d="M120 172 134 194M126 196h18" stroke="#3B4260" stroke-width="7" stroke-linecap="round"/>`);
small("scaunauto", "0 0 256 256", `${shadow(128, 238, 92, 9)}<path d="M78 34q50-26 100 0 24 14 22 52l-8 104H64L56 86q-2-38 22-52Z" ${f("blue")}/><path d="M92 50q36-16 72 0 14 8 13 32l-7 104H86L79 82q-1-24 13-32Z" ${f("cream")}/><path d="M54 40q26-10 30 6l4 52q-22 8-36-2ZM202 40q-26-10-30 6l-4 52q22 8 36-2Z" ${f("blue")}/><path d="M42 166q0-14 16-14h20v40h100v-40h20q16 0 16 14v50q0 18-20 18H62q-20 0-20-18Z" ${f("blue")}/><path d="M50 164h22M184 164h22" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".5"/>
  <path d="M106 66 122 140 124 190M150 66 134 140 132 190M90 186 124 152M166 186 132 152" fill="none" stroke="#3B4260" stroke-width="10" stroke-linecap="round"/><rect x="112" y="136" width="32" height="28" rx="8" ${f("red")}/>`);

small("telefonpoza", "0 0 256 256", `<g transform="translate(-36 0)">${phone(`<rect x="77" y="28" width="102" height="188" rx="10" ${f("sea")}/><path d="M77 172q28-20 52-6t50-8v48q0 10-10 10H87q-10 0-10-10Z" ${f("leaf")}/>${image("lume/lio", 128, 206, 138, 428 / 636)}`)}</g><path d="M176 40h54q18 0 18 18v52q0 18-18 18h-26l-22 24 2-24h-8q-18 0-18-18V58q0-18 18-18Z" fill="#fff" stroke="#C9CEDA" stroke-width="3"/>${line("M187 72q2-16 17-16t16 14q0 10-9 15t-8 13", 10, "#D2661B")}<circle cx="203" cy="113" r="6.500" fill="#D2661B"/>`);
small("magazin", "0 0 256 256", `${shadow(128, 238, 116, 9)}<rect x="22" y="96" width="212" height="140" rx="6" ${f("cream")}/><rect x="22" y="222" width="212" height="14" ${f("soil")}/><rect x="60" y="14" width="136" height="42" rx="10" ${f("teal")}/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M104 24h8l7 18h24l6-13h-34"/></g><circle cx="122" cy="48" r="3.500" fill="#fff"/><circle cx="140" cy="48" r="3.500" fill="#fff"/>
  ${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${14 + i * 38} 110 ${26 + i * 34} 52h34l${4 * (i + 1) - 6} 58q0 18-19 18t-19-18Z" fill="${i % 2 ? "#fff" : "url(#red)"}" stroke="#E7D3B4" stroke-width="1"/>`).join("")}
  <rect x="38" y="138" width="106" height="70" rx="5" ${f("sea")} stroke="#fff" stroke-width="6"/><path d="M44 180h94" stroke="#A36A3D" stroke-width="6"/><circle cx="60" cy="168" r="10" ${f("red")}/><circle cx="82" cy="168" r="10" ${f("yellow")}/><rect x="98" y="152" width="14" height="25" rx="3" ${f("purple")}/><rect x="117" y="158" width="14" height="19" rx="3" ${f("green")}/><rect x="54" y="188" width="24" height="14" rx="3" ${f("yellow")}/><rect x="90" y="186" width="30" height="16" rx="3" ${f("teal")}/>
  <rect x="162" y="138" width="54" height="98" rx="5" ${f("wood")}/><rect x="170" y="146" width="38" height="56" rx="4" ${f("sea")}/><circle cx="204" cy="212" r="4.500" ${f("yellow")}/>`);

const chosen = process.argv.slice(3); // după folder, câteva nume: doar acele desene
const browser = await chromium.launch();
const page = await browser.newPage();
const defs = Object.entries(G).map(([n, [a, b]]) => `<linearGradient id="${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("");
async function draw(name, width, height, view, body) {
  if (chosen.length && !chosen.includes(name)) return;
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0;background:none"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view}"><defs>${defs}</defs>${body}</svg>`);
  await page.waitForFunction(() => [...document.querySelectorAll("image")].every((i) => i.getBBox().width));
  await page.waitForTimeout(60);
  await page.screenshot({ path: `${process.argv[2]}/${name}.png`, omitBackground: true });
}
// Jucăriile din jocul „curatenie”: mingi și cuburi în trei culori.
for (const [name, light, base, dark] of [["rosu", "#FF9A94", "#E5383B", "#A81E2C"], ["albastru", "#9CCBFF", "#2F7DE1", "#1B51A8"], ["galben", "#FFF0A0", "#FFC62B", "#DB8F0C"]]) {
  const she = { rosu: "rosie", albastru: "albastra", galben: "galbena" }[name];
  await draw(`minge${she}`, 256, 256, "0 0 256 256", `<radialGradient id="m" cx=".36" cy=".28" r=".8"><stop offset="0" stop-color="${light}"/><stop offset=".45" stop-color="${base}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
    <clipPath id="c"><circle cx="128" cy="128" r="112"/></clipPath><circle cx="128" cy="128" r="112" fill="url(#m)"/>
    <g clip-path="url(#c)"><path d="M4 150C70 196 186 196 252 150V118C186 164 70 164 4 118Z" fill="#fff" opacity=".9"/><circle cx="128" cy="128" r="112" fill="url(#m)" opacity=".16"/></g>
    <ellipse cx="90" cy="68" rx="30" ry="18" fill="#fff" opacity=".6" transform="rotate(-32 90 68)"/>`);
  await draw(`cub${name}`, 256, 256, "0 0 256 256", `<g stroke-linejoin="round" stroke-width="16"><path d="M128 26 222 74 128 122 34 74Z" fill="${light}" stroke="${light}"/><path d="M34 82 120 126V230L34 184Z" fill="${base}" stroke="${base}"/><path d="M222 82 136 126V230L222 184Z" fill="${dark}" stroke="${dark}"/></g>
    <path d="M52 112 102 138V198L52 172Z" fill="#fff" opacity=".28"/><path d="M204 112 154 138V198L204 172Z" fill="#fff" opacity=".18"/>`);
}
for (const [name, body] of Object.entries(SCENES)) await draw(name, 1200, 1040, "0 0 600 520", body);
await draw("scena-joaca", 1200, 800, "0 0 600 400", playroom);
for (const [name, body] of Object.entries(FIGURES)) await draw(name, 1000, 1000, "0 0 560 560", body);
for (const [name, [view, body, width = 256, height = 256]] of Object.entries(DRAWINGS)) await draw(name, width, height, view, body);
await browser.close();
