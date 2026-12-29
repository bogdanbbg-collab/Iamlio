// WebKit-ul de test (Playwright pe Linux) își pierde uneori singur procesul de rețea, cu tot cu ce a salvat pagina
// („WebKit encountered an internal error”). Un test se reia o singură dată și DOAR dacă în timpul lui browserul chiar a căzut așa;
// orice altă greșeală, de prima dată, rămâne greșeală.
import { test as run } from "node:test";

export const CRASH = /WebKit encountered an internal error/;
let count = 0;
export const crashes = () => count;
export const crashed = () => { count++; };
export const watch = (p) => p.on("requestfailed", (q) => { if (CRASH.test(q.failure()?.errorText)) count++; });

export function test(name, options, body) {
  if (typeof options === "function") return test(name, {}, options);
  return run(name, options, async (t) => {
    const before = count;
    try {
      await body(t);
    } catch (e) {
      if (CRASH.test(e.message)) count++;
      if (count === before) throw e;
      console.log(`reluat, browserul de test a căzut: ${name}`);
      await body(t);
    }
  });
}
