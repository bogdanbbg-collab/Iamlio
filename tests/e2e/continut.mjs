// Conținutul lecțiilor, strâns la loc din fișierele mici (assets/lectii/), pentru teste.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const json = (built, path) => JSON.parse(readFileSync(join(built, path), "utf-8"));

export function readContent(built) {
  const index = json(built, "assets/lectii/index.json");
  const files = readdirSync(join(built, "assets/lectii")).filter((f) => /-\d-\d\.json$/.test(f)).map((f) => json(built, `assets/lectii/${f}`));
  const lectii = index.lectii.map((l) => ({ ...files.flatMap((f) => f.lectii).find((x) => x.id === l.id), ...l }));
  return {
    index, materii: index.materii, unitati: index.unitati, lectii,
    obisnuite: lectii.filter((l) => !l.ecrane), // cele cu „facts” sau „words”
    pilot: lectii.filter((l) => l.ecrane),
    recapitulari: files.flatMap((f) => f.recapitulari || []),
    replici: Object.assign({}, ...files.map((f) => f.replici || {})),
    cuvinte: Object.assign({}, ...files.map((f) => f.cuvinte || {}))
  };
}
