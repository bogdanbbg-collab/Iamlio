# Panoul de administrare: tot site-ul într-un loc

Cererea proprietarului: „să putem administra tot site-ul: traficul, userii, jocurile, performanțele etc.”
Pornește de la panoul de azi (`public/admin.html`, `assets/js/admin.js`, `api/admin.php`, `api/admin-conturi.php`), care are deja vizite,
citiri, păreri, erori, consum, conturi și abonament. Proprietarul nu e programator: cuvinte simple, întâi răspunsul, apoi detaliul.

## Reguli
- **Copiii nu se urmăresc.** Doar totaluri pe zi; niciun cookie nou, nicio adresă IP păstrată, niciun istoric al unui copil, nimic trimis
  altcuiva. Un singur număr mic se arată ca „sub 5” acolo unde ar putea descrie o familie.
- Mărimi mărginite: doar id-uri din listele site-ului, limită pe rețea, fișiere care nu cresc fără sfârșit (400 de zile, apoi luni).
- Merge și cu conturile oprite. Datele vechi (vizite, citiri) rămân.
- Măsurarea nu încetinește site-ul: `sendBeacon`, grupat, după activitate; o cădere a ei nu se vede.

## Meniul panoului
1. **Azi**: ce s-a întâmplat azi față de media ultimelor 7 zile; „De rezolvat” (erori noi, retrageri, mailuri blocate, cote aproape pline).
2. **Trafic**: vizitatori și afișări pe 7/30/90 de zile și 12 luni, comparate cu perioada dinainte; paginile; de unde vin (Google, rețele sociale,
   asistenți AI, direct, alt site: doar numele site-ului); telefon/tabletă/calculator; ziua și ora.
3. **Povești**: deschise, terminate (ajunse la „Sfârșit”), pagina la care se opresc cei mai mulți, păreri.
4. **Jocuri și lecții**: pentru fiecare nivel: începute, terminate, câți renunță, greșeli în medie, minute; „prea grele” și „nejucate” în față.
5. **Useri**: conturi noi pe zi, confirmate, active în ultimele 30 de zile; probă → plătitor, anulări, încasări lunare; căutare după emailul exact,
   cu starea contului și acțiuni: retrimite confirmarea, trimite linkul de parolă, ieșire de pe toate dispozitivele, ștergere la cererea omului
   (cu confirmare scrisă). Nu se văd parola, cardul sau progresul copilului. Fiecare acțiune se scrie în jurnal.
6. **Performanță**: cât de repede se deschid paginile la oamenii adevărați (LCP, INP, CLS: p75 pe zi, pagină și fel de dispozitiv, din histograme),
   erorile, disponibilitatea (din verificarea de la 3 ore), consumul și cotele.
7. **Conținut**: ce e pe site, ce e gratuit și ce e încuiat, ce poveste e verificată sau nepublicată, cu legături spre previzualizare.
8. **Setări**: sesiunile panoului, al doilea pas la intrare, jurnalul acțiunilor, export CSV.

## Securitate
- Al doilea pas la intrare (TOTP, aplicație pe telefon), obligatoriu înainte ca lista de useri să fie vizibilă; coduri de rezervă; fără coduri în log.
- Sesiune scurtă, legată de cookie `__Host-`, SameSite=Strict; acțiunile cer origine bună și un semn anti-CSRF; cele grave cer din nou parola.
- Tot ce vine de la vizitatori (referer, erori, nume) e text, nu HTML; CSV fără formule.

## Ce nu intră acum
Scrierea sau modificarea poveștilor din panou, schimbarea prețului și a conținutului gratuit din panou: așteaptă răspunsul proprietarului.
