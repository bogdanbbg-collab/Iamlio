# Valul 2: lecții obișnuite la toate materiile

Lecțiile din `../CURRICULUM.md` care se pot face bine cu piesele existente: explicație, întrebare cu variante, două coșuri
(`sort`), așezare în ordine (`order`), iar la engleză cuvinte cu ascultare (`words`). Restul așteaptă mecanica lor.

## Ce se scrie

Lecțiile noi se adaugă în `public/assets/lectii/<materie>-<vârstă>.json`, în `lectii`, în ordinea din curriculum. Cele care
există (✅ sau cu `sursa`) nu se ating. Id-ul, titlul și unitatea sunt cele din curriculum; id-urile sunt definitive.

    {"id","age","subject","unit","title","icon","scene", "facts":[…], "sort":{…} sau "order":{…}}

- `facts`: **6 noțiuni; la 3–4 ani 4**. Fiecare: `pic` (imaginea explicației), `teach`, `ask`, `options` (**prima e cea bună**; site-ul
  le amestecă), `askPic` opțional (ce se vede la întrebare; fără el, întrebarea are doar text și voce).
- `words` (engleză): `{pic, en, ro}`; 4 sau 6 la 3–4 ani, 6 în rest. La 3–6 ani copilul aude cuvântul și alege imaginea dintre celelalte `pic` ale
  lecției, deci **imaginile trebuie să nu se poată confunda**. `en` are doar litere, spații și apostrof. Un cuvânt folosit în două lecții are
  aceeași traducere peste tot. `scris` (opțional) = cum se vede pe ecran, când diferă doar prin literă mare sau semne: `en` „how are you”, `scris` „How are you?”; vocea spune tot `en`.
  Tot opțional: `grup` = literele care se citesc împreună („sh”), colorate pe buton, și `nota` = ce e de băgat de seamă la cuvânt (cel mult 60 de semne, fără
  sunete izolate: „Primele două litere sună ca la ciocolată.”), spusă după el. `sort` cu `rostit: true` = Lio spune fiecare cuvânt de sortat (cuvinte
  predate în vreo lecție), iar `scris` = ce se vede în balon, când `ask` e altfel pentru voce. Singura lecție cu șapte cuvinte e `en-zile`.
- `sort`: `{"ask", "groups":[{"name":"🌊 În apă","items":[…3]}, {…3}]}`. `order`: `{"ask","items":[…3–6 în ordinea corectă]}`.
- `practica` (opțional, în locul lui `sort`/`order` sau înaintea lor): 2–5 ecrane cu mecanică, `{"mec", "say", …}`, jucate după întrebări. `say`
  (cel mult 95 de semne) primește voce ca `<lecție>-p<n>`. Mecanicile sunt în `public/assets/js/mecanici.js` (cum se adaugă una: comentariul
  de la început), iar câmpurile lor le verifică `PRACTICE` din `scripts/verifica_lectii.py`:
  - `urma`: `semn` = o literă sau o cifră de scris cu degetul (ori două, una lângă alta). Trăsăturile sunt în `SIGNS`.
    `ajutor` (opțional): `punct` = fără săgeată și puncte, doar cel verde, de pornire; `memorie` = litera se ascunde când începe scrisul și se mai arată
    când copilul îl atinge pe Lio (nu și când Lio repetă singur, din liniște: exercițiul rămâne din memorie). După două încercări fără spor, trăsătura de acum primește tot ajutorul.
    În loc de `semn`, un drum: `drum` (drept, cade, coboara, urca, pod, vale, cotit, ocol, val, valuri, bucla, spirala, desfasurata; vezi `ROADS`), `cine`
    merge pe el și `spre` ce; `lat`: true = drum mai lat; `intors`: true = iconița privește spre stânga și se întoarce.
    Colțurile gurii (`coltunu`, `coltdoi`, `colttrei`, `coltpatru`, fără `spre`) se desenează peste gura mare, iar pe unde a trecut periuța rămâne spumă.
  - `cantar`: balanța; `greu` și `usor` = [imaginea, numele articulat]; „_” în fața imaginii = desenată mai mică. Diferența de greutate e una pe care o știe orice copil.
  - `perechi`: `intelesuri` = 2 sau 3 perechi [imaginea, ce înseamnă, ce se vede în ea (pentru cititorul de ecran, fără răspuns)], pe cartonașe cu fața în sus.
  - `ceas`, de potrivit: `ora` „3:30”, `start` „3:00” (cu cel mult 30 de minute înainte), `pas` 5 sau 15; `en` = un cuvânt din `words`, auzit după replică.
  - `ceas`, de citit: `ora` și `variante` (prima e cea bună). `ceas`, de găsit: `ceasuri` = 2–4 ore scrise ca 3:30 (prima e cea cerută), fiecare pe ceasul ei.
  - `scena`: `scena` = imaginea mare, `loc` = locul de atins (amândouă din `SCENES`); `en` ca la ceas. Scenele: camera, odaie, curte, copil, copil-en,
    lio, lio-fata, lio-spate, europa. În camera, odaie și curte, `cine` = cine se ascunde (lio, mia, pufi, hopi). Desenele lor: `scripts/desene_scene.mjs`.
  - `labirint`: `harta` = 3–5 rânduri de semne („.” drum, „#” copac, S plecarea, T sosirea, cifre = capete de drum greșite, alte litere mari =
    clădiri), `semne` = imaginea fiecărei litere și cifre, `spre` = încotro privește la început, `cine` = lio sau masina (la `pasi`: lio, mia, pufi, hopi). `cum`: `pasi` (săgeți sau
    atins pătratul vecin), `intoarceri` (la stânga, înainte, la dreapta, din perspectiva lui Lio), `comenzi` (întâi șirul, apoi pornește; `locuri`).
    `aduna`: „LIO” = 2–5 litere diferite, de strâns în ordine; pe hartă sunt scrise mic (l, i, o), iar sosirea se deschide după ultima
    (cine încearcă mai devreme nu greșește: pulsează litera care urmează).
    `decor`: „mare” (la `intoarceri` și `comenzi`) = hartă de navigat: drumul e apă limpede, Lio stă în barcă, iar „#” sunt insule, stânci și recife.
    `plan` (la `comenzi`): un șir gata scris, care nu ajunge la sosire: copilul îl pornește, vede unde se oprește și îl repară.
    Dacă sosirea și un capăt greșit au aceeași imagine, replica (sau `en`) spune încotro.
  - `ritm`: `ritm` = 1–10 bătăi: `T` tare, `t` încet, `-` pauză, `.` bate prietenul din `prieten` („@mia”), iar copilul așteaptă. `tacere: true` = pauza trebuie ținută (altfel trece singură). `numar`: true =
    Lio numără; `pic` = ce se atinge în loc de tobă. Nu se măsoară viteza și nimic nu e greșit; `say` spune ce face copilul.
  - `sufla`: `forma` „floare” sau „nor”. Trei respirații, fără microfon și fără ținut respirația; „Mai departe” merge oricând. Nu promite că trece supărarea.
  - `degete`: `tinta` = câte degete să fie sus, `start` = câte sunt la început (diferit de `tinta`).
  - `piata`: `marfa` [["🍎", 3]] (1–2 produse, lei întregi), `bani` = 2–4 bancnote din portofel, crescător. Cu `platit` (o bancnotă), copilul e
    vânzătorul și pune restul. Suma trebuie să iasă din cel mult 5 bancnote. Se folosesc doar 1, 5, 10, 20, 50, 100 de lei; monede de un leu nu există.
    Cu `buget`: `marfa` are 3–4 produse [["🍎", 8, "mere"], …], iar copilul alege `cate` dintre ele, care costă împreună exact bugetul (o singură alegere bună).
  - `taie`: `forma` „turta” sau „pizza”, `parti` 2 sau 4, `prieteni` = 2–4 dintre lio, mia, pufi, hopi, ca fiecare să primească la fel.
  - `salturi`: Lio sare pe linia numerelor, de la `de` la `pana`, din `pas` în `pas` (3–6 sărituri, numere până la 100); `semn` = emoji-ul de la
    capăt; `treapta` = din cât în cât sunt pietrele (1; la salturi de zece, 5), cel mult 21 de pietre. Cu `lipsa` se văd doar numerele pe care a
    sărit, iar acela lipsește și se alege din trei; aici `pas` poate fi și negativ (înapoi).
  - `tren`: `fraza` = o propoziție de 3–6 cuvinte, ale cărei vagoane se pun în ordine. `finaluri` = semnul de la sfârșit e și el un vagon: ["."] sau, de
    ales, ["?", "!"]; fără el, semnul vine singur la final. `altele` = alte ordini la fel de corecte. `pic` = imaginea de sus. Replica nu spune propoziția.
  - `citeste`: copilul citește singur, iar vocea confirmă abia după. `vagoane` = 2–4 litere sau silabe (cel mult 3 litere), deja în ordine: le leagă
    de tren (tras sau atins), citește, apoi alege dintre `variante` (2–3, prima e cea bună) ce scrie. Se văd doar imaginile („👃 nas”: numele e
    pentru cititoarele de ecran); două imagini („🐮🌿 …”) = o propoziție; la 7–8 ani, variantele pot fi scrise. Fără `variante`, apasă „Am citit!”. `pic` (fără `vagoane`) = despre cine e propoziția.
    Fără `vagoane`, repetă cu voce tare propoziția din `say`, apasă „Am spus!” și alege: fără microfon și fără „greșit” la vorbit.
    `gata` (obligatoriu aici) = ce se aude la reușită, în locul laudei (`<lecție>-p<n>-d`); spune cuvântul de pe tren, iar `say` nu îl spune.
  - `strada`: Lio și bunicul lui, un urs, mereu de mână, la o trecere de pietoni. Copilul oprește (✋), privește stânga, dreapta, stânga iar, așteaptă cât e
    nevoie și abia apoi trece (🚶). `spre` = emoji-ul locului de dincolo (obligatoriu). `semafor`: `rosu`, `verde` sau `clipeste`; fără el, trecere cu indicator.
    `vine`: din ce parte apare o mașină (`stanga`, `dreapta` sau `iar` = abia la a doua privire spre stânga), `masina` = iconița ei (🚗🚙🚕🚌🚚🚐), `cum`:
    `incetineste` (încă merge, apoi oprește) sau `trece` (nu oprește; doar fără semafor). `capcana`: `minge`, `telefon`, `casti`, `parcata`.
    `mana`: true = întâi îi dă mâna bunicului; cu `numai`: true, doar atât (3–4 ani). `ajutor`: true = ce urmează strălucește mereu.
    Fără ceas și fără accident: greșeala doar explică, iar așteptatul nu e niciodată greșit. Replicile ei sunt `strada-…` din `jocuri-replici.json`; desenele, în
    `scripts/desene_strada.mjs`; sursele, în `SURSE-SIGURANTA-STRADA.md`. Nicio replică nu spune că un copil traversează singur sau că la verde nu ne mai uităm.
  - `asculta`: difuzorul mare și `variante` (2–4, prima e cea bună). `sunet` = un sunet adevărat făcut de `scripts/sunete.py` (ploaie, sonerie, claxon,
    ceas, usa, toba, sirena, tren, pasare), cu variante „🌧️ ploaia”; cele din `ALIKE` nu stau împreună. Sau `en` = un cuvânt din `words`, cu variante
    scrise (perechi care se încurcă: ship, chip). Se ascultă oricând din nou; cu sunetul oprit, difuzorul arată lucrul. `say` nu spune ce se va auzi. `gata` = ce a fost („Da, e trenul!”), obligatoriu la `sunet`.
- `gata` merge la orice ecran din `practica` și la orice noțiune (`<lecție>-<n>-d`): ce se aude după răspunsul bun, în locul laudei și al explicației.
  Se pune unde întrebarea e despre alt cuvânt decât explicația; la `citit` e obligatoriu și spune cuvântul. `citit: true` la o noțiune (nu la 3–4 ani): variantele scrise sunt mari și nu se rostesc, copilul le citește singur.
- `sunet` poate sta și într-o noțiune din `facts`: se aude după explicație și la întrebare (în loc de `askPic`).
- `"@bani 5 1 1"` (cel mult 4 bancnote, desenate de noi) și `"@degete 7"` (două palme; `"@degete 7 ascunse"`: cele culcate stau sub o păturică) pot sta și ele oriunde stă o imagine.
- Un ceas cu ace poate sta oriunde stă o imagine: `"@ceas 3:30"` în `pic`, `askPic` sau `options`.
- `parinti` (opțional, la lecțiile de siguranță): `{"vorbiti": [1–3 îndemnuri de cel mult 130 de semne], "numere": ["112", "119", "116111"]}`. La
  sfârșitul lecției apare butonul „Pentru părinți”, care deschide „Faceți lecția împreună”. Nu are voce și nu se citește copilului. Numerele sunt text, nu
  legături de apel, iar explicațiile lor stau în `parinti.js` (`NUMBERS`).
- `scene`: apus, gradina, iarna, lac, padure, toamna, pajiste.
- Imagini: numai emoji cu iconiță 3D în site (`verifica_lectii.py` le știe), pătrate/cercuri colorate, text și cifre în `pic`/`askPic`, steaguri `@ro @fr @it @de
  @hu @bg @ua`. „🍎🍎 | 🍎🍎” = grupe în cutii; „🎈🎈~🎈” = ultimul a plecat.

## Reguli de calitate

1. **Adevărat.** Fiecare afirmație e corectă și verificată, nu din auzite. Simplificat e bine, fals nu. Româna corectă, cu diacritice, după DOOM 3.
2. **Un singur răspuns bun**, chiar dacă un copil isteț caută altul. Greșitele sunt greșeli reale de copil, nu prostii.
3. **Întrebarea nu e copia explicației.** Copilul trebuie să gândească: alt exemplu, altă situație. Întrebarea și `askPic` nu dau răspunsul.
4. Varianta bună nu e mereu cea mai lungă și nu diferă la vedere de celelalte.
5. Lungimi: `teach` ≤ 70 / 110 / 130 de semne (3–4 / 5–6 / 7–8 ani); `ask` scurt. O singură idee pe replică. Propoziții calde, vorbite, cum
   le-ar spune Lio; din când în când o glumă mică. Fără „copii”, fără ton de manual.
6. **La 3–4 ani** nimic de citit: fiecare variantă are imagine recognoscibilă. La 5–6 ani variantele scrise se citesc cu voce, deci scurte.
7. Replicile se spun de o voce: numerele se scriu în litere în `teach`/`ask`, fără paranteze, abrevieri, săgeți sau semne; silabele și sunetele izolate se evită.
8. Emoji-ul trebuie să arate exact cuvântul. Dacă nu există unul bun, schimbă exemplul. Nu pune imagini care seamănă (măr/roșie) ca variante.
9. Exemplele nu se repetă în aceeași unitate și nici cu cele din lecțiile existente ale materiei.
10. Variază: nu toate lecțiile cu aceleași formulări și nu toate cu `sort`. Fără teamă, rușine, stereotipuri, prescripții medicale sau mărci.

## Lecțiile de siguranță

`nu-ating`, `masina`, `bicicleta`, `corpul-meu`, `ma-pierd`, `sun-112`, `foc-cutremur` și `ecrane` au textele verificate în surse oficiale, afirmație cu
afirmație: `SURSE-SIGURANTA.md`. **Nu au fost citite de un specialist.** Cine schimbă un text de aici schimbă întâi sursa lui. La o greșeală periculoasă nu
se pune `gata`, ca explicația bună să se audă din nou.

## Ce nu se face acum

- Lecțiile a căror esență e o mecanică încă neconstruită: BATE.
- Cele la care curriculumul cere LOCUL sau NUMĂRĂ se fac **numai dacă** ies bune și cinstite cu piesele de acum.

Verificare: `python3 scripts/verifica_lectii.py <materie>` trebuie să afișeze `[OK]`.
