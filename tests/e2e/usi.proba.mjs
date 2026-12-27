// Probă temporară: ușile de pe prima pagină, de multe ori, sub încărcare.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const N = process.env.BROWSER, engine = createRequire(import.meta.url)("playwright")[N], B = "http://127.0.0.1:9777";
const php = spawn("php", ["-S", "127.0.0.1:9777", "-t", "build/site"], { stdio: "ignore", env: { ...process.env, PHP_CLI_SERVER_WORKERS: "4" } });
await new Promise((r) => setTimeout(r, 1500));
const b = await engine.launch();
let done = 0, bad = 0;
const end = Date.now() + 240000;
await Promise.all([1, 2, 3, 4, 5].map(async (w) => {
  while (Date.now() < end) {
    const c = await b.newContext({ viewport: { width: 390, height: 664 }, reducedMotion: "reduce", bypassCSP: true });
    const p = await c.newPage();
    const log = [];
    await p.addInitScript(() => { for (const t of ["pointerdown", "mousedown", "mouseup", "click"]) addEventListener(t, (e) => console.log("EV", t, Math.round(performance.now()), e.target.className || e.target.tagName, Math.round(e.clientX), Math.round(e.clientY), e.defaultPrevented), true); addEventListener("pagehide", () => console.log("EV pagehide")); });
    p.on("console", (m) => log.push(m.text())); p.on("requestfailed", (r) => log.push("FAIL " + r.url() + " " + r.failure()?.errorText));
    p.on("request", (r) => { if (r.isNavigationRequest()) log.push("NAV " + r.url()); });
    try {
      for (const s of ["jocuri", "invata"]) {
        await p.goto(`${B}/`); log.push("goto gata");
        await p.click(`.door-${s}`); log.push("click gata"); done++;
        await p.waitForURL(`**/${s}/`, { timeout: 12000 }).catch(async () => { bad++; console.log("RATEU", w, s, p.url(), JSON.stringify(log.slice(-14)), await p.evaluate((x) => { const r = document.querySelector(".door-" + x)?.getBoundingClientRect(); return [document.readyState, r?.left, r?.top, r?.width, r?.height, scrollY]; }, s)); });
        await p.goBack(); await p.waitForURL(`${B}/`, { timeout: 12000 }).catch(() => log.push("înapoi ratat"));
      }
    } catch (e) { console.log("EROARE", e.message.split("\n")[0]); }
    await c.close();
  }
}));
console.log("REZULTAT", N, "încercări", done, "rateuri", bad);
await b.close(); php.kill();
