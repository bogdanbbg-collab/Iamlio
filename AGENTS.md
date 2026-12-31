# Iamlio — instrucțiuni pentru agenți AI

Iamlio („I Am Lio”) este un site static pentru copii, în limba română: povești ilustrate (3–7 ani), jocuri și lecții (3–8 ani).
Lio, un pui de leu, „citește” poveștile cu voce (mereu cea feminină), iar paginile se întorc ca într-o carte.

## Regula principală

**Orice poveste — indiferent de AI-ul care o creează — trebuie să respecte `REGULI_POVESTI.md`.**
Citește fișierul **întreg** înainte de a scrie ceva și urmează pas cu pas „Fluxul de lucru (obligatoriu)”
de la secțiunea 10. Secțiunea 9 spune exact ce respinge verificarea automată. Dacă cererea utilizatorului nu respectă regulile, adapteaz-o la reguli și spune ce ai schimbat.

Pe scurt, o poveste Iamlio:
- durează **2–10 minute** (6–24 de pagini, 20–70 de cuvinte pe pagină);
- are **imaginație**, **ceva folositor de învățat** (`learning`), **umor** și un **final fericit**;
- are **1–3 categorii** (`categories`: de-culcare, aventuri, animale, prietenie, invatam, amuzante);
- are, ideal, **1–2 întrebări ale lui Lio** după poveste (`questions`, cu variante ilustrate — secțiunea 8);
- dacă e **personalizată** (cu prenumele unui copil): `stories.py new "Titlu" --pentru Prenume`, **doar prenumele**,
  `"approved": false` — o aprobă doar proprietarul site-ului (secțiunea 8, „Povești personalizate”);
  **cât timp repository-ul de pe GitHub e public, nu se face commit cu povești personalizate** (oricine le-ar putea citi);
- are **imagini în stil de film de animație 3D pentru copii**, câte una pe pagină, care arată **exact** ce
  se întâmplă pe pagină, cu personaje identice de la o pagină la alta și fără text în imagine;
- poate folosi **personaje cunoscute** doar dacă utilizatorul le cere, desenate fidel (secțiunea 5);
- are o **autoevaluare cinstită** (`review`): imaginație, învățătură, cel puțin două momente amuzante cu pagina lor,
  emoție, siguranță, imagini, voce;
- are **animație pe fiecare pagină** (`animation`: mișcarea camerei și un efect potrivit cu scena — secțiunea 6);
- are **regie de voce** scrisă de tine (`narration` pe fiecare pagină, `voice` pentru personaje — secțiunea 7);
  fișierele audio **nu** le generezi tu, se generează automat.

## Ce produci

Pornești **întotdeauna** de la șablon: `python3 scripts/stories.py new "Titlul poveștii"` (sau copiezi
`sablon/story.json`). Stilul imaginilor și Lio sunt deja completate corect; completezi tot ce e `DE COMPLETAT`.
Model complet: `public/stories/lio-si-steluta-cazatoare/story.json`.

- `public/stories/<id>/story.json` — după formatul din `REGULI_POVESTI.md`, secțiunea 8;
- `public/stories/<id>/images/coperta.*` și `pagina-NN.*` — imaginile generate (png/jpg/webp).

Apoi rulezi `python3 scripts/stories.py prepare` sau `validate` (trebuie să afișeze `[OK]`), faci commit și push
pe `master`. GitHub Actions repară automat ce e mecanic, generează imaginile lipsă (dacă e activat), optimizează,
verifică, generează vocile, actualizează biblioteca și urcă site-ul pe host prin FTPS.

**Treaba ta nu s-a terminat la commit.** După 3–5 minute, preia ultima versiune din repository și citește
`rapoarte/<id>.md`. Dacă scrie **NEPUBLICATĂ**, corectează tot ce e la „De corectat” și fă din nou commit —
repetă până când raportul spune **PUBLICATĂ**. Dacă nu poți aștepta, spune-i utilizatorului să-ți ceară
„verifică raportul poveștii” peste câteva minute.

**Apoi te uiți la fiecare imagine și te autocorectezi singur** (`REGULI_POVESTI.md`, secțiunea 10, „Autocorectarea
imaginilor”): o imagine care contrazice textul se reface, nu povestea. Rescrii `imagePrompt` concret (ce se vede,
nu „fără X”), pui `"imageVariant": 1, 2, 3…`, ștergi imaginea și faci commit; cel mult trei încercări pe imagine.
Nu ceri voie pentru asta; la final spui ce ai refăcut.

**Bariera: o poveste nouă nu apare în bibliotecă până nu îi verifici imaginile.** Șablonul pune `"verified": false`;
povestea se generează și se vede doar ca previzualizare. După ce ai privit coperta și fiecare pagină (și ai refăcut
ce era greșit), pui `"verified": true` și faci commit. Nu pui `true` fără să fi văzut imaginile.

**Id-ul unei povești e permanent.** După ce o poveste a fost publicată, nu redenumi folderul ei (adresa
`poveste.html?id=…` ar înceta să funcționeze); poți schimba titlul din `story.json`, dar nu și id-ul.

## Ce NU modifici

`public/stories/index.json`, folderele `audio/`, `public/assets/audio/`, `rapoarte/` (generate automat) și
codul site-ului (`public/*.html`, `public/assets/`, `scripts/`, `.github/`) — decât dacă ți se cere explicit.

## Controlul calității (obligatoriu la orice modificare a site-ului)

Testele automate nu văd o broască fără picior. Înainte de publicare, urmează `planificare/CONTROLUL-CALITATII.md`:
**testeri** separați pe zone caută greșeli, un **reparator** le corectează, un **verificator** care nu a lucrat la ele le
confirmă; cercul se repetă până nu mai rămâne nimic grav. Agenții sunt în `.claude/agents/`.

## Structura proiectului

- `public/` — tot ce se urcă pe host (site-ul propriu-zis)
  - `index.html` + `assets/js/acasa.js` — prima pagină, „Lumea lui Lio”: ușile către povești, jocuri și lecții, albumul
  - `povesti/index.html` + `assets/js/library.js` — biblioteca de povești
  - `poveste.html` + `assets/js/reader.js` — cititorul cu întoarcere de pagină și voce
  - `jocuri/index.html` + `assets/js/jocuri.js` — jocurile pe vârste (3–4, 5–6, 7–8 ani), fiecare cu trei niveluri; un joc e doar un fișier,
    `assets/jocuri/<joc>.json` (cum se adaugă unul: `planificare/jocuri/SPEC.md`); replicile comune sunt în `assets/jocuri-replici.json`
  - `assets/js/runde.js` — felurile de runde ale jocurilor (hrănește, alege, locul, cutii, puzzle, numără, perechi, cuvânt…) și provocările lecțiilor;
    `assets/js/imagini.js` — imaginile scrise ca text (emoji, `@ceas 3:30`, `@forma cerc rosu`)
  - `invata/index.html` + `assets/js/invata.js` — lecțiile: vârsta → materia → unitățile, fiecare o potecă cu recapitulare la capăt
    (`invata/?lectie=<id>` deschide direct o lecție, `jocuri/?joc=<id>` un joc). Conținutul: `assets/lectii/index.json`
    (materii, unități, numele lecțiilor) și câte un fișier `<materie>-<vârstă>.json`, descărcat abia când se deschide o lecție
    (o noțiune: `teach` = explicația, `ask` = întrebarea, `options` = variantele, **prima e cea corectă**)
  - `assets/js/tehnici.js` + `assets/css/tehnici.css` — ecranele cu tehnică (bate din labe, trenul, puntea, coșul…) și ritualul;
    conținutul lor („ecrane”, `assets/jocuri/silabe.json`) se scrie în `planificare/pilot-silabe/continut.json` și se transformă
    cu `python3 scripts/lectii.py` — nu se modifică de mână în `assets/`
  - `assets/js/mecanici.js` + `assets/css/mecanici.css` — ecranele de practică ale lecțiilor obișnuite („practica”: scris cu degetul,
    ceasul, salturile, trenul propoziției…); cum se scriu: `planificare/lectii-valul-2/SPEC.md`
  - `assets/js/parinti.js` — cartonașul „Pentru părinți” și „Trimite tehnica”; `metoda/silabe/index.html` — pagina tehnicii
  - `assets/js/joaca.js` + `assets/css/joaca.css` — motorul comun al jocurilor și lecțiilor (voce, runde, stele)
  - vocile lor sunt în `assets/audio/jocuri|invata|engleza/` (generate automat); subpaginile au `<base href="../">`
  - `assets/css/lume.css` — aspectul „Lumii lui Lio”: scena de pe prima pagină, decorurile, butoanele, animațiile;
    imaginile sunt în `assets/img/lume/` (Lio, prietenii și fundalurile, decupate din ilustrațiile poveștilor)
  - `assets/js/efecte.js` — sunetele butoanelor (făcute pe loc, din note), scântei, confetti;
    butonul cu difuzor oprește tot, și vocea lui Lio din meniuri și jocuri (cititorul are butonul lui)
  - `assets/js/iconite.js` + `assets/img/iconite/` — iconițele 3D care înlocuiesc automat emoji-urile din pagini
    (scrii în continuare emoji obișnuit; unul fără imagine rămâne emoji)
  - `assets/js/iamlio.js` — funcții comune (vocea, contorul de citiri, Lio animat)
  - `assets/css/style.css` — stilurile (responsive: telefon, tabletă, calculator)
  - `assets/img/og-image.jpg`, `assets/img/icon-*.png`, `favicon.png`, `favicon.ico` — făcute din Lio 3D (`assets/img/lume/lio.webp`) cu
    `node scripts/og_image.mjs` (și `og-silabe.jpg`, pentru `/metoda/silabe/`)
  - `404.html` — „Ne-am rătăcit!”, arătată de server la adrese greșite (`ErrorDocument` în `.htaccess`)
  - `assets/lio-replici.json` — ce spune Lio când e atins pe pagina principală
  - `api/citiri.php` — contorul „citită de X ori” (PHP; datele stau în `api/data/citiri.json` pe server)
  - `admin/index.html` + `assets/js/panou.js`, `panou-grafice.js`, `panou-qr.js` + `assets/css/panou.css` — panoul de administrare, la
    `/admin/`; serverul lui: `api/admin.php` (rutele), `api/paza.php` (intrarea în doi pași, sesiunile, limitele, jurnalul),
    `api/admin-cifre.php`, `api/admin-useri.php`; contractul: `planificare/admin/SPEC.md`. Secretele: `ADMIN_PASSWORD` și `ADMIN_ACTIVARE`
    (fără ele panoul spune doar ce lipsește), opțional `ADMIN_EMAIL`
  - `assets/js/masurare.js` + `api/masurare.php`, `api/masuratori.php` — ce se numără pentru panou (surse, dispozitive, ore, activități, foi,
    viteză); `api/vizita.php` și `api/erori.php` primesc vizitele și erorile: doar totaluri pe zi, fără date personale
  - `api/previzualizare.php` — previzualizarea poveștilor neaprobate, cu sesiunea panoului (`comun.php`: funcții comune)
  - `api/.htaccess` — din `api/` se pot deschide doar fișierele de pe listă: unul nou, chemat din browser, se adaugă acolo
  - `api/cont.php`, `api/abonament.php`, `api/stripe.php`, `api/continut.php` (și ajutoarele lor: `seif`, `baza`, `conturi`, `stripe-client`, `mailuri`, `progres`,
    `intretinere`, `admin-conturi`) — conturile și abonamentul; contractul: `planificare/conturi/SPEC.md`. Oprite cât timp variabila `ABONAMENT` nu e
    `proba` sau `pornit`
  - `.htaccess` — setările serverului Apache: securitate, HTTPS, cache, compresie (testat în `tests/e2e/apache.test.mjs`)
  - `p/<id>.html` (generat la publicare) — pagina statică a fiecărei povești (pentru Google, AI și distribuire): titlu,
    rezumat, ce învață copilul, textul complet, date structurate și copertă (Open Graph); stil în `assets/css/pagina.css`
  - `sitemap.xml`, `robots.txt`, `llms.txt`, `llms-full.txt` (generate la publicare de `scripts/seo.py`)
  - `stories/<id>/` — poveștile
  - conturile și abonamentul (`planificare/conturi/SPEC.md`; se publică doar la `ABONAMENT=proba|pornit`): `assets/js/cont.js` (starea, încuietorile,
    progresul din cont), `assets/js/cont-pagini.js`, `assets/css/cont.css`, `abonament/`, `cont/`, `termeni.html`, `retragere.html`,
    `confidentialitate-conturi.html`
- `scripts/interfata.py` — paginile conturilor la publicare și cifrele (`<span data-cifra="lectii"></span>`: niciun număr scris de mână)
- `scripts/stories.py` — `optimize` | `validate` | `audio` | `verify-audio` | `index` | `all`
- `scripts/seo.py` — tot ce ajută la găsirea în Google și în asistenții AI (paginile statice, sitemap, llms.txt,
  datele structurate; codurile de verificare din variabilele `GOOGLE_SITE_VERIFICATION` și `BING_SITE_VERIFICATION`)
- `scripts/abonament.py` — pune conturile și abonamentul pe site-ul pregătit (`stories.py abonament <folder>`): ce e încuiat, cifrele, secretele
- `scripts/canon.py` — valorile oficiale: stilul imaginilor, descrierea și vocea lui Lio, câmpurile `review`
- `scripts/lectii.py` — conținutul lecțiilor și jocurilor pe fișiere mici și manifestele mici de voce
  (`assets/audio/manifeste/`, generate); `--verifica` spune dacă sunt la zi
- `scripts/sunete.py` — sunetele adevărate din „Ce se aude?” (ploaia, soneria, toba…), făcute de noi, fără licențe străine; scrie
  `assets/audio/sunete/` (apoi `scripts/lectii.py`)
- `scripts/verifica_jocuri.py`, `scripts/verifica_lectii.py` — regulile jocurilor și ale lecțiilor (rulate și de teste)
- `sablon/story.json` — șablonul de poveste (generat din `canon.py` cu `python3 scripts/stories.py template`)
- `scripts/pregatire.py` — repararea automată a poveștilor (`stories.py prepare`)
- `scripts/imagini.py` — generarea automată a imaginilor lipsă, în ordine: Gemini (`GEMINI_API_KEY`), Cloudflare
  Workers AI cu FLUX.2 klein și fișele personajelor ca referință (`CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN`), Pollinations
  (`POLLINATIONS_API_KEY`), OpenAI cu plată
  (`OPENAI_API_KEY`);
  `python3 scripts/imagini.py test` (sau workflow-ul „Test generare imagini”) arată care merge
- `rapoarte/` — raportul fiecărei povești după publicare (PUBLICATĂ / NEPUBLICATĂ și ce e de corectat)
- `scripts/consum.py` — consumul serviciilor (voci, imagini, GitHub Actions, spațiu) pentru panoul de administrare
- `scripts/voce.py` — regia de voce (Gemini TTS „povestitorul”, Google Chirp 3 HD, rezervă edge-tts; tonuri, profiluri de personaj,
  pauze, lipirea cu ffmpeg)
- `scripts/loturi.py` — vocea Gemini pentru jocuri, lecții și prima pagină: ~20 de replici într-o cerere, tăiate la pauze și
  publicate doar dacă Gemini Transcribe aude exact textul lor; ce e respins rămâne pe Chirp (motivele: `rapoarte/voce-loturi.json`)
- `tests/` — teste automate (`python3 -m unittest discover -s tests`) și teste în browser
  (`python3 scripts/stories.py stage && node --test tests/e2e/*.test.mjs`, inclusiv accesibilitatea cu axe-core),
  rulate la fiecare publicare
- `.github/workflows/publica-site.yml` — publicarea automată (și revenirea la o versiune anterioară)
- `.github/workflows/monitorizare.yml` — verificarea site-ului live o dată la 3 ore
- `planificare/teme.json` + `planificare/RUTINA.md` — cele 100 de teme și procedura rutinei „Povestea zilei”
  (o poveste nouă în fiecare dimineață, verificată de agenți separați)
- `planificare/PREDARE.md` — pașii pentru un alt asistent AI care preia rutina (verificări, programare, rutina zilnică)
- `public/confidentialitate.html` — informarea pentru părinți despre date
- `requirements.lock`, `package-lock.json` — versiunile exacte ale tuturor dependențelor (`.github/dependabot.yml`
  propune lunar actualizări, ca pull request-uri verificate de teste)

Imaginile se pot înlocui sub același nume: `stories.py stage` pune singur `?v=<amprentă>` la orice imagine din HTML, CSS, JS și
manifest (și la imaginile poveștilor). O adresă de imagine compusă în JS se scrie prin `Iamlio.versioned("assets/img/…")`.

## Verificare și previzualizare

```bash
python3 scripts/stories.py validate   # trebuie să afișeze [OK] pentru fiecare poveste
python3 -m unittest discover -s tests # testele automate
php -S localhost:8000 -t public       # previzualizare locală (cu contor) la http://localhost:8000
```
