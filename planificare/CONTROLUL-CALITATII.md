# Controlul calității

Orice modificare a site-ului trece prin acest cerc, făcut de **agenți diferiți** (definiți în `.claude/agents/`):

1. **tester-iamlio** — câte unul pe zonă, în paralel: prima pagină și grafica; jocuri; lecții; povești și cititor; voci.
2. **reparator-iamlio** — repară lista, caută aceeași problemă în tot site-ul, adaugă teste.
3. **verificator-iamlio** — alt agent, care nu a lucrat la reparații, confirmă fiecare punct cu ochii lui.
4. Ce nu e rezolvat se întoarce la pasul 2. Se publică abia când verificatorul spune SE PUBLICĂ.
5. După publicare, un tester repetă verificarea scurtă pe https://iamlio.ro.

La o modificare mică ajunge un singur tester, pe zona atinsă, dar reparatorul și verificatorul rămân separați.
Un asistent care nu poate porni agenți face aceiași pași pe rând, cu lista de mai jos.

## Ecrane

iPhone 390×664 (cu barele browserului) și 390×844, telefon mic 320×568, telefon culcat 844×390, tabletă 820×1180 și
1180×820, calculator 1440×900. Ziua și seara (prima pagină se schimbă după oră).

## Lista

**Imagini.** Fiecare personaj are două mâini, două picioare și o coadă întreagă, nimic în plus. Nimic tăiat, zimțat sau
transparent în interior (se verifică pe fundal magenta). Fără litere. Imaginea arată ce spune textul; personajul arată la
fel pe toate paginile.

**Așezare.** Nimic nu acoperă altceva: balon peste titlu, personaj peste personaj, obiect în spatele butoanelor. Nimic
tăiat jos. Titlurile nu se rup urât. Textul se citește pe orice fundal.

**Mișcare.** Obiectul luat nu își târăște cartonașul și nu acoperă ținta. Se privește și mijlocul animației, nu doar capetele.

**Navigare.** Din orice ecran se vede cum ieși, inclusiv în timpul jocului și la final. Butonul „înapoi” al telefonului
merge. Reîncărcarea nu strică nimic. Atingerile rapide sau duble nu strică nimic.

**Jocuri și lecții.** Un singur răspuns corect, chiar corect. Imaginea se recunoaște și se potrivește cu cuvântul. Stelele
se înțeleg. Lio spune exact ce scrie. Explicația e corectă și pe înțelesul vârstei.

**Voci.** Nicio replică lipsă, tăiată, suprapusă sau cu zgomot. Intonație vie, nu robotică.

**Texte.** Română corectă, cu diacritice, propoziții scurte.
