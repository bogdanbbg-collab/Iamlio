# Conturi și abonament — contractul comun

Scop: părintele își face cont, progresul copilului se păstrează în cont, 7 zile de probă deblochează tot, apoi 9,99 lei pe lună,
prin Stripe. Fără cont rămâne o parte gratuită. Site-ul e pentru copii: **banii și contul sunt numai pe partea părintelui**.

## 1. Cele trei moduri (variabila de repository `ABONAMENT`, scrisă de `stories.py stage`)

| Mod | Ce vede lumea | Ce vede proprietarul |
|---|---|---|
| `oprit` (implicit, și dacă lipsește ceva) | site-ul de azi, tot gratuit, fără nicio urmă de cont | la fel |
| `proba` | la fel ca `oprit` | după „Intră în proba abonamentului” din panoul de administrare: conturi, încuietori, Stripe **test** |
| `pornit` | conturi, parte gratuită, abonament | la fel |

- `stage` scrie `api/data/abonament.json` (mod, setări fără parole în plus), `api/data/secrete.php` (`<?php return [...]`, din secrete;
  nu ajunge niciodată în repository, în artefacte sau în jurnal), `api/data/abonament-pornit` (fișier-semn, lipsește la `oprit`) și
  `assets/cont.json` (public): `{mod, pret: {suma: 999, moneda: "ron", text: "9,99 lei"}, proba_zile: 7, gratuit: {povesti, jocuri, lectii}, cifre}`.
- În `proba`, cookie-ul `iamlio_proba` (semnat, HttpOnly, dat doar administratorului autentificat) + `iamlio_proba_ui=1` (citit de JS).
- Cheie Stripe `sk_live_` în `proba` sau `sk_test_` în `pornit` → abonarea refuză să pornească și panoul spune de ce.
- `oprit` trebuie să fie identic cu azi: nicio cerere în plus, niciun PHP în calea conținutului.

## 2. Ce e gratuit fără cont (`planificare/conturi/gratuit.json`, singurul loc)

3 povești, câte un joc (toate nivelurile) și câte o lecție la fiecare vârstă (3–4, 5–6, 7–8). Verificat de teste: exact atâtea, id-uri reale.
Cont fără abonament = tot partea gratuită, plus progresul salvat. Probă sau abonament activ = tot.

## 3. Conținutul încuiat se apără pe server

- `.htaccess`: când există fișierul-semn (iar în `proba`, doar cu cookie-ul de probă), `stories/<id>/story.json`,
  `assets/jocuri/<fișier>.json` și `assets/lectii/<materie>-<vârstă>.json` trec prin `api/continut.php`.
- Fără drept: povestea → 402 `{"incuiat": true}`; la jocuri și lecții se trimit doar cele gratuite din fișier. `index.json` rămâne public.
- `Cache-Control: private, no-store` pe răspunsul care depinde de cont. Căi strict pe listă (fără `..`, fără alte fișiere).
- Imaginile și vocile nu se încuie una câte una (cost mare, folos mic): fără JSON nu se pot găsi ușor. Notat ca limită cunoscută.
- În `pornit`, `scripts/seo.py`: la o poveste încuiată, `p/<id>.html` și `llms-full.txt` au rezumatul, ce învață copilul și primele două
  pagini, nu tot textul; date structurate `isAccessibleForFree: false` + `hasPart`. Cele gratuite rămân întregi.

## 4. Baza de date (`api/baza.php`, PDO, pregătit pentru MySQL și SQLite)

`DB_DSN`/`DB_USER`/`DB_PASSWORD` din secrete → MySQL (utf8mb4, InnoDB). Fără ele → SQLite în seif (secțiunea 10; WAL): bun pentru
probă și teste. Migrări numerotate, aplicate sub blocare. Numai interogări pregătite. Timpul în secunde UTC.

- `utilizatori`: id (aleator, 128 biți, text), email (normalizat, unic), parola (hash), email_confirmat, creat, acord_termeni (versiune + timp),
  stripe_client, proba_folosita (timp), stare, sters
- `sesiuni`: amprenta (sha256 a codului), utilizator, creat, vazut, expira, dispozitiv („Safari · telefon”)
- `coduri`: amprenta, utilizator, fel (confirmare, resetare, email-nou, oprire-email), date, expira, folosit
- `abonamente`: utilizator, stripe_abonament, stare, perioada_sfarsit, proba_sfarsit, anulat_la_sfarsit, actualizat (timpul evenimentului Stripe)
- `profiluri`: id, utilizator, porecla („Copilul meu” implicit), progres (JSON), versiune, actualizat. Interfața de acum folosește un singur
  profil; tabela e gata pentru mai mulți copii. **Fără nume real, dată de naștere sau fotografie.**
- `evenimente_stripe` (id unic, primit, tratat), `mailuri` (coada: către, șablon, date, stare, încercări, următoarea), `limite`, `jurnal`
  (fapte de securitate fără IP întreg, 90 de zile)

## 5. API-ul (`api/cont.php`, `api/abonament.php`, `api/stripe.php`, `api/continut.php`)

JSON peste tot. Cererile care schimbă ceva: `POST` cu `Content-Type: application/json`, antetul `X-Iamlio: 1` și `Origin` de pe site (altfel 403).
Erori: `{"eroare": "<cod>", "mesaj": "<pentru om>", "camp": "<opțional>"}`.

`api/cont.php?f=`
- `stare` (GET) → `{autentificat, email, confirmat, acces: "gratuit"|"tot", abonament: {stare: "fara"|"proba"|"activ"|"plata-esuata"|"anulat"|"expirat", pana_la, se_reinnoieste, proba_disponibila, facturi, platit, retragere_pana}, cont, progres_versiune}`.
  `facturi`: a avut vreodată acces complet (se arată „Facturi”); `platit`: rulează acum o perioadă plătită; `retragere_pana`: ISO sau null, dacă termenul a trecut
- `inregistrare` {email, termeni: true, versiune_termeni} → 200 mereu la fel, fie că emailul există sau nu (dacă există, primește un mail
  „ai deja cont”); trimite confirmarea. **Fără parolă și fără progres**: cine scrie adresa altuia nu alege nimic în contul lui
- `confirmare` {cod, parola, versiune_termeni?} → alege parola, confirmă și deschide sesiunea (legătura `cont/#confirmare=<cod>`). O parolă slabă
  (400 `parola-slaba`, camp `parola`) nu consumă codul. Progresul de pe dispozitiv se trimite după, prin `progres`. Pentru o adresă nouă
  (`cont/#email-nou=<cod>`): {cod}, fără parolă · `retrimite` {email} (mereu același răspuns; un cont
  deja gata primește mailul „ai deja cont”)
- `opreste-email` {cod} → {ok}: „nu eu am cerut asta”, din mailul de pe adresa veche (`cont/#opreste-email=<cod>`, 3 zile). Adresa rămâne sau revine
  la cea veche, toate sesiunile se închid, parola nu mai merge, iar pe adresa veche pleacă legătura pentru una nouă
- `cod-despre` {cod} → {email_mascat: "a•••@d•••.ro", scop: "confirmare"|"parola-noua"|"email-nou"|"opreste-email"} (la `email-nou` și `email_nou_mascat`):
  al cui cont deschide legătura. Nu folosește codul; unul expirat sau folosit → 400 `cod-gresit`
- `intrare` {email, parola} · `iesire` · `iesire-peste-tot`
- `parola-uitata` {email} (răspuns mereu la fel) · `parola-noua` {cod, parola} (închide toate sesiunile)
- `schimba-parola` {veche, noua} · `schimba-email` {parola, email} (se confirmă pe adresa nouă, mail cu oprire pe cea veche)
- `progres` GET → {cont, versiune, date} · POST {date, cont?} → unirea pe server, întoarce rezultatul unit. `cont` = semnul din `stare.cont`; dacă nu e
  al contului deschis → 409 `alt-cont`, nimic scris
- `date` (GET, descărcarea datelor mele) · `sterge` {parola} (anulează accesul complet în Stripe imediat, șterge tot; facturile rămân la Stripe).
  Cu {parola, retragere: true, nume}: retragerea și ștergerea dintr-un singur pas → {numar, primit}; 409 `termen-depasit` după termen. Dacă Stripe nu
  răspunde: 503 `stripe`, retragerea rămâne înregistrată (aceeași la a doua încercare), iar contul încă nu se șterge

`api/abonament.php?f=`
- `porneste` → {adresa} Stripe Checkout: `mode=subscription`, `locale=ro`, preț după `lookup_key=iamlio_lunar`, 7 zile de probă dacă
  `proba_folosita` e gol, card cerut la început (`PROBA_CARD=mereu`; `optional` → `payment_method_collection=if_required` și
  `missing_payment_method=cancel`), `client_reference_id`, cheie de idempotență. Cere email confirmat.
- `portal` → {adresa} Stripe Customer Portal (card, facturi, anulare) · `anuleaza` / `reia` (la sfârșitul perioadei, direct din cont)
- `retragere` {nume, email, confirmare} → funcția de retragere din 14 zile: înregistrată cu dată și oră, mail de confirmare imediat, anulare
  imediată; banii se returnează din panoul de administrare (un singur clic, prin Stripe).

`api/stripe.php` — webhook: semnătură HMAC verificată pe corpul brut (toleranță 5 min, mai multe `v1`), fiecare eveniment o singură dată,
ordinea nu contează (la orice eveniment se citește abonamentul din nou din Stripe). `checkout.session.completed`,
`customer.subscription.created|updated|deleted|trial_will_end`, `invoice.paid|payment_failed`, `charge.refunded`, `charge.dispute.created|closed`
(contestație la bancă: reînnoirea se oprește, accesul plătit rămâne până la capăt, semnal în panou).
Accesul se dă **numai** din starea citită de pe serverul Stripe, niciodată din adresa de întoarcere. `past_due`: 7 zile de răgaz, cu mail.

Stripe prin cURL, fără biblioteci (`api/stripe-client.php`), versiune de API fixată. „Pregătește Stripe” din panoul de administrare creează singur,
de câte ori e apăsat, fără dubluri: produsul, prețul (9,99 lei/lună, `lookup_key`), portalul, webhook-ul (secretul lui rămâne în baza de date).

## 6. Mailuri (`api/mailuri.php`)

SMTP autentificat, TLS verificat (`SMTP_HOST/PORT/USER/PASSWORD/FROM`); fără ele, `mail()` al hostului. HTML simplu + text, în română, cu Lio.
Prin coadă, cu reîncercări; o cădere a mailului nu strică înregistrarea. Șabloane: confirmare, ai-deja-cont, bun-venit, resetare,
parola-schimbata, email-nou, email-cerut (pe adresa veche, cu oprire), email-schimbat, proba-a-inceput (data primei plăți, suma, cum anulezi), proba-se-termina (la `trial_will_end`),
abonament-activ, plata-esuata, anulare, retragere, cont-sters. Cele de serviciu nu cer acord; **nu** trimitem mail publicitar fără acord separat.

## 7. Securitate

- `password_hash` (Argon2id dacă există, altfel bcrypt cost 12, cu parola trecută întâi prin sha384+base64), minimum 10 caractere, listă de parole foarte folosite.
- Cookie `__Host-iamlio` (pe http local: `iamlio_sesiune`): 256 biți aleatori, HttpOnly, Secure, SameSite=Lax, 30 de zile, cod nou la fiecare intrare.
- Limite pe adresă IP (amprentă HMAC, IPv6 /64) și pe email: intrare, înregistrare, resetare, retrimitere (cifrele: secțiunea 10). Timp de răspuns egal.
- Parola schimbată sau resetată și „ieși de peste tot” anulează toate codurile, inclusiv cele din mailurile care încă așteaptă. La confirmarea unei adrese
  noi se închid toate celelalte sesiuni.
- Codurile din mail: o singură folosire, amprentă în bază, 24 h confirmare, 1 h resetare; codul stă după `#` în adresă (nu ajunge în jurnale)
  și se folosește doar la apăsarea unui buton (scanerele de mail deschid singure linkurile).
- Datele cardului nu trec niciodată pe la noi. Cheile Stripe nu ajung în browser, în jurnal sau în mesaje de eroare.
- CSP rămâne strict: plecarea la Stripe e o navigare, nu un script străin.

## 8. Interfața

- **Copilul** nu vede prețuri, formulare sau îndemnuri de cumpărare. La ceva încuiat: Lio, un lacăt prietenos, „Cheamă un om mare!” (cu replica
  înregistrată `incuiat-povesti|jocuri|lectii`, și în bibliotecă și în cititor) și drumul înapoi la ce e gratuit. Primele 600 ms, atingerile pe fundal nu
  închid fereastra (atingerea dublă).
- **Poarta părinților**: „În ce an te-ai născut?”, acceptat între 18 și 100 de ani. Răspunsul nu se păstrează și nu pleacă nicăieri. După trei greșeli,
  pauză de 30 de secunde. Trecerea ține cel mult 2 minute și se uită la întoarcerea în paginile copilului. Orice legătură spre `abonament/` și `cont/` din
  paginile copilului trece prin ea (`cont.js`, `guarded`), și `abonament/` → `cont/` când e deschis un cont. Fără poartă: intrarea directă în `abonament/`,
  linkurile din mail, întoarcerea de la Stripe, termenii, retragerea, confidențialitatea. Paginile fără `cont.js` (despre, categorii, `p/`) nu au
  legătura spre preț, doar termenii și retragerea.
- **Fereastra de bun venit** („Pentru părinți”, fără cont): cel mult o dată pe zi, numai la intrarea pe prima pagină și în meniuri, de la a doua pagină;
  niciodată în timpul unui joc, lecții sau povești și nici în primele 5 minute după ele. Cifrele dinamice și ce învață copilul, **fără preț și fără buton
  de cumpărare**: „Fă-ți cont gratuit”, „Vezi tot ce primești”, „Am deja cont” (toate trei prin poartă) și „Mai târziu”. ✕ lipit, Escape, „înapoi”;
  toate butoanele se văd fără derulare.
- **Când serverul nu răspunde**: starea se așteaptă cel mult 3 s, apoi contează cea ținută minte (7 zile), iar răspunsul târziu redesenează meniul. Cine
  avea totul deschis vede „Mai încearcă”, nu lacătul. În `cont/`: „Nu am ajuns la server”, iar după plată și „Nu plăti din nou”.
- **Pagini noi**: `abonament/` (prezentarea: beneficii, siguranță, cifre, ce e gratuit, preț, întrebări), `cont/` (intrare, înregistrare,
  confirmare, resetare, contul meu: abonament, anulare, parolă, email, dispozitive, date, ștergere), `termeni.html`, `retragere.html`.
- **Cifrele sunt mereu calculate** (`cont.json` → `cifre`: povești, jocuri, niveluri, lecții, materii, vârste) la fiecare publicare;
  în HTML `<span data-cifra="lectii">`, scris de `stage`. Niciun număr scris de mână.
- **Progresul**: `iamlio.js` rămâne sursa pe dispozitiv; `cont.js` îl trimite (după salvare, cel mult o dată la 10 s, și la plecarea de pe pagină)
  și unește ce vine cu `mergeProgress`. Se sincronizează: progresul, unitățile câștigate, favoritele, pagina din povești. Merge și fără internet.
  Pe un dispozitiv cu alt cont, progresul nu se amestecă fără întrebare.
- În `oprit`, singurul lucru nou permis e nimic.

### Precizări din construirea interfeței (completează secțiunile 1, 5 și 8)

- **Publicarea**: `scripts/interfata.py`; `stage` cheamă `prepare(site, "oprit")`, iar comanda `abonament` cheamă `prepare` și `finish`. La `oprit` scoate
  paginile noi, `cont.js`, `cont-pagini.js` și `cont.css`. Altfel pune `<script … cont.js data-mod="…">` după `iamlio.js`, scrie cifrele și
  completează `assets/cont.json` (ce a scris deja serverul rămâne). La `proba`, conținutul paginilor noi stă în `<template id="proba">`, cu noindex.
  La `pornit` schimbă textele după `texte.json`, pune legăturile în subsol și în sitemap, iar `confidentialitate-conturi.html` ia locul paginii vechi.
- **Cine oferă accesul**: o persoană fizică. Datele vin doar din variabilele de mediu `OPERATOR_NUME`, `OPERATOR_ADRESA` (obligatorii la `pornit`),
  `OPERATOR_EMAIL` (implicit contact@iamlio.ro), `OPERATOR_FORMA`, `OPERATOR_CUI`, `OPERATOR_TELEFON` (opționale), puse ca **secrete** la pasul `abonament`.
  Ajung în `<span data-operator="identitate|adresa|email|telefon">`. În `proba` se văd mereu exemple, nu datele adevărate.
- **Cuvintele**: în ce vede părintele scriem „acces complet”, nu „abonament”; adresele și câmpurile din API rămân. Mailurile la fel.
  Butonul care pornește plata: „Comandă cu obligație de plată”, cu suma, prima plată, reînnoirea și anularea scrise deasupra.
- `pornit` se oprește cât timp există `[DE COMPLETAT: …]` în paginile noi. `ABONAMENT_TEST=1` sare peste oprire și e **doar pentru teste**.
- `stare` mai are `cont`: un identificator public și stabil al contului (nu emailul, nu id-ul din bază). Interfața ține minte cu el al cui e
  progresul de pe dispozitiv. Dacă lipsește, folosește o amprentă a emailului, care se schimbă odată cu emailul.
- `pana_la`: secunde UTC sau text ISO. La `plata-esuata` e sfârșitul zilelor de răgaz. Un abonament anulat care încă merge poate fi
  `anulat` sau `proba`/`activ` cu `se_reinnoieste: false`; interfața le arată la fel.
- `progres`, câmpul `date`: `{v: 1, progres: {v, a}, unitati: [id], favorite: {id: [1 sau 0, secunde]}, pagini: {id: [pagina, secunde]}}`. Unirea: `progres` ca
  `Iamlio.mergeProgress`, `unitati` adunate, la `favorite` și `pagini` câștigă timpul mai mare (la egalitate, valoarea mai mare). Serverul face aceeași unire.
- Progresul de pe dispozitivul pe care s-a cerut contul pleacă la prima intrare de acolo, chiar dacă mailul s-a deschis în altă parte.
- Întoarcerea de la Stripe: `cont/?abonare=gata` și `cont/?abonare=renuntat`.
- `porneste` primește `versiune_termeni` și `incepere_imediata: true` (acordul bifat, de păstrat ca dovadă).
- `retragere` poate răspunde cu `primit` (data și ora înregistrării), arătat în pagină. Merge fără intrare în cont.
- Retragerea înseamnă **toți banii înapoi**: nu folosim excepția pentru conținut digital (vezi `SURSE-LEGALE.md`).
- Lista dispozitivelor nu are cerere în API: pagina are doar „Ieși din cont” și „Ieși de pe toate dispozitivele”.
- Fișierele filtrate de jocuri și lecții păstrează restul câmpurilor (`versiune`, replicile). O poveste personalizată aprobată, deschisă cu linkul ei,
  nu se încuie.

## 9. Ce trebuie de la proprietar

Pentru probă: `STRIPE_SECRET_KEY` (test). Înainte de `pornit`: datele operatorului (nume, adresă, eventual formă și CUI), statutul lămurit (`SURSE-LEGALE.md`), contul Stripe verificat, baza MySQL, căsuța de mail,
textele legale citite de un avocat, facturarea stabilită cu contabilul, repository-ul privat.

### Capturile și replicile

- Capturile din `abonament/` (`assets/img/abonament/{poveste,silabe,piata,ceas}.webp`, 390×700) sunt din site-ul adevărat. Se refac când se schimbă
  aspectul: ecranul de 390×844, cu mișcarea redusă, tăiat la 700 px și salvat webp, sub 30 KB.
- Replicile `incuiat-…` stau în `assets/jocuri-replici.json`, ca toate cele comune: vocea lor se generează singură la publicare. Până atunci, vocea browserului.

## 10. Precizări și abateri din construirea serverului (completează secțiunile 1, 3, 4 și 5)

- **Când se pune modul**: `stage` face mereu întâi site-ul `oprit`; `python3 scripts/stories.py abonament <folder>` (`scripts/abonament.py`) pune
  peste el `proba` sau `pornit`, după variabila ABONAMENT (`stage` o cheamă singur). În publicare e un pas separat, după toate testele și chiar
  înainte de urcare, cu `--secrete`: doar el primește cheile și scrie `api/data/secrete.php`. Testele rulează fără nicio cheie.
  La `oprit` nu există nici `assets/cont.json`. `stage` cheamă `interfata.prepare(site, "oprit")`; restul interfeței îl cheamă comanda `abonament`.
- **Conținutul încuiat iese din partea publică** (mai strict decât secțiunea 3): la `pornit`, fișierele se mută în `api/data/continut/`, iar variantele
  filtrate stau gata făcute în `api/data/continut/gratuit/`. **Fără `.htaccess` nu mai e apărat nimic**: și `api/data/` s-ar vedea. De aceea se
  verifică înainte (vezi „Seiful”). Fișierele încuiate trec prin PHP chiar dacă pe server a rămas unul întreg de la o publicare veche. La `proba` rămân și la
  locul lor, pentru toată lumea. Regula din `.htaccess` o scrie comanda, deci la `oprit` fișierul e exact cel din `public/`; semnul
  `abonament-pornit` rămâne pentru PHP. Poveștile gratuite și fișierele de joc gratuite în întregime vin direct, fără PHP.
- Fișierele filtrate au `"incuiat": true`, doar lecțiile sau jocurile gratuite, fără recapitulări, și doar replicile și cuvintele folosite de ele.
- **Stripe**: versiunea `2026-12-16.endive`. Perioada se citește din `items.data[0]`; anularea, din `cancel_at_period_end` sau `cancel_at`.
  `actualizat` = momentul citirii noastre, fiindcă Stripe spune că ordinea evenimentelor nu e garantată. Întreținerea recitește singură abonamentele a căror
  perioadă s-a încheiat, deci un webhook pierdut nu lasă nimic deschis sau închis greșit (3 zile de așteptare a veștii).
- **Tabele în plus**: `setari` (codul webhook-ului, prețul), `retrageri` și `probe_folosite`. Datele de test și cele adevărate nu se amestecă (`live`).
- **Răspunsuri**: `stare.cont`; `date` are și `dispozitive`; `retragere` → `{ok, numar, primit, oprit}`; confirmarea unui email nou nu deschide sesiune.
  Contul neconfirmat răspunde la `intrare` cu `intrare-gresita` (încă nu are parolă); `neconfirmat` vine doar de la `porneste`.
  Coduri: 400 `email-gresit`, `parola-slaba`, `parola-gresita`, `termeni`, `cod-gresit`, `nume`, `confirmare`, `date-gresite`; 401 `neautentificat`, `intrare-gresita`;
  403 `neconfirmat`, `origine`; 404 `oprit`, `necunoscut`; 409 `email-folosit`, `ai-deja`, `fara-abonament`, `termen-depasit`; 413 `prea-mare`;
  429 `prea-multe`; 503 `stripe-nepregatit`, `stripe`, `indisponibil`.
- **Retragerea** fără intrare în cont (sau cu alt email decât al contului deschis) se înregistrează și primește mail, dar nu oprește singură nimic:
  altfel oricine ar opri abonamentul altcuiva. O rezolvă proprietarul din panou. Termenul se socotește de la prima plată (mai bun pentru client).
- Anularea la `plata-esuata` oprește abonamentul pe loc. Conturile neconfirmate se șterg după 7 zile.
- **Acordul** (`incepere_imediata`, `versiune_termeni`) se păstrează în metadatele abonamentului din Stripe.
- **Întreținerea** (`api/intretinere.php`): cel mult o dată pe minut, după răspunsul unei cereri obișnuite: coada de mail, curățenia, abonamentele, copia zilnică
  SQLite (în seif, `copii/`, 14 zile). Un cont șters mai rămâne în copii până la 14 zile. La MySQL, copia e treaba hostului.
- **Întoarcerea la `oprit`** cu abonamente plătite: Stripe încasează mai departe. Abonamentele se opresc întâi din Stripe.
- **Teste**: `tests/test_abonament.py`, `tests/e2e/cont*.test.mjs` (Stripe și mail false, pe calculatorul de test); pe MySQL cu `TEST_DB_DSN`, `TEST_DB_USER`, `TEST_DB_PASSWORD`.

### După verificarea independentă de securitate

- **Seiful** (`api/seif.php`): baza SQLite, cheia conturilor (`cheie.txt`, alta decât cea din `api/data/`) și copiile stau în `iamlio-seif-<aleator>/`, lângă
  site, în afara rădăcinii web, dacă serverul lasă; altfel în `api/data/seif-<aleator>/`. Locul e scris în `api/data/seif.php`, care cerut din browser nu
  arată nimic. Dacă semnul se pierde sau site-ul se mută cu tot cu seif, îl regăsește; dacă seiful lipsește, conturile refuză (503), nu fac o bază goală.
  **La mutarea pe alt host se copiază și folderul seifului.** Fișierele de dinainte din `api/data/` rămân la locul lor.
- **`api/data/` închis**: înainte de a scrie ceva, serverul își cere singur `api/data/abonament.json`; dacă îl primește, conturile nu pornesc (503, motivul în
  panou). Se ține minte 48 h, se verifică din nou zilnic și după fiecare publicare. Dacă hostul nu se poate chema singur, rămâne verificarea din publicare:
  înainte de urcare, `api/data/admin-info.json` și `citiri.json` de pe site-ul de acum nu trebuie să se vadă.
- **Dezvoltare locală**: `php -S` nu citește `.htaccess`, deci cu abonamentul pus se pornește cu `tests/e2e/ruter.php` (altfel serverul refuză) și cu
  `PHP_CLI_SERVER_WORKERS=4` (își trimite singur o cerere).
- **Limite pe oră**. Mailuri, separat pe fel și numărate doar când pleacă unul: 3 pe adresă de mail și rețea, 12 pe adresă de mail de oriunde („confirmă” și „ai deja
  cont” la un loc). Pe rețea: înregistrare și retrimitere câte 60 pe oră, dar 100 pe zi împreună; resetare 60 pe
  oră și 100 pe zi, de trei ori mai mult la IPv4 (școli, operatori mobili); coduri 300; retragere 30. La IPv6 se numără /64 și,
  de trei ori mai larg, /48. Pe zi, în total: înregistrare 600, resetare 400, retragere 300; atinsă, apare în panou, iar `inregistrare`,
  `retrimite` și `parola-uitata` dau 503 tuturor, înainte de căutarea adresei. Resetarea are și o rezervă de 100, pentru adresele la prima cerere din ziua aceea.
  Confirmarea unei retrageri fără cont nu se pierde: așteaptă la rând. Cererile din cont (`schimba-email`: 10 pe zi, `retragere`: 10 pe oră) au doar limita contului.
  Intrare: se numără doar parolele greșite, 10 pe adresă de mail și rețea, 300 pe rețea, 1000 pe adresă de mail de oriunde.
- **Dispozitiv cunoscut**: cookie `__Host-iamlio-stiut` (HttpOnly, un an, amprente semnate, fără date despre om), pus la intrare, confirmare și resetare. De pe el
  contează doar limita lui (10 greșeli pe oră), deci nimeni nu poate bloca intrarea altcuiva.
- **Cel mult 3000 de înregistrări neconfirmate**; cele mai vechi de o zi fac loc, altfel `inregistrare` răspunde 503 la fel pentru oricine.
- **Progresul**: serverul primește doar id-urile din `abonament.json` → `iduri` (activități, unități, povești, scrise la publicare), cel mult 100 KB. Restul cererilor: 4 KB.
  Poveștile personalizate nu sunt pe listă: progresul lor rămâne pe dispozitiv.
- **Un singur abonament**: `porneste` închide întâi paginile de plată deschise, apoi recitește abonamentele. `anuleaza`, `retragere` și `sterge` se aplică tuturor celor vii;
  `reia`, unuia singur. Fără webhook pregătit, `porneste` → `stripe-nepregatit`. Întreținerea caută la 10 minute plățile începute în ultimele două zile.
- **Stripe lent**: `stare` întreabă cel mult o dată la 10 secunde, o singură cerere, cel mult 4 s, fără reîncercare; după o cădere, 20 de secunde nimeni nu-l mai întreabă.
- **Proba o singură dată**: amprenta HMAC a emailului (fără „+ceva”; fără puncte la Gmail) și data probei rămân 24 de luni, și după ștergerea contului.
- **Dovada acordului** (`acorduri`): la ștergerea unui cont care a pornit vreodată accesul complet rămân 3 ani versiunea termenilor, data acordului și a
  pornirii și o amprentă a adresei, nu adresa. La un cont gratuit nu rămâne nimic.
- **Mailurile de contract** (`proba-a-inceput`, `abonament-activ`) sunt confirmarea pe suport durabil: cine oferă accesul (`operator` din
  `api/data/abonament.json`, scris de `interfata.py`), prețul, reînnoirea, anularea, retragerea cu data ei, termenii.
- **Retragerile** se păstrează 3 ani de la rezolvare. `date` are și `retrageri`, `mailuri`, `proba_folosita`.
- `abonament` refuză `proba` și `pornit` dacă lipsește `scripts/interfata.py` (testele serverului: `ABONAMENT_TEST=1`).
- Încercat și pe PHP 7.4, unde SQLite întoarce numerele ca text: `baza.php` le face numere.

### După a doua verificare

- **Mailurile cu cod** (confirmare, resetare, email-nou) poartă `generatie`-a contului de la cerere. Codul se face la trimitere, cu contul blocat, numai dacă
  generația e aceeași (crește la parolă nouă, „ieși de peste tot”, confirmare, oprire) și, la confirmare și resetare, dacă adresa mailului e și acum a contului.
- **`email-cerut`** nu ține de generație: intrusul ar opri mailul victimei schimbând parola. Fiecare cerere are un număr (`rang`); `opreste-email` șterge, în
  aceeași tranzacție, codurile și mailurile de oprire ale cererilor de la acel număr încolo. Cele mai vechi rămân: adresa cea mai veche are ultimul cuvânt.
- La oprire, adresa înlocuită primește `email-revenit`.
- **Emailul din Stripe**: `email_de_trimis` rămâne 1 până îl primește Stripe; întreținerea reia la 10 minute.
- **Contestațiile** (`contestatii`: id, client Stripe, data, rezolvarea): rezolvarea vine prin `charge.dispute.closed` sau, dacă se pierde, dintr-o întrebare pe săptămână.
  Se șterg la 13 luni de la rezolvare; clientul se uită de îndată ce contestația e încheiată și contul șters. Evenimentul e nou: după publicare se apasă
  din nou „Pregătește Stripe” dacă webhook-ul exista deja.
- `erori.php` taie ce e după `#` și `?` din sursă și pagină (rămâne doar `?id=<poveste>`) și codurile din mesaj.

### După a treia verificare

- **Coada de mailuri**: 10 pe rundă, întâi `resetare` și `email-cerut`, apoi `confirmare`, `ai-deja-cont` și `email-nou`, apoi restul. Confirmările retragerilor
  cerute fără cont au șablonul lor (`retragere-publica`): cel mult 3 pe rundă, după toate celelalte, și una singură în așteptare pe adresă, cu toate numerele.
- Un mail pus cât altă cerere trimite pleacă în aceeași treabă: după ce coada s-a golit, se mai verifică o dată.
- Prima cerere de resetare a zilei se ține minte (amprentă, o zi) pentru orice adresă scrisă, cu sau fără cont, deci rezerva nu spune cine are cont.
- `stage` nu copiază din `public/api/data/` decât `.htaccess`. Paginile copilului nu au prețuri; poarta oprește și clicul pe rotiță.
