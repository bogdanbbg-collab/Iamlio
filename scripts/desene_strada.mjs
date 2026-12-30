// Desenele mecanicii STRADA (public/assets/js/mecanici.js): strada, Lio de mână cu Bunicul Urs (din „Lio și Tobi la semafor”), văzuți din spate,
// omulețul semaforului și lucrurile din capcane; Lio din lecțiile de siguranță (@lioghemuit, @lioapara…). Rulare: node scripts/desene_strada.mjs <folder> [nume…] (PNG), apoi
// webp cu pillow, calitate 85, sub același nume, în public/assets/img/lume.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const picture = (name) => `data:image/webp;base64,${readFileSync(new URL(`../public/assets/img/${name}.webp`, import.meta.url)).toString("base64")}`;
const image = (name, x, y, h, flip = 1) => `<image href="${picture(name)}" width="${h}" height="${h}" transform="translate(${x} ${y - h}) scale(${flip} 1) translate(${-h / 2} 0)"/>`; // x = mijlocul, y = jos

// volumele: lumina vine din stânga sus
const BALLS = { fur: ["#FFE08A", "#F6B93B", "#C97F16"], mane: ["#C98238", "#95561C", "#5E330D"], bear: ["#A9714A", "#7B4A2B", "#4A2816"], muzzle: ["#D9B08C", "#B98A66", "#8A5F41"], lap: ["#FFF3D0", "#F7DCA0", "#DDAF63"],
  vest: ["#7FBF6A", "#4E9243", "#2F6330"], scarf: ["#8BE6DA", "#36AC9F", "#1E7A72"], pink: ["#FFC4B0", "#EE9A86", "#CC705E"], dark: ["#70778C", "#3A3F50", "#1F222D"], phone: ["#6C7690", "#30364A", "#151823"], band: ["#FF9A94", "#E5383B", "#A81E2C"] };
const LINES = { sky: ["#BFE6FA", "#F2FAFF"], road: ["#7E8496", "#5F6476"], walk: ["#EFE4D2", "#D9C8AE"], far: ["#E7DAC5", "#D3C1A6"], curb: ["#FFFFFF", "#C9CDD8"], leaf: ["#A4E07F", "#5DBB5B"], hill: ["#C8EBA6", "#93D07D"], pole: ["#9AA2B6", "#5B6277"] };
const defs = Object.entries(BALLS).map(([n, [a, b, c]]) => `<radialGradient id="${n}" cx=".36" cy=".26" r=".85"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`).join("")
  + Object.entries(LINES).map(([n, [a, b]]) => `<linearGradient id="${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("")
  // blana: marginea pufoasă și firele de deasupra
  + `<filter id="blana" filterUnits="userSpaceOnUse" x="-120" y="-120" width="560" height="560" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".22 .09" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="7" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feColorMatrix in="n" values="0 0 0 0 .3  0 0 0 0 .14  0 0 0 0 .03  0 0 0 1.5 -.68" result="f"/><feComposite in="f" in2="d" operator="in" result="g"/><feMerge><feMergeNode in="d"/><feMergeNode in="g"/></feMerge></filter>
  <filter id="puf" filterUnits="userSpaceOnUse" x="-120" y="-120" width="560" height="560" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".22 .09" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G" result="d"/>
    <feColorMatrix in="n" values="0 0 0 0 .72  0 0 0 0 .4  0 0 0 0 .05  0 0 0 1.1 -.5" result="f"/><feComposite in="f" in2="d" operator="in" result="g"/><feMerge><feMergeNode in="d"/><feMergeNode in="g"/></feMerge></filter>
  <filter id="moale"><feGaussianBlur stdDeviation="5"/></filter>`;
const f = (n) => `fill="url(#${n})"`;
const limb = (d, w, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shadow = (x, y, rx, ry) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#3A2A1A" opacity=".3" filter="url(#moale)"/>`;
const fur = (body) => `<g filter="url(#blana)">${body}</g>`;
const down = (body) => `<g filter="url(#puf)">${body}</g>`; // blana galbenă a lui Lio, mai netedă

// ---------- Lio și Bunicul Urs, din spate; look: 0 = spre stradă, -1 = la stânga, 1 = la dreapta; step: care picior e în aer ----------

const eye = (x, y, r) => `<ellipse cx="${x}" cy="${y}" rx="${r * .8}" ry="${r}" fill="#2A1A12"/><circle cx="${x - r * .25}" cy="${y - r * .35}" r="${r * .34}" fill="#fff"/>`;

// capul lui Lio, cu mijlocul în 0,0 (coama are raza 58)
function lioHead(look) {
  const ring = (r, k) => Array.from({ length: 15 }, (_, i) => `<circle cx="${(r * Math.cos(i * Math.PI / 7.5)).toFixed(1)}" cy="${(r * .92 * Math.sin(i * Math.PI / 7.5)).toFixed(1)}" r="${k}"/>`).join("");
  if (!look) return `${down(`<circle cx="-44" cy="-42" r="19" ${f("fur")}/><circle cx="44" cy="-42" r="19" ${f("fur")}/>`)}${fur(`<g ${f("mane")}>${ring(43, 18)}</g><ellipse rx="55" ry="51" ${f("mane")}/>`)}
    <path d="M-2-47q12 18 0 40M-28-36q-8 20 4 38M28-36q8 20-4 38M-22 16q16 16 30 4M-4 24q14 12 26-4" fill="none" stroke="#4E2A0C" stroke-width="3.500" stroke-linecap="round" opacity=".38"/><path d="M-30-34q12-14 32-14" fill="none" stroke="#F0B570" stroke-width="6" stroke-linecap="round" opacity=".4"/>
    ${fur(`<path d="M-6-52q-4-20 12-20 12 2 6 11-6 5-9-1 0 8-3 10Z" ${f("mane")}/>`)}`;
  return `<g transform="scale(${-look} 1)">${fur(`<g ${f("mane")} transform="translate(9 0)">${ring(43, 18)}</g><ellipse cx="12" rx="52" ry="50" ${f("mane")}/>`)}
    <path d="M36-36q12 18 6 40M54-18q6 18-4 34M22 22q14 8 26-4" fill="none" stroke="#4E2A0C" stroke-width="3.500" stroke-linecap="round" opacity=".38"/>
    ${fur(`<path d="M-2-54q-4-20 12-20 12 2 6 11-6 5-9-1 0 8-3 10Z" ${f("mane")}/>`)}
    <ellipse cx="-20" cy="4" rx="36" ry="39" ${f("fur")}/><circle cx="16" cy="-24" r="16" ${f("fur")}/><circle cx="16" cy="-23" r="9" ${f("pink")}/>
    <ellipse cx="-46" cy="17" rx="21" ry="16" ${f("lap")}/><path d="M-68 8q8-9 17-3-1 10-11 11-7-1-6-8Z" fill="#7A3D28"/><path d="M-57 20q3 9 13 7" fill="none" stroke="#8A4A33" stroke-width="3" stroke-linecap="round"/>
    ${eye(-33, -8, 9.5)}<path d="M-44-22q8-7 17-2" fill="none" stroke="#95561C" stroke-width="4" stroke-linecap="round"/><ellipse cx="-14" cy="14" rx="9" ry="7" fill="#F08A6A" opacity=".45"/></g>`;
}

function bearHead(look) {
  if (!look) return fur(`<circle cx="-42" cy="-38" r="19" ${f("bear")}/><circle cx="42" cy="-38" r="19" ${f("bear")}/><ellipse rx="56" ry="50" ${f("bear")}/>`) + `<path d="M-28-30q12-13 32-13" fill="none" stroke="#E0AE86" stroke-width="7" stroke-linecap="round" opacity=".32"/>`;
  return `<g transform="scale(${-look} 1)">${fur(`<circle cx="-16" cy="-44" r="17" ${f("bear")}/><ellipse rx="54" ry="50" ${f("bear")}/><circle cx="32" cy="-36" r="19" ${f("bear")}/>`)}<circle cx="31" cy="-34" r="10" ${f("muzzle")}/>
    <ellipse cx="-46" cy="13" rx="29" ry="21" ${f("muzzle")}/><path d="M-77 2q10-12 22-4 0 13-13 14-9-1-9-10Z" fill="#2A1A12"/><path d="M-60 18q4 12 18 9" fill="none" stroke="#4A2816" stroke-width="3.500" stroke-linecap="round"/>
    ${eye(-31, -11, 8)}<path d="M-42-25q9-7 18-1" fill="none" stroke="#4A2816" stroke-width="5" stroke-linecap="round"/></g>`;
}

// mijlocul (x), tălpile (y); arm: unde e laba lui dreaptă (cea liberă rămâne pe lângă corp)
function lioBody(x, y, look, step, hand, free = [-46, -52]) {
  const up = (n) => step === n ? -13 : 0;
  return `${down(`${limb(`M${x - 14} ${y - 38}q-30 6-34 16`, 9, "#D99A2B")}<circle cx="${x - 53}" cy="${y - 20}" r="11" ${f("mane")}/>`)}
    ${down(`<rect x="${x - 32}" y="${y - 40 + up(1)}" width="28" height="38" rx="13" ${f("fur")}/><rect x="${x + 4}" y="${y - 40 + up(2)}" width="28" height="38" rx="13" ${f("fur")}/>`)}
    ${down(`${limb(`M${x - 26} ${y - 82}Q${x + free[0] + 4} ${y - 76} ${x + free[0]} ${y + free[1]}`, 21, "#EFB036")}<ellipse cx="${x}" cy="${y - 62}" rx="36" ry="42" ${f("fur")}/>`)}
    ${hand ? down(limb(`M${x + 25} ${y - 84}Q${x + 44} ${y - 90} ${hand[0]} ${hand[1]}`, 21, "#EFB036")) : down(limb(`M${x + 26} ${y - 82}Q${x + 42} ${y - 76} ${x + 46} ${y - 52}`, 21, "#EFB036"))}
    <path d="M${x - 34} ${y - 96}q34 20 68 0l-3 14q-31 16-62 0Z" ${f("scarf")}/><path d="M${x - 5} ${y - 84}l-13 25 16-8 4 17 7-19 15 7-14-23Z" ${f("scarf")}/>
    <g transform="translate(${x} ${y - 138})">${lioHead(look)}</g>`;
}

function bearBody(x, y, look, step, hand) {
  const up = (n) => step === n ? -15 : 0;
  const knit = Array.from({ length: 9 }, (_, i) => `<path d="M${x - 52 + i * 13} ${y - 172}v104" stroke="#24502A" stroke-width="2.500" opacity=".22"/>`).join("");
  return `${fur(`<rect x="${x - 48}" y="${y - 62 + up(1)}" width="42" height="60" rx="19" ${f("bear")}/><rect x="${x + 6}" y="${y - 62 + up(2)}" width="42" height="60" rx="19" ${f("bear")}/><ellipse cx="${x}" cy="${y - 72}" rx="56" ry="38" ${f("bear")}/>`)}
    ${fur(limb(`M${x + 48} ${y - 158}Q${x + 72} ${y - 130} ${x + 66} ${y - 88}`, 31, "#7B4A2B"))}
    ${fur(hand ? limb(`M${x - 48} ${y - 158}Q${x - 72} ${y - 136} ${hand[0]} ${hand[1]}`, 31, "#7B4A2B") : limb(`M${x - 48} ${y - 158}Q${x - 72} ${y - 130} ${x - 66} ${y - 88}`, 31, "#7B4A2B"))}
    <path d="M${x - 40} ${y - 184}q40 14 80 0 22 8 24 34l-4 76q-60 20-120 0l-4-76q2-26 24-34Z" ${f("vest")}/>${knit}<path d="M${x - 60} ${y - 80}q60 20 120 0l1 11q-61 21-122 0Z" fill="#2F6330" opacity=".75"/><path d="M${x - 44} ${y - 178}q-14 8-14 30" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".2"/>
    ${fur(`<circle cx="${x}" cy="${y - 60}" r="13" ${f("bear")}/>`)}<g transform="translate(${x} ${y - 222})">${bearHead(look)}</g>`;
}

const HAND = [138, 214];
const paws = `${fur(`<circle cx="${HAND[0] + 3}" cy="${HAND[1]}" r="19" ${f("bear")}/>`)}<circle cx="${HAND[0] - 7}" cy="${HAND[1] + 3}" r="12" ${f("fur")}/>${limb(`M${HAND[0] - 12} ${HAND[1] - 12}q14-6 22 4M${HAND[0] - 14} ${HAND[1]}q14-5 22 5`, 3, "#4A2816")}`;
// Lio cu ochii în telefon: capul aplecat în profil, pleoapele lăsate, laba ridicată (telefonul e desenul lui, peste laba aceasta)
const reading = () => `${shadow(78, 306, 50, 9)}${shadow(212, 306, 68, 11)}${bearBody(212, 306, 0, 0, HAND)}${lioBody(76, 306, -1, 0, HAND, [-60, -84]).replace("translate(76 168)", "translate(80 170) rotate(-17)")
  .replace(/(<path d="M-44-22)/, `<path d="M-41-9a8.500 10.500 0 0 1 16 0Z" fill="#E9A62C"/><path d="M-41-9h16" stroke="#7A4A10" stroke-width="2.500" stroke-linecap="round"/>$1`)}${paws}`;
const pair = (look, step) => `${shadow(78, 306, 50, 9)}${shadow(212, 306, 68, 11)}${bearBody(212, 306, look, step, HAND)}${lioBody(76, 306, look, step, HAND)}${paws}`;

// ---------- strada: 600 x 540; bordura de la noi e la y = 402, cea de dincolo la y = 214 ----------

const bar = (y, h) => { const half = (at) => 74 + (at - 222) * 0.2; return `<path d="M${300 - half(y)} ${y}h${2 * half(y)}L${300 + half(y + h)} ${y + h}h${-2 * half(y + h)}Z" fill="#fff" opacity=".95"/>`; };
const street = `<rect width="600" height="540" ${f("sky")}/><g fill="#fff" opacity=".9"><circle cx="372" cy="46" r="17"/><circle cx="394" cy="38" r="22"/><circle cx="418" cy="48" r="16"/><rect x="358" y="46" width="72" height="16" rx="8"/><circle cx="60" cy="34" r="12"/><circle cx="78" cy="28" r="16"/><rect x="48" y="34" width="52" height="12" rx="6"/></g>
  <path d="M0 150q110-60 240-22t360-20v90H0Z" ${f("hill")}/><path d="M0 178q160-30 320-8t280-12v44H0Z" ${f("leaf")}/>
  ${image("iconite/1f333", 566, 200, 108)}${image("iconite/1f332", 292, 197, 66)}${image("iconite/1f333", 334, 199, 84)}${image("iconite/1f332", 24, 198, 76)}
  <rect y="190" width="600" height="20" ${f("far")}/><path d="M0 200h600" stroke="#B9A588" stroke-width="1.500" opacity=".6"/><rect y="208" width="600" height="12" ${f("curb")}/>
  <rect y="218" width="600" height="180" ${f("road")}/><rect y="218" width="600" height="9" fill="#2B2F3E" opacity=".25"/>
  <g fill="#fff" opacity=".85">${[8, 78, 148].map((x) => `<rect x="${x}" y="300" width="42" height="6" rx="2"/><rect x="${550 - x}" y="300" width="42" height="6" rx="2"/>`).join("")}</g>
  ${[[226, 12], [250, 14], [277, 16], [306, 18], [337, 20], [370, 22]].map(([y, h]) => bar(y, h)).join("")}
  <rect y="394" width="600" height="17" ${f("curb")}/><path d="M0 411h600" stroke="#8D92A3" stroke-width="2" opacity=".55"/><path d="M100 394v17M300 394v17M500 394v17" stroke="#A9AEBC" stroke-width="2"/>
  <rect y="411" width="600" height="129" ${f("walk")}/><g stroke="#BFA988" stroke-width="2.500" opacity=".55"><path d="M0 446h600M0 490h600"/><path d="M96 411 62 540M198 411 180 540M300 411v129M402 411l18 129M504 411l34 129"/></g>`;

// ---------- semaforul pietonilor ----------

// omulețul din lampă, după ghidul de educație rutieră: cel roșu stă, cel verde merge
const still = (c) => `<circle cy="-34" r="9" fill="${c}"/><path d="M-12-22h24v27h-5l-1 32H-6L-7 5h-5Z" fill="${c}" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>`;
const going = (c) => `<circle cx="2" cy="-35" r="9" fill="${c}"/>${limb("M1-20 0 6", 13, c)}${limb("M-1-18-15-8-17 3M3-18 14-8 21-9", 6, c)}${limb("M-1 6-7 20-18 34M2 6 11 19 15 36", 8, c)}`;
const lamp = (y, on, glow, man) => `<circle cx="128" cy="${y}" r="50" fill="#11131B"/><circle cx="128" cy="${y}" r="46" fill="${on ? glow[0] : "#2A2D3A"}"/>${on ? `<circle cx="128" cy="${y}" r="46" fill="none" stroke="${glow[2]}" stroke-width="4"/>` : ""}<g transform="translate(128 ${y + 4}) scale(.92)">${man(on ? glow[1] : "#4A4E60")}</g><path d="M79 ${y - 12}a50 50 0 0 1 98 0q-49-68-98 0Z" fill="#0B0D13"/>`;
const signal = (red, green, more = "") => `<rect x="66" y="4" width="124" height="248" rx="30" fill="#1B1E29"/><rect x="66" y="4" width="124" height="248" rx="30" fill="none" stroke="#5B6277" stroke-width="5"/>${lamp(70, red, ["#4A0D12", "#FF5B52", "#FF8B80"], still)}${lamp(186, green, ["#0B3D22", "#3DF08A", "#8FFFC0"], going)}${more}`;
const rays = Array.from({ length: 6 }, (_, i) => { const a = (i < 3 ? -28 + i * 28 : 152 + (i - 3) * 28) * Math.PI / 180, x = 128 + 78 * Math.cos(a), y = 186 + 78 * Math.sin(a); return limb(`M${x} ${y}L${x + 20 * Math.cos(a)} ${y + 20 * Math.sin(a)}`, 9, "#1B9E57"); }).join("");

const phone = `<g transform="rotate(14 128 128)"><rect x="68" y="18" width="120" height="220" rx="24" ${f("phone")}/><rect x="80" y="40" width="96" height="170" rx="8" fill="#8FD3FF"/><path d="M80 150q48-46 96 0v52q0 8-8 8H88q-8 0-8-8Z" fill="#7FD98A"/><circle cx="150" cy="72" r="14" fill="#FFE46B"/><rect x="112" y="26" width="32" height="6" rx="3" fill="#0B0D13"/><path d="M84 46l40 0-40 70Z" fill="#fff" opacity=".35"/></g>`;
// căștile peste coama lui Lio, văzute din spate
const phones = `<path d="M34 150Q28 28 128 26t94 124" fill="none" stroke="#A81E2C" stroke-width="22" stroke-linecap="round"/><path d="M38 146Q34 34 128 32t90 114" fill="none" stroke="#FF6F6B" stroke-width="10" stroke-linecap="round"/><rect x="8" y="126" width="48" height="84" rx="23" ${f("band")}/><rect x="200" y="126" width="48" height="84" rx="23" ${f("band")}/>`;

// ---------- Lio în lecțiile de siguranță: ghemuit la cutremur, spune unui adult, cere liniște ----------

const YELLOW = "#EFB036";
const ringOf = (r, k) => Array.from({ length: 15 }, (_, i) => `<circle cx="${(r * Math.cos(i * Math.PI / 7.5)).toFixed(1)}" cy="${(r * .92 * Math.sin(i * Math.PI / 7.5)).toFixed(1)}" r="${k}"/>`).join("");
// capul din față, liniștit, cu mijlocul în 0,0
const faceFront = `${fur(`<g ${f("mane")}>${ringOf(47, 18)}</g><ellipse rx="58" ry="54" ${f("mane")}/>`)}${fur(`<path d="M-6-54q-4-20 12-20 12 2 6 11-6 5-9-1 0 8-3 10Z" ${f("mane")}/>`)}
  <circle cx="-40" cy="-24" r="16" ${f("fur")}/><circle cx="40" cy="-24" r="16" ${f("fur")}/><circle cx="-40" cy="-23" r="9" ${f("pink")}/><circle cx="40" cy="-23" r="9" ${f("pink")}/><ellipse cy="9" rx="43" ry="39" ${f("fur")}/>
  <ellipse cy="27" rx="23" ry="16" ${f("lap")}/><path d="M-10 15q10-5 20 0 0 10-10 12-10-2-10-12Z" fill="#7A3D28"/><path d="M0 27v5M-8 34q8 4 16 0" fill="none" stroke="#8A4A33" stroke-width="3" stroke-linecap="round"/>${eye(-19, 4, 10)}${eye(19, 4, 10)}
  <path d="M-30-10q8-8 18-4M30-10q-8-8-18-4" fill="none" stroke="#95561C" stroke-width="4.500" stroke-linecap="round"/><ellipse cx="-32" cy="21" rx="8" ry="6" fill="#F08A6A" opacity=".45"/><ellipse cx="32" cy="21" rx="8" ry="6" fill="#F08A6A" opacity=".45"/>`;
// un braț: marginea închisă îl desparte de blana de sub el; laba are degetele spre `a`
const arm = (d, w = 24) => down(limb(d, w + 5, "#B9781C") + limb(d, w, YELLOW));
const paw = (x, y, a, r = 17) => `<g transform="translate(${x} ${y}) rotate(${a})">${down(`<ellipse rx="${r + 2}" ry="${r - 1}" fill="#B9781C"/><ellipse rx="${r}" ry="${r - 3}" ${f("fur")}/>`)}<path d="M${r - 9}-5h7M${r - 8} 1h7M${r - 9} 7h7" stroke="#9A5F14" stroke-width="2.500" stroke-linecap="round"/></g>`;
const squat = `${down(`${limb("M170 224q42 4 46-20", 10, "#D99A2B")}<circle cx="217" cy="200" r="12" ${f("mane")}/><ellipse cx="128" cy="196" rx="54" ry="42" ${f("fur")}/>`)}`;
const thighs = [80, 176].map((x) => down(`<ellipse cx="${x}" cy="207" rx="31" ry="28" fill="#B9781C"/><ellipse cx="${x}" cy="206" rx="29" ry="26" ${f("fur")}/><ellipse cx="${x + (x < 128 ? -4 : 4)}" cy="232" rx="28" ry="12" fill="#B9781C"/><ellipse cx="${x + (x < 128 ? -4 : 4)}" cy="231" rx="26" ry="10" ${f("fur")}/>`)).join("");
const WOOD = `<linearGradient id="lemn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D9A06B"/><stop offset="1" stop-color="#A36A3D"/></linearGradient>`;
const underTable = `${WOOD}${shadow(128, 240, 116, 9)}<rect x="36" y="40" width="14" height="178" fill="#7E4F2C"/><rect x="206" y="40" width="14" height="178" fill="#7E4F2C"/>
  <g transform="translate(-1 24) scale(.9)">${squat}<ellipse cx="128" cy="208" rx="30" ry="27" ${f("lap")}/>${thighs}<path d="M84 172q44 26 88 0l-8 20-24 6-12 18-12-18-24-6Z" ${f("scarf")}/><g transform="translate(128 124)">${faceFront}</g>${arm("M80 180Q30 152 46 106T100 62")}${paw(112, 62, 0)}${arm("M176 178Q208 172 228 140", 22)}</g>
  <rect x="8" y="36" width="25" height="204" rx="5" fill="url(#lemn)"/><rect x="212" y="36" width="25" height="204" rx="5" fill="url(#lemn)"/><rect y="14" width="256" height="32" rx="12" fill="url(#lemn)"/><path d="M12 22h232" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".4"/>${paw(219, 146, 0, 19)}`;
const byWall = `<rect width="256" height="226" rx="16" fill="#FFEBC6"/><g stroke="#E7BE7C" stroke-width="3" opacity=".8"><path d="M0 52h256M0 104h256M0 156h256M64 0v52M192 0v52M128 52v52M64 104v52M192 104v52"/></g><rect y="206" width="256" height="18" fill="#fff"/><rect y="222" width="256" height="34" rx="10" fill="#DDAA6E"/>${shadow(128, 243, 92, 8)}
  <g transform="translate(0 2)">${squat}${thighs}<path d="M80 172q48 24 96 0l-4 18q-44 20-88 0Z" ${f("scarf")}/><g transform="translate(128 122)">${lioHead(0)}</g>${arm("M80 186Q14 182 32 142T104 138")}${arm("M176 186Q242 182 224 144T150 152")}${paw(144, 154, 180)}${paw(112, 138, 0)}</g>`;
const tells = `${shadow(78, 306, 50, 9)}${shadow(226, 306, 68, 11)}${bearBody(226, 306, -1)}${lioBody(76, 306, 1)}<path d="M36 14h72q18 0 18 18v18q0 18-18 18h-8l4 20-24-20H36q-18 0-18-18V32q0-18 18-18Z" fill="#fff" stroke="#8A90A3" stroke-width="4" stroke-linejoin="round"/><g fill="#D2661B"><circle cx="48" cy="41" r="7"/><circle cx="72" cy="41" r="7"/><circle cx="96" cy="41" r="7"/></g>`;
const hush = `<g transform="translate(128 112) scale(1.5)">${faceFront}</g>${arm("M196 250Q176 214 142 206", 38)}<g>${down(`${limb("M129 208V158", 24, "#B9781C")}<ellipse cx="136" cy="214" rx="29" ry="25" fill="#B9781C"/><ellipse cx="136" cy="214" rx="26" ry="22" ${f("fur")}/>${limb("M129 208V159", 18, "#FFCF5C")}`)}<path d="M146 202q9 3 10 10M143 214q9 3 10 10" fill="none" stroke="#9A5F14" stroke-width="3" stroke-linecap="round"/></g>`;

const HEAD = "0 0 256 256";
const DRAWINGS = {
  "strada-fundal": [1200, 1080, "0 0 600 540", street],
  "strada-spate": [480, 480, "0 0 320 320", pair(0)], "strada-stanga": [480, 480, "0 0 320 320", pair(-1)], "strada-dreapta": [480, 480, "0 0 320 320", pair(1)],
  "strada-citeste": [480, 480, "0 0 320 320", reading()], "strada-stins": [256, 256, HEAD, signal(false, false)],
  "strada-pas-1": [480, 480, "0 0 320 320", pair(0, 1)], "strada-pas-2": [480, 480, "0 0 320 320", pair(0, 2)],
  "strada-lio": [288, 354, "-14 84 192 236", shadow(76, 306, 50, 9) + lioBody(76, 306, 0)],
  "strada-urs": [330, 480, "110 0 220 320", shadow(212, 306, 68, 11) + bearBody(212, 306, 0, 0, HAND) + fur(`<circle cx="${HAND[0] + 1}" cy="${HAND[1]}" r="18" ${f("bear")}/>`)],
  omuletrosu: [256, 256, HEAD, signal(true, false)], omuletverde: [256, 256, HEAD, signal(false, true)], omuletclipeste: [256, 256, HEAD, signal(false, true, rays)],
  "strada-telefon": [256, 256, HEAD, phone], "strada-casti": [256, 256, HEAD, phones],
  manainmana: [256, 256, "8 6 304 304", pair(0)],
  lioghemuit: [256, 256, HEAD, underTable], lioapara: [256, 256, HEAD, byWall], liospune: [256, 256, "0 0 320 320", tells], lioliniste: [256, 256, HEAD, hush],
  zebra: [256, 256, HEAD, `<clipPath id="colt"><rect x="6" y="6" width="244" height="244" rx="32"/></clipPath><g clip-path="url(#colt)"><g transform="translate(6 6) scale(.678) translate(-120 -146)">${street}</g></g><rect x="6" y="6" width="244" height="244" rx="32" fill="none" stroke="#fff" stroke-width="5"/>`],
};

const chosen = process.argv.slice(3);
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, [width, height, view, body]] of Object.entries(DRAWINGS)) {
  if (chosen.length && !chosen.includes(name)) continue;
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0;background:none"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view}"><defs>${defs}</defs>${body}</svg>`);
  await page.waitForFunction(() => [...document.querySelectorAll("image")].every((i) => i.getBBox().width));
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${process.argv[2]}/${name}.png`, omitBackground: true });
}
await browser.close();
