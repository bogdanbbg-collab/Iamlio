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
| `alege` | `buna`, `cate`, `rele` (fără ea, celelalte lucruri), `pic` = imaginea de sus. Variantele: lucruri sau texte scurte (cele de peste 3 semne se așază unul sub altul). `scrie`: textul de pe ecran, când replica ar da răspunsul. `lipsa`: „um_relă” = cuvântul de sub imagine, fără o literă; variantele sunt litere, iar la reușită cuvântul se vede întreg. `umbra`: `sus` = se vede umbra („A cui e?”), `jos` = se aleg umbre |
| `loc` | `piese`: 2–4 lucruri, `casa`: `umbra` sau `cos` (coșul de culoarea piesei) |
| `cutii` | `cutii`: 2–3 cutii `{"semn": lucru sau "culoare": "rosu", "ce": [1–3 lucruri]}`, 3–6 lucruri în total. `altfel` = aceleași lucruri după altă regulă (culoare, apoi fel, sau invers), cu `apoi` = replica ei |
| `puzzle` | `poza`: „stories/<poveste>/images/coperta.webp”, `coloane` 2–3, `randuri` 1–3. Poza se vede ștearsă pe tablă; cu `model: true`, tabla e goală, iar poza mică stă alături |
| `diferente` | `tablou` (din `tablouri`), `cate`: 3–7 diferențe, `altfel`: `{lucru: ce se schimbă}` sau `false` = lipsește; cel puțin una în plus, ca jocul să fie altul de fiecare dată. O schimbare de culoare se vede și fără roșu sau verde (testul verifică) |
| `numara` | `ce`, `cate`, `printre`: [alt lucru, câte], `zeci`: câte cutii pline, `min`, `max` |
| `perechi` | `din`, `cate` perechi (2–6), `litere: true` = imaginea cu prima ei literă; `sunet: true` = cuvântul spus de Lio cu imaginea lui |
| `perechi`, auzite | `legate`: [[lucru, lucru], …], din care se iau `cate`; `dupa`: `rima` sau `sunet` (același prim sunet); `fata: true` = cartonașele se văd de la început. Fiecare lucru are replica lui |
| `cuvant` | `cuvant` (3–8 litere mari), `pic`, `inPlus`: litere care nu sunt în cuvânt. Textul de pe ecran nu spune cuvântul; vocea, da |
| `socoteste` | `calcul`: „7 + 5”, „12 - 4”, „3 x 4” |
| `sir` | `model`: „ABABAB” (ultima e cea cerută) și `din`; sau `sir`, `buna`, `rele` |
| `cos`, `ordine` | `groups` / `items`, ca `sort` și `order` din lecții |
| `urma`, `ceas`, `scena`, `labirint`, `ritm`, `sufla`, `degete`, `piata`, `taie`, `salturi`, `tren`, `strada` | exact ca în lecții: `../lectii-valul-2/SPEC.md` |

`tablouri` (la `diferente`): `{id: {"fundal": imaginea din lume/, "lucruri": {id: {pic, nume, x: mijlocul, y: jos, h: înălțimea}}}}`, pe 600 x 400
de unități, desenate în ordinea din listă. La nevoie: `lat` = lățimea față de înălțime, `sus: true` = zboară sau stă pe ceva (fără umbră pe jos),
`intors`, `rotit` și `culoare` (în grade). Departe = mai sus și mai mic. Ce stă pe altceva (tortul pe masă) nu rămâne în aer: sprijinul nu lipsește.
Că fiecare diferență se vede, că nu e alta nedorită și că încape degetul (44 px) spun scriptul și testul „diferențe”; că e frumos, ochiul tău.

Un fel nou de rundă se înregistrează în `assets/js/runde.js` (sau `mecanici.js`, dacă îl folosesc și lecțiile) cu
`add("nume", function (o, tools, done) {…})` și primește o verificare în `KINDS` din `scripts/verifica_jocuri.py`.

## Ce nu poate verifica scriptul

- Un singur răspuns bun: niciun alt lucru din variante nu se potrivește cu cerința („Ne dă lapte” nu merge cu oaia alături).
- Greșeala nu pedepsește; după două, răspunsul bun strălucește (o fac deja toate felurile de runde).
- Nivelul 3 e **altfel**, nu doar mai mult: o regulă nouă, două reguli deodată, ceva de ținut minte.
- Stânga și dreapta sunt ale lui Lio, iar iconița care merge pe un drum privește încotro merge (`intors`).
- Umbrele: scriptul respinge siluetele aproape la fel (🐻 și 🐼), dar tot cu ochiul se vede dacă un copil le deosebește sigur.
- Rimele și primul sunet: scriptul compară literele; că se aud la fel, cu tot cu accent, o spune cine citește cu voce tare.
- Puzzle: nicio piesă nu e doar cer sau doar iarbă, ca să nu semene două între ele.
- `tren`: o singură ordine corectă (litera mare arată începutul); dacă mai e una bună, se scrie în `altele`.
- `ureche`, nivelul 1: curriculumul cerea perechi de sunete. Nu avem sunete adevărate, așa că Lio spune cuvinte, iar copilul le caută imaginea.
- `animale`, nivelul 3: curriculumul cerea „numai sunetul”. Nu avem sunete adevărate de animale și nu inventăm unele, așa că nivelul e
  din ghicitori („Toarce când o mângâi. Cine e?”). Când vom avea înregistrări, se pot adăuga.
