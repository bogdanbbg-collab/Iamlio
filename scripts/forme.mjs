// Iconițele cu forme simple (cercuri, pătrate, triunghi), desenate de noi în stilul celorlalte: plate, cu margine rotunjită
// și lumină de sus, ca un cerc să nu pară minge. Rulare: node scripts/forme.mjs <folder> (PNG 256×256).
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
await browser.close();
