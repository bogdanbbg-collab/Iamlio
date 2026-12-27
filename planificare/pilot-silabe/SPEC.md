# Pilotul de silabe: cum se citește `continut.json`

Pentru cine face motorul. Aici sunt doar date; codul site-ului nu e atins. Tehnica e în `../METODA-LUI-LIO.md`, planul în `../CURRICULUM.md`.
După orice schimbare: `python3 planificare/pilot-silabe/verifica.py` (trebuie `[OK]`).

## Părțile fișierului

| Cheia | Ce e |
|---|---|
| `lectii` (12) | `id` definitiv, `varsta`, `unitate`, `titlu`, `iconita`, `scena`, `ecrane`, `laFinal`. `silabe` are `idExistent`: își păstrează stelele |
| `recapitulari` (3) | câte 5 id-uri de ecrane din unitate, cu aceleași înregistrări |
| `jocuri` (3) | 3 niveluri a câte 5 runde; `intro` se aude la începutul nivelului. Rundele au forma ecranelor, fără `faza` |
| `ritual`, `tehnica` | începutul, sfârșitul, versurile, varianta `scurt` |
| `instructiuni`, `treceri`, `laTacere`, `aDouaGreseala`, `laude` | replici comune |
| `parinti` (3) | cartonașul fiecărei unități; numai text, fără voce |
| `cuvinte` (146) | banca: silabe, regulă, imagine, surse, fișierele de sunet |
| `sunete` (38) | silabele spuse de vagoane la TREN |
| `imaginiLipsa` | ce trebuie desenat sau copiat; `optional` = merge și fără |

**Orice replică** e `{ "text", "tts"? }`: `text` se scrie în balon; `tts` se trimite la voce. Fără `tts`, se trimite `text`.

## Un ecran

`id`, `faza`, `mecanica`, `cuvant`?, `linie`, `imagine` (emoji sau `null`), `corect`, `gresite`, `laGreseala`, uneori `imagineDupa` (apare după răspuns).

- `eu`: Lio arată singur; `corect` spune ce arată. Fără greșeli, cu „Am înțeles ▶”.
- `impreuna`: Lio bate odată cu copilul (la PUNTE, primul loc bun clipește).
- `singur`: Lio tace. Cuvintele nu au fost arătate înainte în lecție.
- `provocare`: ultima probă. `treceri` se aud când se schimbă faza.

**La greșeală, la fel peste tot:** prima dată se aude `laGreseala` (altă explicație decât întrebarea) și copilul reia. A doua oară se aude una din `aDouaGreseala`, Lio face pasul împreună cu copilul, răspunsul bun e marcat și se merge mai departe. Nimeni nu rămâne blocat.
**La reușită:** `sil-…` (dacă există), `cuv-…`, apoi o laudă. Replica `linie` nu dă răspunsul.

**Încheierea (`dupa`, `{text, tts}`):** la unele ecrane BATE se aude după reușită, înainte de ecranul următor (fișierul `<id>-d`).
„Ascund… X… și rămâne… Y” sau „Fără… X… rămâne… Y”: maimuța acoperă silabele ascunse, iar Lio bate ce urmează după „rămâne…”, deci
ce rămâne trebuie să fie chiar sfârșitul cuvântului. „Se aude… sa.” bate prima silabă. Fără tiparul acesta, replica doar se spune.
**Laudele (`laude[].pentru`):** mecanicile la care se potrivește lauda; fără câmp, merge oriunde.
**`ritual.….scurt.versuri`:** ce se scrie pe ecran la varianta scurtă; fără el, se scrie `text`.

| Mecanica | `corect` | `gresite` | De știut |
|---|---|---|---|
| BATE | numărul de bătăi | numere vecine; orice alt număr e greșit | Se judecă după circa 1,5 s fără atingeri (2,5 s la 3–4 ani). `ascunde`: silabele de care se face abstracție; `corect` e deja calculat fără ele |
| ALEGE | un cuvânt, un număr sau un text | celelalte variante | `variante`: `imagini` (iconița din bancă), `urme` (N urme de labă 🐾, nu cifre), `text` (doar 7–8 ani). La `leu`, varianta bună se arată mutată întreagă pe rândul următor (`explicatieCorect`) |
| COȘ | două grupe `{eticheta, cuvinte}` | celălalt coș | Când apare, fiecare cuvânt se aude; la greșeală, întâi `sil-…` al lui, apoi `laGreseala` |
| PERECHI | perechi; `[cuvânt, număr]` = imagine și urme | altă pereche | Cartonașe cu fața în sus, nu memorie. La atingere se aude `cuv-…` |
| PUNTE | după a câta literă cade puntea | celelalte locuri | `mod: silabe` cere toate punțile; `mod: rand` cere una, cu instrucțiunea `PUNTE-rand`. `incap` = câte semne mai au loc pe rând, cu liniuță cu tot |
| TREN | silabele în ordine | altă ordine | `vagoaneInPlus` rămâne în gară. Fiecare vagon își spune silaba la atingere: la 5–6 ani nu trebuie citit |

Stelele, amestecarea variantelor și reluarea după reîncărcare: ca în `joaca.js`. La ALEGE cu imagini și la PERECHI (3–6 ani), Lio numește întâi imaginile pe rând; la ALEGE, apăsarea lungă spune cuvântul. „… la fel ca ba-lon?” arată și imaginea cuvântului comparat.

## Vocea

**Scrierea.** O silabă izolată se scrie cu literă mică, urmată de „… ”: „Pisica merge tiptil… pi… si… că.” `voce.py` taie deja la „…” și pune 0,7 s de liniște, deci fiecare silabă iese separat, fără cod nou. Nu punem cratimă (poate fi citită legat), nici punct după silabă (poate părea prescurtare), nici majuscule (pot fi citite pe litere sau ca cifre romane: VI, LI, MI).

**Fișierele.** `cuv-…` = cuvântul întreg; `sil-…` = cuvântul rar; `vagon-…` = o silabă. În nume, ă→ax, â/î→ix, ș→sx, ț→tx, ca „ta” și „tă” să nu se suprapună.

**Momentele bătăilor.** Laba trebuie să bată odată cu vocea. `voce.py` știe deja momentul fiecărei bucăți; pentru `sil-…` ele trebuie salvate în manifest.

**De ascultat de un om:** toate `sil-…` și `vagon-…`; întâi cele cu `deAscultat` (vocale singure, `oa`, `ie`, `ii`, `cea`, `ghioz`). La 7–8 ani, replicile cu litere mari singure („N rămâne”): numele literelor trebuie spuse la fel peste tot. Dacă o silabă iese greșit: se schimbă doar `tts`, nu `text`.

**Loturile Gemini.** `loturi.py` ocolește azi doar fișierele `silabe-N.mp3` și textele cu „… literă”. Regula trebuie extinsă la `sil-`, `cuv-` și `vagon-`: verificarea prin transcriere nu poate judeca o silabă.

## Silabele: de unde știm

`confirmat`: **deplin** = despărțirea întreagă e indicată de DOOM 3 sau coincide cu Wikționarul (la cuvintele cu o silabă: o singură vocală în transcriere). **prin regulă** = cuvântul e în DOOM 3 fără mențiunea „desp.”; îndrumările DOOM 3 spun: „Nu se dau indicațiile de despărțire când aceasta se face după reguli” (<https://doom.lingv.ro/indrumari>). `surse` arată exact ce s-a găsit. Wikționarul e scris de voluntari; DOOM 3 e sursa oficială.

Căutând, am scos cuvinte la care intuiția greșește sau există două despărțiri: **autobuz** (a-u-to-buz), **vioară** (vi-oa-ră), **zmeură** (zme-u-ră), **ghiocel** (ghi-o-cel), **elicopter** (-cop-ter sau -co-pter). Atenție la `che-ghi` din lotul 2, care folosește „ghiocel”.

La capăt de rând nu lăsăm o vocală singură. E convenția școlii; DOOM 3 o permite la începutul cuvântului numai „când este absolut necesar”.

## Imaginile

Lio spune mereu numele imaginii, deci `notaImagine` (de exemplu crab, care poate fi numit „rac”) nu blochează nimic. Fără imaginea ei, o iconiță din `imaginiLipsa` apare ca emoji obișnuit al telefonului. Cele două poziții ale lui Lio (labe depărtate, labe lipite) sunt singurele cu adevărat necesare.

## Dacă se schimbă ceva

Id-urile sunt definitive după publicare. Un cuvânt nou intră întâi în `cuvinte`, cu sursă; `verifica.py` recalculează despărțirea din reguli și refuză la 3–6 ani diftongii, ce/ci/ge/gi/che/chi/ghe/ghi și -i șoptit.
