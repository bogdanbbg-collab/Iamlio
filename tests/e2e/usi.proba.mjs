// Probă temporară: ușile de pe prima pagină, de multe ori, sub încărcare.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const N = process.env.BROWSER, engine = createRequire(import.meta.url)("playwright")[N], B = "http://127.0.0.1:9777";
const W = process.env.SERVER || "php";
const php = W === "php" ? spawn("php", ["-S", "127.0.0.1:9777", "-t", (process.env.SITE || "build/site")], { stdio: "ignore", env: { ...process.env, PHP_CLI_SERVER_WORKERS: "4" } })
  : spawn("python3", ["-m", "http.server", "9777", "--bind", "127.0.0.1", "-d", "build/site"], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1500));
const b = await engine.launch();
let done = 0, bad = 0;
const end = Date.now() + 120000;
await Promise.all([1, 2, 3, 4, 5].map(async (w) => {
  while (Date.now() < end) {
    const c = await b.newContext({ viewport: { width: 390, height: 664 }, reducedMotion: "reduce", bypassCSP: true });
    const p = await c.newPage();
    const log = [];
    await p.addInitScript(() => { for (const t of ["pointerdown", "mousedown", "mouseup", "click"]) addEventListener(t, (e) => console.log("EV", t, Math.round(performance.now()), e.target.className || e.target.tagName, Math.round(e.clientX), Math.round(e.clientY), e.defaultPrevented), true); addEventListener("pagehide", () => console.log("EV pagehide")); });
    p.on("console", (m) => log.push(m.text())); p.on("requestfailed", (r) => log.push("FAIL " + r.url() + " " + r.failure()?.errorText));
    const open = new Map(); const wait = (r) => open.set(r, Date.now());
    p.on("request", wait); for (const t of ["requestfinished", "requestfailed"]) p.on(t, (r) => open.delete(r));
    p.on("request", (r) => { if (r.isNavigationRequest()) log.push("NAV " + r.url()); });
    try {
      for (const s of ["jocuri", "invata"]) {
        await p.goto(`${B}/`); log.push("goto gata");
        await p.click(`.door-${s}`); log.push("click gata"); done++;
        await p.waitForURL(`**/${s}/`, { timeout: 12000 }).catch(async () => { bad++;
          const item = s === "jocuri" ? '.tile[data-game="animale"]' : '.lesson[data-lesson="opuse"]';
          const works = await p.click(item, { timeout: 5000 }).then(() => p.waitForSelector("#game:not([hidden]) #area button", { timeout: 5000 })).then(() => "MERGE", (e) => "NU MERGE " + e.message.split("\n")[0]);
          await p.goBack({ waitUntil: "commit", timeout: 5000 }).catch(() => {});
          console.log("STARE", works); console.log("RATEU", w, s, p.url(), "ÎN AȘTEPTARE", JSON.stringify([...open].map(([r, at]) => [r.url().slice(21), r.resourceType(), Date.now() - at])), "LOG", JSON.stringify(log.slice(-3).map((l) => l.slice(0, 90))), await p.evaluate((x) => { const r = document.querySelector(".door-" + x)?.getBoundingClientRect(); return [document.readyState, document.title, [...document.images].filter((i) => !i.complete).map((i) => i.src), document.fonts.status, performance.getEntriesByType("resource").filter((e) => !e.responseEnd).map((e) => e.name)]; }, s)); });
        await p.goBack(); await p.waitForURL(`${B}/`, { timeout: 12000 }).catch(() => log.push("înapoi ratat"));
      }
    } catch (e) { console.log("EROARE", e.message.split("\n")[0]); }
    await c.close();
  }
}));
console.log("REZULTAT", N, process.env.SITE || "acum", "încercări", done, "rateuri", bad);
await b.close(); php.kill();
