# Cum se adaugă un joc

Un joc înseamnă **un singur fișier**, `public/assets/jocuri/<id>.json`, cu trei niveluri a câte cinci runde. Codul nu se atinge.
Id-ul, titlul și nivelurile sunt în `../CURRICULUM.md` §4; id-ul e definitiv (litere mici, fără diacritice, nu se termină cu -1, -2…).

1. Scrie fișierul (cel mai simplu model: `toba.json`; cu lucruri și variante: `hraneste.json`).
2. `python3 scripts/lectii.py` — îl pune în meniu (`index.json`, la coadă; ordinea se poate muta de mână) și îi pregătește vocile.
3. `python3 scripts/verifica_jocuri.py <id>` — trebuie să scrie `[OK]`.
4. `python3 scripts/stories.py stage && LECTII=0 node --test tests/e2e/jocuri.test.mjs` — testele joacă singure fiecare nivel al fiecărui joc,
   pe toate ecranele. Apoi privește capturi din fiecare nivel. Vocile se fac singure la publicare.

## Fișierul

    {"jocuri": [{"id", "age": "3-4", "title", "icon", "scene", "color": "#FFE0B8", "niveluri": [{"titlu", "runde": […]}, {…}, {…}]}],
     "lucruri": {"mar": ["🍎", "măr"], "rosu": ["@forma cerc rosu", "roșu", "rosu"]},
     "seamana": [["mar", "rosie"]], "replici": {"toba-regula": "Bate la fel!"}, "laude": ["bun-1"]}

- `runde` are **cinci locuri**: o rundă sau `{"cate": 2, "din": [runde…]}`, din care se iau 2 la întâmplare. Mai multe decât se joacă
  înseamnă că jocul e altul de fiecare dată.
- `lucruri`: `id: [imaginea, numele citit de cititorul de ecran, numele replicii spuse la atingere (dacă are)]`. Imaginea: un emoji cu
  iconiță 3D sau un desen: `@forma <cerc|patrat|triunghi|stea|inima> [culoarea] [mic|mijlociu]`, `@degete 7`, `@ceas 3:30`, `@bani 5 1`.
- `seamana`: ce se confundă nu apare niciodată în aceeași rundă. Un lucru stă într-un singur grup.
- **Replici**: `say` (cerința), `apoi` și `gata` (lauda rundei) sunt fie un text (primește singur voce și nume: `<joc>-n2-3`), fie numele unei
  replici din `replici` sau din `assets/jocuri-replici.json` (`"say": "numara"`). `say` are cel mult 95 de semne. `tts` = cum se citește titlul.
- `scene`: apus, gradina, iarna, lac, padure, pajiste, toamna.
- `vechi: true` au **doar** cele nouă jocuri de dinaintea nivelurilor: nivelul 1 al lor își ține stelele sub numele de atunci
  (`animale`, nu `animale-1`), ca stelele strânse să nu se piardă. Un joc nou nu îl primește.

## Felurile de runde (`mec`)

| `mec` | Câmpuri |
|---|---|
| `hraneste` | `vrea`: unul sau două lucruri, `cate`: câte se văd; la două, `apoi` = ce spune Lio între ele |
| `alege` | `buna`, `cate`, `rele` (fără ea, celelalte lucruri), `pic` = imaginea de sus. Variantele: lucruri sau texte scurte (cele de peste 3 semne se așază unul sub altul). `scrie`: textul de pe ecran, când replica ar da răspunsul |
| `loc` | `piese`: 2–4 lucruri, `casa`: `umbra` sau `cos` (coșul de culoarea piesei) |
| `numara` | `ce`, `cate`, `printre`: [alt lucru, câte], `zeci`: câte cutii pline, `min`, `max` |
| `perechi` | `din`, `cate` perechi (2–6), `litere: true` = imaginea cu prima ei literă |
| `cuvant` | `cuvant` (3–8 litere mari), `pic`, `inPlus`: litere care nu sunt în cuvânt. Textul de pe ecran nu spune cuvântul; vocea, da |
| `socoteste` | `calcul`: „7 + 5”, „12 - 4”, „3 x 4” |
| `sir` | `model`: „ABABAB” (ultima e cea cerută) și `din`; sau `sir`, `buna`, `rele` |
| `cos`, `ordine` | `groups` / `items`, ca `sort` și `order` din lecții |
| `urma`, `ceas`, `scena`, `labirint`, `ritm`, `sufla`, `degete`, `piata`, `taie` | exact ca în lecții: `../lectii-valul-2/SPEC.md` |

Un fel nou de rundă se înregistrează în `assets/js/runde.js` (sau `mecanici.js`, dacă îl folosesc și lecțiile) cu
`add("nume", function (o, tools, done) {…})` și primește o verificare în `KINDS` din `scripts/verifica_jocuri.py`.

## Ce nu poate verifica scriptul

- Un singur răspuns bun: niciun alt lucru din variante nu se potrivește cu cerința („Ne dă lapte” nu merge cu oaia alături).
- Greșeala nu pedepsește; după două, răspunsul bun strălucește (o fac deja toate felurile de runde).
- Nivelul 3 e **altfel**, nu doar mai mult: o regulă nouă, două reguli deodată, ceva de ținut minte.
- Stânga și dreapta sunt ale lui Lio, iar iconița care merge pe un drum privește încotro merge (`intors`).
- `animale`, nivelul 3: curriculumul cerea „numai sunetul”. Nu avem sunete adevărate de animale și nu inventăm unele, așa că nivelul e
  din ghicitori („Toarce când o mângâi. Cine e?”). Când vom avea înregistrări, se pot adăuga.
