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

`DB_DSN`/`DB_USER`/`DB_PASSWORD` din secrete → MySQL (utf8mb4, InnoDB). Fără ele → SQLite în `api/data/conturi.sqlite` (WAL): bun pentru
probă și teste. Migrări numerotate, aplicate sub blocare. Numai interogări pregătite. Timpul în secunde UTC.

- `utilizatori`: id (aleator, 128 biți, text), email (normalizat, unic), parola (hash), email_confirmat, creat, acord_termeni (versiune + timp),
  stripe_client, proba_folosita (timp), stare, sters
- `sesiuni`: amprenta (sha256 a codului), utilizator, creat, vazut, expira, dispozitiv („Safari · telefon”)
- `coduri`: amprenta, utilizator, fel (confirmare, resetare, email-nou, stergere), date, expira, folosit
- `abonamente`: utilizator, stripe_abonament, stare, perioada_sfarsit, proba_sfarsit, anulat_la_sfarsit, actualizat (timpul evenimentului Stripe)
- `profiluri`: id, utilizator, porecla („Copilul meu” implicit), progres (JSON), versiune, actualizat. Interfața de acum folosește un singur
  profil; tabela e gata pentru mai mulți copii. **Fără nume real, dată de naștere sau fotografie.**
- `evenimente_stripe` (id unic, primit, tratat), `mailuri` (coada: către, șablon, date, stare, încercări, următoarea), `limite`, `jurnal`
  (fapte de securitate fără IP întreg, 90 de zile)

## 5. API-ul (`api/cont.php`, `api/abonament.php`, `api/stripe.php`, `api/continut.php`)

JSON peste tot. Cererile care schimbă ceva: `POST` cu `Content-Type: application/json`, antetul `X-Iamlio: 1` și `Origin` de pe site (altfel 403).
Erori: `{"eroare": "<cod>", "mesaj": "<pentru om>", "camp": "<opțional>"}`.

`api/cont.php?f=`
- `stare` (GET) → `{autentificat, email, confirmat, acces: "gratuit"|"tot", abonament: {stare: "fara"|"proba"|"activ"|"plata-esuata"|"anulat"|"expirat", pana_la, se_reinnoieste, proba_disponibila}, progres_versiune}`
- `inregistrare` {email, parola, termeni: true, progres?} → 200 mereu la fel, fie că emailul există sau nu (dacă există, primește un mail
  „ai deja cont”); trimite confirmarea; intră în cont doar după confirmare
- `confirmare` {cod} → cont confirmat și sesiune · `retrimite` {email}
- `intrare` {email, parola} · `iesire` · `iesire-peste-tot`
- `parola-uitata` {email} (răspuns mereu la fel) · `parola-noua` {cod, parola} (închide toate sesiunile)
- `schimba-parola` {veche, noua} · `schimba-email` {parola, email} (se confirmă pe adresa nouă, anunț pe cea veche)
- `progres` GET → {versiune, date} · POST {date} → unirea pe server, întoarce rezultatul unit
- `date` (GET, descărcarea datelor mele) · `sterge` {parola} (anulează abonamentul în Stripe imediat, șterge tot; facturile rămân la Stripe)

`api/abonament.php?f=`
- `porneste` → {adresa} Stripe Checkout: `mode=subscription`, `locale=ro`, preț după `lookup_key=iamlio_lunar`, 7 zile de probă dacă
  `proba_folosita` e gol, card cerut la început (`PROBA_CARD=mereu`; `optional` → `payment_method_collection=if_required` și
  `missing_payment_method=cancel`), `client_reference_id`, cheie de idempotență. Cere email confirmat.
- `portal` → {adresa} Stripe Customer Portal (card, facturi, anulare) · `anuleaza` / `reia` (la sfârșitul perioadei, direct din cont)
- `retragere` {nume, email, confirmare} → funcția de retragere din 14 zile: înregistrată cu dată și oră, mail de confirmare imediat, anulare
  imediată; banii se returnează din panoul de administrare (un singur clic, prin Stripe).

`api/stripe.php` — webhook: semnătură HMAC verificată pe corpul brut (toleranță 5 min, mai multe `v1`), fiecare eveniment o singură dată,
ordinea nu contează (la orice eveniment se citește abonamentul din nou din Stripe). `checkout.session.completed`,
`customer.subscription.created|updated|deleted|trial_will_end`, `invoice.paid|payment_failed`, `charge.refunded`.
Accesul se dă **numai** din starea citită de pe serverul Stripe, niciodată din adresa de întoarcere. `past_due`: 7 zile de răgaz, cu mail.

Stripe prin cURL, fără biblioteci (`api/stripe-client.php`), versiune de API fixată. „Pregătește Stripe” din panoul de administrare creează singur,
de câte ori e apăsat, fără dubluri: produsul, prețul (9,99 lei/lună, `lookup_key`), portalul, webhook-ul (secretul lui rămâne în baza de date).

## 6. Mailuri (`api/mailuri.php`)

SMTP autentificat, TLS verificat (`SMTP_HOST/PORT/USER/PASSWORD/FROM`); fără ele, `mail()` al hostului. HTML simplu + text, în română, cu Lio.
Prin coadă, cu reîncercări; o cădere a mailului nu strică înregistrarea. Șabloane: confirmare, ai-deja-cont, bun-venit, resetare,
parola-schimbata, email-nou, email-schimbat, proba-a-inceput (data primei plăți, suma, cum anulezi), proba-se-termina (la `trial_will_end`),
abonament-activ, plata-esuata, anulare, retragere, cont-sters. Cele de serviciu nu cer acord; **nu** trimitem mail publicitar fără acord separat.

## 7. Securitate

- `password_hash` (Argon2id dacă există, altfel bcrypt cost 12, cu parola trecută întâi prin sha384+base64), minimum 10 caractere, listă de parole foarte folosite.
- Cookie `__Host-iamlio` (pe http local: `iamlio_sesiune`): 256 biți aleatori, HttpOnly, Secure, SameSite=Lax, 30 de zile, cod nou la fiecare intrare.
- Limite pe adresă IP (amprentă HMAC, IPv6 /64) și pe email: intrare, înregistrare, resetare, retrimitere. Timp de răspuns egal.
- Codurile din mail: o singură folosire, amprentă în bază, 24 h confirmare, 1 h resetare; codul stă după `#` în adresă (nu ajunge în jurnale)
  și se folosește doar la apăsarea unui buton (scanerele de mail deschid singure linkurile).
- Datele cardului nu trec niciodată pe la noi. Cheile Stripe nu ajung în browser, în jurnal sau în mesaje de eroare.
- CSP rămâne strict: plecarea la Stripe e o navigare, nu un script străin.

## 8. Interfața

- **Copilul** nu vede prețuri, formulare sau îndemnuri de cumpărare. La ceva încuiat: Lio, un lacăt prietenos, „Cheamă un om mare!” și drumul
  înapoi la ce e gratuit. Butonul „Sunt părinte” trece prin poarta părinților (o socoteală scrisă în cuvinte), apoi arată oferta.
- **Fereastra de bun venit** (părinte, fără cont): o dată pe zi cel mult, la a doua pagină sau după prima activitate terminată, niciodată în timpul
  unui joc, lecții sau povești. Ce primește + cifrele + „Încearcă 7 zile gratuit” + „Am deja cont” + „Mai târziu”, ✕ vizibil, Escape,
  accesibilă. Fără înșelătorii: fără cronometre false, fără buton de refuz ascuns; prețul și reînnoirea scrise lângă buton.
- **Pagini noi**: `abonament/` (prezentarea: beneficii, siguranță, cifre, ce e gratuit, preț, întrebări), `cont/` (intrare, înregistrare,
  confirmare, resetare, contul meu: abonament, anulare, parolă, email, dispozitive, date, ștergere), `termeni.html`, `retragere.html`.
- **Cifrele sunt mereu calculate** (`cont.json` → `cifre`: povești, jocuri, niveluri, lecții, materii, vârste) la fiecare publicare;
  în HTML `<span data-cifra="lectii">`, scris de `stage`. Niciun număr scris de mână.
- **Progresul**: `iamlio.js` rămâne sursa pe dispozitiv; `cont.js` îl trimite (după salvare, cel mult o dată la 10 s, și la plecarea de pe pagină)
  și unește ce vine cu `mergeProgress`. Se sincronizează: progresul, unitățile câștigate, favoritele, pagina din povești. Merge și fără internet.
  Pe un dispozitiv cu alt cont, progresul nu se amestecă fără întrebare.
- În `oprit`, singurul lucru nou permis e nimic.

## 9. Ce trebuie de la proprietar

Pentru probă: `STRIPE_SECRET_KEY` (test). Înainte de `pornit`: firma (denumire, CUI, adresă), contul Stripe verificat, baza MySQL, căsuța de mail,
textele legale citite de un avocat, facturarea stabilită cu contabilul, repository-ul privat.

## 10. Precizări și abateri din construirea serverului (completează secțiunile 1, 3, 4 și 5)

- **Când se pune modul**: `stage` face mereu întâi site-ul `oprit`; `python3 scripts/stories.py abonament <folder>` (`scripts/abonament.py`) pune
  peste el `proba` sau `pornit`, după variabila ABONAMENT (`stage` o cheamă singur). În publicare e un pas separat, după toate testele și chiar
  înainte de urcare, cu `--secrete`: doar el primește cheile și scrie `api/data/secrete.php`. Testele rulează fără nicio cheie.
  La `oprit` nu există nici `assets/cont.json`. `stage` cheamă `interfata.prepare(site, "oprit")`; restul interfeței îl cheamă comanda `abonament`.
- **Conținutul încuiat iese din partea publică** (mai strict decât secțiunea 3): la `pornit`, fișierele se mută în `api/data/continut/`, iar variantele
  filtrate stau gata făcute în `api/data/continut/gratuit/`. Dacă `.htaccess` ar fi ignorat, s-ar vedea 404, nu povestea. La `proba` rămân și la
  locul lor, pentru toată lumea. Regula din `.htaccess` o scrie comanda, deci la `oprit` fișierul e exact cel din `public/`; semnul
  `abonament-pornit` rămâne pentru PHP. Poveștile gratuite și fișierele de joc gratuite în întregime vin direct, fără PHP.
- Fișierele filtrate au `"incuiat": true`, doar lecțiile sau jocurile gratuite, fără recapitulări, și doar replicile și cuvintele folosite de ele.
- **Stripe**: versiunea `2026-12-16.endive`. Perioada se citește din `items.data[0]`; anularea, din `cancel_at_period_end` sau `cancel_at`.
  `actualizat` = momentul citirii noastre, fiindcă Stripe spune că ordinea evenimentelor nu e garantată. Întreținerea recitește singură abonamentele a căror
  perioadă s-a încheiat, deci un webhook pierdut nu lasă nimic deschis sau închis greșit (3 zile de așteptare a veștii).
- **Tabele în plus**: `setari` (codul webhook-ului, prețul, cheia de semnare) și `retrageri`. Datele de test și cele adevărate nu se amestecă (`live`).
- **Răspunsuri**: `stare.cont`; `date` are și `dispozitive`; `retragere` → `{ok, numar, primit, oprit}`; confirmarea unui email nou nu deschide sesiune.
  Coduri: 400 `email-gresit`, `parola-slaba`, `parola-gresita`, `termeni`, `cod-gresit`, `nume`, `confirmare`, `date-gresite`; 401 `neautentificat`, `intrare-gresita`;
  403 `neconfirmat`, `origine`; 404 `oprit`, `necunoscut`; 409 `email-folosit`, `ai-deja`, `fara-abonament`, `termen-depasit`; 413 `prea-mare`;
  429 `prea-multe`; 503 `stripe-nepregatit`, `stripe`, `indisponibil`.
- **Retragerea** fără intrare în cont (sau cu alt email decât al contului deschis) se înregistrează și primește mail, dar nu oprește singură nimic:
  altfel oricine ar opri abonamentul altcuiva. O rezolvă proprietarul din panou. Termenul se socotește de la prima plată (mai bun pentru client).
- Anularea la `plata-esuata` oprește abonamentul pe loc. Conturile neconfirmate se șterg după 7 zile.
- **Acordul** (`incepere_imediata`, `versiune_termeni`) se păstrează în metadatele abonamentului din Stripe.
- **Întreținerea** (`api/intretinere.php`): cel mult o dată pe minut, după răspunsul unei cereri obișnuite: coada de mail, curățenia, abonamentele, copia zilnică
  SQLite (`api/data/copii/`, 14 zile). Un cont șters mai rămâne în copii până la 14 zile. La MySQL, copia e treaba hostului.
- **Întoarcerea la `oprit`** cu abonamente plătite: Stripe încasează mai departe. Abonamentele se opresc întâi din Stripe.
- **Teste**: `tests/test_abonament.py`, `tests/e2e/cont*.test.mjs` (Stripe și mail false, pe calculatorul de test); pe MySQL cu `TEST_DB_DSN`, `TEST_DB_USER`, `TEST_DB_PASSWORD`.
