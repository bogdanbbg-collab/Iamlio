# Panoul de administrare: tot site-ul într-un loc

Cererea proprietarului: „să putem administra tot site-ul: traficul, userii, jocurile, performanțele etc.”, securizat și profesionist. Panoul e
la **`/admin/`** (`admin.html` duce acolo); cel vechi a fost scos cu totul. Proprietarul nu e programator: cuvinte simple, întâi răspunsul,
apoi detaliul.

## Reguli
- **Copiii nu se urmăresc.** Doar totaluri pe zi; niciun cookie pentru vizitatori, nicio adresă IP păstrată, niciun istoric al unui copil, nimic
  trimis altcuiva. **O singură regulă:** orice număr de vizitatori de la 1 la 4 (total, pe zi, pe oră, pe dispozitiv, pe pagină) se arată ca
  „sub 5”, în panou și în CSV; regula e scrisă și în panou.
  Mediile și procentele nu dau de gol un număr ascuns: media devine „sub 5”, procentul e o margine („cel puțin”, „cel mult”).
- Mărimi mărginite: doar id-uri din listele site-ului, limită pe rețea, fișiere care nu cresc fără sfârșit (400 de zile, apoi luni; citirile pe
  povești 120 de zile sau mai puțin dacă fișierul trece de 4 MB, apoi luni, plus totalul fiecărei zile).
- Merge și cu conturile oprite. Datele vechi (vizite, citiri, păreri) rămân și se citesc.
- Măsurarea nu încetinește site-ul: `sendBeacon`, grupat, după activitate; o cădere a ei nu se vede.
- Ce se numără e scris, pe înțelesul părinților, în `public/confidentialitate.html` și `public/confidentialitate-conturi.html`. Un lucru
  nou numărat se scrie întâi acolo.

## Meniul panoului
1. **Azi**: ce s-a întâmplat azi față de media ultimelor 7 zile întregi, cele mai citite și cele mai jucate, iar cu conturile pornite, conturi noi și
   încasări; „De rezolvat” (retrageri, erori, mailuri blocate, cote aproape pline, povești care așteaptă, pagini lente, activități prea grele,
   scăderea bruscă a traficului, multe intrări greșite), întâi cele grave, fiecare spus pe înțeles și cu legătură spre cardul lui
   (`admin/#performanta/erori`: secțiunea, apoi titlul cardului).
2. **Trafic**: vizitatori și afișări pe 7/30/90 de zile și 12 luni, comparate cu perioada dinainte (doar zile întregi, fără azi;
   azi e punctat pe grafic); paginile; de unde vin; dispozitivele; ziua și ora.
3. **Povești**: deschise și terminate (amândouă din foile văzute: prima și ultima), pagina la care se opresc cei mai mulți, păreri; contorul public,
   separat.
4. **Jocuri și lecții**: pentru fiecare nivel: începute, terminate, câți renunță, greșeli în medie, minute; „prea grele” și „nejucate” în față.
5. **Useri**: conturi noi, confirmate, folosite în ultimele 30 de zile; probă → plătitor, anulări, venit pe lună (estimat: abonamente active și neanulate × preț;
   suma exactă e în Stripe); căutare doar după emailul exact, cu acțiunile: retrimite confirmarea, trimite linkul de parolă, ieșire de pe toate
   dispozitivele, ștergere (cu adresa scrisă din nou); retragerile, plățile contestate, starea Stripe și a mailurilor, intrarea în probă, mailul
   de probă. Nu se văd parola, cardul sau progresul copilului.
6. **Performanță**: LCP, INP, CLS (p75; „bun” sau „slab” abia de la 20 de măsurători; întâi cele slabe), erorile, disponibilitatea (verificarea de la 3 ore), consumul și cotele.
   Ultimele două se împrospătează la publicare.
7. **Conținut**: ce e pe site, ce e gratuit, ce e neverificat sau nepublicat, cu legături spre previzualizare.
8. **Setări**: sesiunile, al doilea pas, culorile, jurnalul, descărcarea CSV.

## Măsurarea
- `assets/js/masurare.js` trimite vizita (`api/vizita.php`) și, la plecarea din pagină, un singur pachet (`api/masurare.php`, cel mult 6000 de octeți):
  `{p, atinge, a, s, v}` = pagina, ecran tactil, activitățile, foile poveștii, viteza.
- `api/masuratori.php` ține `api/data/masurare/zi-*.json`; după 400 de zile, `luna-*.json`. Forma e descrisă la începutul fișierului.
- `masurare`, `vizita`, `erori`, `citiri`, `parere`: refuză cererile venite de pe alt site (`Sec-Fetch-Site`). Limitele sunt pe rețea (la IPv6, prefixul), cu
  amprente zilnice în fișiere separate, cel mult 20.000 pe zi; un fișier de date umflat nu se mai citește. Când lista de amprente e plină,
  se renunță la verificarea repetării, nu la numărare.
- O rețea poate începe aceeași activitate de cel mult 5 ori într-un pachet și de 60 de ori pe zi.
- Când lista de erori e plină, ies întâi cele văzute de o singură rețea.
- Erorile: cotă pe rețea; primele trei ale fiecărei rețele se notează chiar dacă plafonul zilei e atins, ca un val fals să nu le ascundă.
- Roboții declarați și browserul administratorului (și după ieșire) nu se numără.

## Securitate (`api/paza.php`)
- Fără `ADMIN_PASSWORD` și `ADMIN_ACTIVARE` (minimum 12 semne, diferit de parolă), panoul spune doar ce lipsește: nicio dată.
- **Doi pași, mereu.** Prima intrare: parola + codul de activare, apoi telefonul (TOTP, RFC 6238; codul QR se face în browser) și 10 coduri de
  rezervă arătate o singură dată. Un cod merge o singură dată. Telefonul se dezleagă cu un `ADMIN_ACTIVARE` nou, publicat.
- **Sesiuni pe server**, doar ca amprente: 30 de minute nefolosite, 12 ore în total, listă și „Închide celelalte”. Cookie-uri `__Host-`, HttpOnly,
  Secure, SameSite=Strict. O parolă nouă închide tot.
- **Limite**, pe oră: 10 greșeli pe rețea, 10 pe un dispozitiv cunoscut, 40 în total (400 cât telefonul nu e legat). Greșelile altora nu îl pot
  opri pe proprietar: dispozitivul cunoscut are limita lui, iar un cod de rezervă adevărat trece de total; unul ghicit intră în el. Același
  mesaj la orice greșeală, iar panoul nu spune dacă telefonul e legat; se poate deduce doar din limita totală (la câte greșeli se oprește), ceea
  ce nu ajută la intrare. La legare, totalul pornește de la zero.
- **Acțiunile**: doar POST cu JSON, origine bună și semnul sesiunii; cele din `ACTIUNI_GRAVE` cer din nou parola și un cod nou.
- **Jurnal** doar cu adăugare, fără IP, parole sau coduri: numai fapte făcute cu o sesiune, cu rezultatul lor („reușit” sau „încercare nereușită”).
  Intrările greșite stau separat (`admin-greseli.json`), un rând pe oră.
- **Retragerile**: numele, adresa și suma se văd abia la cerere (rămâne în jurnal), înainte de returnare. Proprietarul primește un mail fără
  datele clientului, cel mult unul pe oră. Mail la dispozitiv nou și la multe greșeli, dacă există `ADMIN_EMAIL`.
- Pagina: CSP fără cod în linie, `no-store`, `noindex`, fără încadrare în alt site. Din `api/` se deschid doar fișierele din lista `api/.htaccess`.
- Previzualizarea poveștilor cere aceeași sesiune. Un singur administrator azi; drepturile trec prin `are_voie` (`ROLURI`), ca loc pentru alții.
- Tot ce vine de la vizitatori e text (`textContent`), nu HTML; CSV fără formule.

## Aspectul
Sobru; Lio doar în logo. Meniu la stânga pe calculator, bară jos și sertar pe telefon; deschis și închis la culoare. Fiecare grafic are valorile
la atingere și un tabel; o stare e semn + cuvânt, nu doar culoare. Toate culorile sunt variabile la începutul lui `panou.css`.

## Testele
`tests/e2e/panou-api.test.mjs` (serverul), `admin.test.mjs` (interfața; `CAPTURI=<folder>` salvează imaginile), `cont-panou.test.mjs` (userii și plățile),
`apache.test.mjs`, `tests/test_panou.py` (publicarea). Ajutoarele și datele inventate: `panou-fals.mjs`.

## Ce nu intră acum
Scrierea sau modificarea poveștilor din panou, schimbarea prețului și a conținutului gratuit din panou: așteaptă răspunsul proprietarului.

Etapa următoare: rezumat periodic pe mail, evoluția abonaților în timp, alegerea liberă a zilelor, însemnări pe grafic, aprobarea poveștilor din panou.
