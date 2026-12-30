// WebKit-ul de test (Playwright pe Linux) își pierde uneori singur procesul de rețea, cu tot cu ce a salvat pagina
// („WebKit encountered an internal error”). Un test se reia o singură dată și DOAR dacă în timpul lui browserul chiar a căzut așa;
// orice altă greșeală, de prima dată, rămâne greșeală. La fel când Firefox sau WebKit rămâne agățat la deschiderea unei pagini:
// ce se agață din vina site-ului se agață și a doua oară.
import { test as run } from "node:test";

export const CRASH = /WebKit encountered an internal error/;
const HUNG = /page\.(goto|reload): Timeout/;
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
      if (CRASH.test(e.message) || (HUNG.test(e.message) && ["firefox", "webkit"].includes(process.env.BROWSER))) count++;
      if (count === before) throw e;
      console.log(`reluat, browserul de test a căzut: ${name}`);
      await body(t);
    }
  });
}
