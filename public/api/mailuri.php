<?php
// Mailurile de serviciu (confirmare, parolă, abonament). Trec printr-o coadă în baza de date: o cădere a serverului de mail
// nu strică înregistrarea, iar mailul pleacă la următoarea încercare. Fișierul nu răspunde singur la nimic.
require_once __DIR__ . '/conturi.php';

const MAIL_REINCERCARI = [60, 300, 1800, 7200, 21600, 43200]; // după atâtea secunde; apoi se renunță
const MAIL_PE_RUNDA = 10;
const RETRAGERI_PE_RUNDA = 3; // confirmările retragerilor cerute fără cont, după toate celelalte
const COD_CONFIRMARE = 86400;
const COD_RESETARE = 3600;
const COD_OPRIRE = 259200; // „nu eu am cerut”, pe adresa veche: 3 zile

// Mailurile pe care le poate cere oricine, fără cont: [pe oră pentru o adresă, de pe aceeași rețea; pe oră pentru o adresă, de oriunde;
// pe zi, în total]. Fiecare fel are limitele lui: cine cere multe înregistrări pe adresa cuiva nu îi blochează resetarea parolei.
// Cererile din cont (schimbarea adresei) au limita contului și nu intră aici.
const MAILURI_LIMITE = ['inregistrare' => [3, 12, 600], 'resetare' => [3, 12, 400], 'retragere-publica' => [3, 3, 300]];
// După limita pe zi, atâtea resetări în plus, doar pentru adresele la prima cerere din ziua aceea. La înregistrare nu ar ajuta:
// cine cere în serie scrie oricum mereu altă adresă.
const MAILURI_REZERVA = ['resetare' => 100];
const MAILURI_CU_COD = ['confirmare', 'resetare', 'email-nou', 'email-cerut'];

// „Confirmă” și „ai deja cont” se numără la un loc: altfel limita ar spune cine are cont.
function fel_mail($sablon)
{
    return in_array($sablon, ['confirmare', 'ai-deja-cont'], true) ? 'inregistrare' : $sablon;
}

function plafon_mail_atins($sablon)
{
    return limita_atinsa('mail-zi', fel_mail($sablon), MAILURI_LIMITE[fel_mail($sablon)][2], 86400);
}

// Mai e loc azi pentru cererea asta? Se întreabă înainte de a căuta adresa, deci răspunsul nu spune cine are cont: prima cerere a
// zilei se ține minte pentru orice adresă scrisă în formular.
function loc_de_mail($fel, $email)
{
    $rezerva = MAILURI_REZERVA[$fel] ?? 0;
    $prima = $rezerva && $email !== '' && sub_limita('mail-prima-' . $fel, $email, 1, 86400);
    return !limita_atinsa('mail-zi', $fel, MAILURI_LIMITE[$fel][2] + ($prima ? $rezerva : 0), 86400);
}

function cere_loc_de_mail($fel, $email)
{
    if (!loc_de_mail($fel, $email)) {
        eroare(503, 'indisponibil', 'Sunt prea multe cereri acum și nu pot trimite mailul. Mai încearcă peste câteva ore sau scrie-mi la contact@iamlio.ro.');
    }
}

// Se cheamă doar când mailul chiar ar pleca. Limita largă crește doar după cea îngustă: o singură rețea nu o poate umple.
function voie_mail($sablon, $email)
{
    $fel = fel_mail($sablon);
    list($retea, $adresa, $zi) = MAILURI_LIMITE[$fel];
    if (!sub_limita('mail-' . $fel, $email . '|' . retea_curenta(), $retea, 3600) || !sub_limita('mail-' . $fel . '-total', $email, $adresa, 3600)) {
        return false;
    }
    $voie = sub_limita('mail-zi', $fel, $zi + (MAILURI_REZERVA[$fel] ?? 0), 86400); // rezerva o păzește loc_de_mail()
    if (plafon_mail_atins($fel)) {
        pune_setare('mail_limita_' . $fel, (string) time()); // semnalul din panou
        record_error('server', 'Mail: s-a atins limita pe zi pentru „' . $fel . '” (' . $zi . '); poate cere cineva mailuri în serie', 'mailuri.php', 0);
    }
    return $voie;
}

// Codurile trimise până acum, și cele din mailurile care încă așteaptă, nu mai merg: contul trece la altă generație. Rămâne doar
// „nu eu am cerut” de pe adresa veche: altfel un intrus l-ar șterge schimbând parola. Se cheamă în cu_contul().
function anuleaza_coduri($utilizator)
{
    interogare('UPDATE utilizatori SET generatie = generatie + 1 WHERE id = ?', [$utilizator]);
    interogare("DELETE FROM mailuri WHERE utilizator = ? AND stare = 'asteapta' AND sablon IN ('confirmare', 'resetare', 'email-nou')", [$utilizator]);
    interogare("DELETE FROM coduri WHERE utilizator = ? AND fel <> 'oprire-email'", [$utilizator]);
}

// După „nu eu am cerut” de la cererea cu numărul $rang: nici codurile de oprire ale cererilor de după ea, trimise sau în așteptare.
// Cine a mutat adresa a putut cere încă o mutare, ca să primească și el unul. Cele dinainte rămân: adresa mai veche are ultimul
// cuvânt, deci intrusul nu poate opri oprirea.
function anuleaza_opririle($utilizator, $rang)
{
    foreach (['mailuri' => ['id', "stare = 'asteapta' AND sablon = 'email-cerut'"], 'coduri' => ['amprenta', "fel = 'oprire-email'"]] as $tabela => $c) {
        foreach (randuri("SELECT $c[0], date FROM $tabela WHERE utilizator = ? AND $c[1]", [$utilizator]) as $rand) {
            if ((int) (json_decode((string) $rand['date'], true)['rang'] ?? 0) >= $rang) {
                interogare("DELETE FROM $tabela WHERE $c[0] = ?", [$rand[$c[0]]]);
            }
        }
    }
}

// Un cod se face la trimitere, poate la ore după cerere. Numai dacă între timp contul nu a trecut la altă generație și, la confirmare
// și resetare, dacă adresa mailului e și acum a contului.
function cod_permis($m, $utilizator)
{
    if ($m['sablon'] === 'email-cerut') {
        return true; // nu ține de generație: intrusul ar opri mailul schimbând parola; anuleaza_opririle() îl scoate din coadă
    }
    return (int) $m['generatie'] === (int) $utilizator['generatie'] && ($m['sablon'] === 'email-nou' || $m['catre'] === $utilizator['email']);
}

// Textul mailului, cu codul lui; null (iar mailul dispare din coadă) dacă a fost anulat sau contul nu mai există.
function pregateste_mailul($m)
{
    return tranzactie(function () use ($m) {
        $blocat = pe_mysql() ? ' FOR UPDATE' : '';
        $utilizator = $m['utilizator'] === null ? null : un_rand('SELECT * FROM utilizatori WHERE id = ?' . $blocat, [$m['utilizator']]);
        $rand = un_rand('SELECT date FROM mailuri WHERE id = ?' . $blocat, [$m['id']]);
        if (!$rand) {
            return null;
        }
        if (in_array($m['sablon'], MAILURI_CU_COD, true) ? !$utilizator || !cod_permis($m, $utilizator)
            : $m['utilizator'] !== null && !$utilizator && !in_array($m['sablon'], ['cont-sters', 'retragere'], true)) {
            interogare('DELETE FROM mailuri WHERE id = ?', [$m['id']]);
            return null;
        }
        return mail_scris($m['sablon'], json_decode($rand['date'], true) ?: [], (string) $m['utilizator']);
    });
}

// Codul din link nu se scrie în coadă: se face abia când pleacă mailul, iar în bază rămâne doar amprenta lui.
function pune_mail($catre, $sablon, $date = [], $utilizator = null)
{
    $acum = time();
    $generatie = in_array($sablon, MAILURI_CU_COD, true)
        ? (int) valoare('SELECT generatie FROM utilizatori WHERE id = ?', [$utilizator]) : 0;
    adauga('mailuri', ['generatie' => $generatie, 'id' => id_nou(), 'utilizator' => $utilizator, 'catre' => $catre, 'sablon' => $sablon,
        'date' => json_encode($date, JSON_UNESCAPED_UNICODE), 'stare' => 'asteapta', 'urmatoarea' => $acum, 'creat' => $acum]);
}

// Confirmarea unei retrageri cerute fără cont. Cât una așteaptă la rând pentru aceeași adresă, cererea nouă se scrie în ea: niciun
// număr nu se pierde, iar cererile în serie nu umplu coada.
function pune_confirmarea_retragerii($email, $cerere)
{
    $noua = ['timp' => (int) $cerere['creat'], 'numar' => $cerere['id']];
    tranzactie(function () use ($email, $noua) {
        $m = un_rand("SELECT id, date FROM mailuri WHERE stare = 'asteapta' AND sablon = 'retragere-publica' AND catre = ? AND incercari = 0
            ORDER BY creat DESC, id LIMIT 1" . (pe_mysql() ? ' FOR UPDATE' : ''), [$email]);
        $cereri = $m ? json_decode($m['date'], true)['cereri'] : [];
        if (!$m || count($cereri) >= 100) { // un mail nu crește la nesfârșit
            pune_mail($email, 'retragere-publica', ['cereri' => [$noua]]);
            return;
        }
        $cereri[] = $noua;
        interogare('UPDATE mailuri SET date = ? WHERE id = ?', [json_encode(['cereri' => $cereri]), $m['id']]);
    });
}

// Proprietarul află că are o cerere de rezolvat, fără numele sau adresa clientului; cel mult un mail pe oră (formularul e public).
function anunta_retragerea($cerere)
{
    $catre = (string) (read_json_file(data_path('parola.json'))['email'] ?? '');
    if ($catre !== '' && time() - (int) setare('mail_retragere_proprietar') > 3600) {
        pune_setare('mail_retragere_proprietar', (string) time());
        pune_mail($catre, 'panou-retragere', ['numar' => $cerere['id'], 'timp' => (int) $cerere['creat']]);
    }
}

function cod_nou($utilizator, $fel, $valabil, $date = null)
{
    $cod = bin2hex(random_bytes(32));
    adauga('coduri', ['amprenta' => hash('sha256', $cod), 'utilizator' => $utilizator, 'fel' => $fel, 'date' => $date, 'expira' => time() + $valabil]);
    return $cod;
}

// Trimite ce așteaptă, sub blocare (două cereri nu trimit același mail de două ori).
// Un mail pus chiar cât altă cerere trimitea nu are cine să-l ia (cererea lui a găsit lacătul ocupat): după ce coada s-a golit, se mai
// uită cineva o dată, cu lacătul deja liber.
function trimite_mailurile()
{
    for ($runda = 1; $runda <= 5 && runda_de_mailuri($runda === 1); $runda++) {
        if (!valoare("SELECT COUNT(*) FROM mailuri WHERE stare = 'asteapta' AND sablon <> 'retragere-publica' AND urmatoarea <= ?", [time()])) {
            return;
        }
    }
}

// Întoarce true dacă a luat tot ce aștepta. O coadă lungă se golește pe rând, la următoarele cereri.
function runda_de_mailuri($cuRetrageri)
{
    $lacat = lock_resource('mailuri', false);
    if (!$lacat) {
        return false;
    }
    $acum = time();
    // întâi cele fără de care cineva nu intră în cont sau nu îl poate apăra, apoi restul
    $mailuri = randuri("SELECT * FROM mailuri WHERE stare = 'asteapta' AND sablon <> 'retragere-publica' AND urmatoarea <= ?
        ORDER BY CASE WHEN sablon IN ('resetare', 'email-cerut') THEN 0 WHEN sablon IN ('confirmare', 'ai-deja-cont', 'email-nou') THEN 1 ELSE 2 END, urmatoarea
        LIMIT " . MAIL_PE_RUNDA, [$acum]);
    foreach ($mailuri as $m) {
        trimite_mailul($m, $acum);
    }
    // La urmă, câteva confirmări de retragere cerute fără cont. Peste limite nu se pierd: așteaptă la rând, fără să țină locul nimănui.
    $trimise = 0;
    $plafon = plafon_mail_atins('retragere-publica') ? ' AND incercari > 0' : '';
    foreach ($cuRetrageri ? randuri("SELECT * FROM mailuri WHERE stare = 'asteapta' AND sablon = 'retragere-publica' AND urmatoarea <= ?$plafon
        ORDER BY urmatoarea LIMIT 30", [$acum]) : [] as $m) {
        if ((int) $m['incercari'] === 0 && !voie_mail('retragere-publica', $m['catre'])) {
            interogare('UPDATE mailuri SET urmatoarea = ? WHERE id = ?', [$acum + 1800, $m['id']]);
            continue;
        }
        trimite_mailul($m, $acum);
        if (++$trimise >= RETRAGERI_PE_RUNDA) {
            break;
        }
    }
    fclose($lacat);
    return count($mailuri) < MAIL_PE_RUNDA;
}

function trimite_mailul($m, $acum)
{
    $incercari = (int) $m['incercari'] + 1;
    // încercarea se notează înainte: dacă serverul se oprește la mijloc, mailul se reia mai târziu, nu la nesfârșit
    interogare('UPDATE mailuri SET incercari = ?, urmatoarea = ? WHERE id = ?',
        [$incercari, $acum + MAIL_REINCERCARI[min($incercari, count(MAIL_REINCERCARI)) - 1], $m['id']]);
    try {
        $scris = pregateste_mailul($m);
        if (!$scris) {
            return;
        }
        livreaza($m['catre'], $scris);
        interogare("UPDATE mailuri SET stare = 'trimis', date = '{}' WHERE id = ?", [$m['id']]);
    } catch (Throwable $e) {
        if ($incercari >= count(MAIL_REINCERCARI)) {
            interogare("UPDATE mailuri SET stare = 'esuat', date = '{}' WHERE id = ?", [$m['id']]);
        }
        // mesajele noastre nu conțin adrese; ale serverului de mail ar putea, deci nu se notează
        record_error('server', 'mailul „' . $m['sablon'] . '” nu a plecat: ' . ($e instanceof EroareMail ? $e->getMessage() : get_class($e)), 'mailuri.php', 0);
    }
}

class EroareMail extends RuntimeException
{
}

// ---------- textele ----------

function data_ro($timp)
{
    if (!$timp) {
        return '';
    }
    $luni = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
    return date('j', $timp) . ' ' . $luni[(int) date('n', $timp) - 1] . ' ' . date('Y', $timp);
}

// „o zi”, „7 zile”, „20 de zile”
function zile_text($cate)
{
    return $cate === 1 ? 'o zi' : $cate . ($cate >= 20 && ($cate % 100 === 0 || $cate % 100 >= 20) ? ' de' : '') . ' zile';
}

function lei($bani)
{
    return number_format($bani / 100, 2, ',', '.') . ' lei';
}

// Confirmarea contractului, pe suport durabil: esențialul condițiilor stă chiar în mail, nu doar pe site (OUG 34/2014, art. 8 alin. 7).
function contractul($d, $pret, $activ)
{
    $cine = (configuratie()['operator'] ?? []) + ['identitate' => 'creatorul Iamlio', 'adresa' => '', 'email' => 'contact@iamlio.ro', 'telefon' => ''];
    $luni = $activ || !empty($d['card']);
    return ['Contractul, pe scurt. Păstrează acest mail', array_values(array_filter([
        'Cine îți oferă accesul: ' . implode(', ', array_filter([$cine['identitate'], $cine['adresa'], $cine['email'], $cine['telefon']])) . '.',
        'Ce primești: acces complet la poveștile, jocurile și lecțiile de pe ' . adresa_site() . ', în browser, pentru familia ta.',
        'Cât costă: ' . $pret . ' pe lună, preț final. ' . ($luni ? 'Se reînnoiește automat și se plătește în fiecare lună, până anulezi. Nu există o durată minimă.'
            : 'Nu ai pus un card, deci nu se ia nimic până nu adaugi unul.'),
        'Cum anulezi: din pagina contului, ' . adresa_site('cont/') . ', cu butonul „Anulează accesul complet”, sau printr-un mail.',
        'Dreptul de retragere: în 14 zile de la prima plată, adică până pe ' . data_ro($d['retragere_pana'] ?? 0) . ', te poți retrage din contract fără să spui de ce și '
            . 'primești înapoi tot ce ai plătit, în cel mult 14 zile. O faci aici: ' . adresa_site('retragere.html') . ' sau îmi scrii: „Mă retrag din contractul privind '
            . 'accesul complet la Iamlio”, cu numele tău și emailul contului.',
        'Accesul a început imediat, la cererea ta. Dreptul de retragere rămâne întreg.',
        'Dacă ceva nu merge: scrie-mi și repar fără costuri; dacă nu reușesc, ai dreptul la un preț mai mic sau la bani înapoi. Te poți adresa oricând ANPC (https://anpc.ro).',
        'Termenii întregi' . (($d['versiune'] ?? '') !== '' ? ', versiunea ' . $d['versiune'] : '') . ': ' . adresa_site('termeni.html'),
    ]))];
}

// Un mail: subiect, titlu, paragrafe, buton (text, adresă), o notă mică și, la contract, o listă [titlu, rânduri].
function mail_scris($sablon, $d, $utilizator)
{
    $pret = !empty($d['suma']) ? lei($d['suma']) : (string) (configuratie()['pret']['text'] ?? '');
    $zile = zile_text((int) (configuratie()['proba_zile'] ?? 7));
    $cont = adresa_site('cont/');
    $ajutor = 'Ai o întrebare? Răspunde la acest mail sau scrie-mi la contact@iamlio.ro.';
    $nuEu = 'Dacă nu ai cerut tu asta, nu trebuie să faci nimic: ignoră mailul.';
    $cumAnulezi = 'Poți anula oricând, din pagina contului, cu un singur buton. Nu trebuie să îmi scrii și nu costă nimic.';
    switch ($sablon) {
        case 'confirmare':
            return ['Confirmă adresa ta de mail', 'Încă un pas și contul e gata',
                ['Ai cerut un cont pe Iamlio. Apasă butonul și alege parola: așa confirmi că adresa e a ta.', 'Linkul merge 24 de ore.'],
                ['Confirmă și alege parola', $cont . '#confirmare=' . cod_nou($utilizator, 'confirmare', COD_CONFIRMARE)],
                'Dacă nu ai cerut tu un cont, nu apăsa butonul: fără confirmare, contul se șterge singur.'];
        case 'ai-deja-cont':
            return ['Ai deja un cont pe Iamlio', 'Ai deja un cont',
                ['Cineva (probabil chiar tu) a cerut un cont nou sau un mail de confirmare pentru această adresă, dar contul ei e deja gata.',
                    'Intră cu parola pe care o știi. Dacă ai uitat-o, îți poți pune alta din pagina de intrare, cu „Am uitat parola”.'],
                ['Intră în cont', $cont . '#intrare'], $nuEu];
        case 'bun-venit':
            return ['Bine ai venit pe Iamlio!', 'Contul tău e gata',
                ['De acum, stelele, abțibildurile și poveștile preferate ale copilului se păstrează în cont și se văd pe orice dispozitiv.',
                    'Începeți cu partea gratuită: e a voastră oricând. Dacă vreți toate poveștile, jocurile și lecțiile, accesul complet '
                        . (!empty($d['proba']) ? 'are ' . $zile . ' gratuite, apoi costă ' . $pret . ' pe lună.' : 'costă ' . $pret . ' pe lună.')],
                ['Deschide contul', $cont], $ajutor];
        case 'resetare':
            return ['Parolă nouă pentru contul tău', 'Alege o parolă nouă',
                ['Ai cerut o parolă nouă. Apasă butonul și scrie-o. Linkul merge o singură dată, timp de o oră.'],
                ['Alege parola nouă', $cont . '#parola-noua=' . cod_nou($utilizator, 'resetare', COD_RESETARE)],
                $nuEu . ' Parola ta rămâne neschimbată.'];
        case 'parola-schimbata':
            return ['Parola contului tău s-a schimbat', 'Parola s-a schimbat',
                ['Parola contului tău Iamlio tocmai a fost schimbată, iar celelalte dispozitive au fost scoase din cont.'],
                ['Deschide contul', $cont], 'Nu ai schimbat-o tu? Cere imediat o parolă nouă din pagina de intrare și scrie-mi la contact@iamlio.ro.'];
        case 'email-nou':
            return ['Confirmă noua adresă de mail', 'Confirmă noua adresă',
                ['Ai cerut ca această adresă să fie cea a contului tău Iamlio. Apasă butonul ca să confirmi. Linkul merge 24 de ore.'],
                ['Confirmă adresa nouă', $cont . '#email-nou=' . cod_nou($utilizator, 'email-nou', COD_CONFIRMARE, (string) ($d['email'] ?? ''))], $nuEu];
        case 'email-cerut':
            return ['Cineva vrea să schimbe adresa contului tău', 'S-a cerut altă adresă pentru cont',
                ['Din contul tău Iamlio s-a cerut mutarea pe altă adresă de mail. Dacă ai cerut-o tu, nu trebuie să faci nimic.',
                    'Dacă nu, apasă butonul: adresa rămâne aceasta (sau revine la ea), toate dispozitivele ies din cont și îți trimit un link pentru o '
                        . 'parolă nouă. Butonul merge 3 zile.'],
                ['Nu eu am cerut asta', $cont . '#opreste-email=' . cod_nou($utilizator, 'oprire-email', COD_OPRIRE, json_encode($d))],
                'Ai o întrebare? Scrie-mi la contact@iamlio.ro.'];
        case 'email-schimbat':
            return ['Adresa contului tău s-a schimbat', 'Contul are altă adresă',
                ['Contul tău Iamlio folosește de acum altă adresă de mail. La aceasta nu mai primești mesaje despre cont.'],
                null, 'Nu ai schimbat-o tu? Apasă „Nu eu am cerut asta” din mailul de dinainte sau scrie-mi imediat la contact@iamlio.ro.'];
        case 'email-revenit':
            return ['Adresa contului a revenit la cea dinainte', 'Contul are din nou adresa dinainte',
                ['Adresa unui cont Iamlio, mutată de curând aici, a revenit la cea dinainte, la cererea celui care o folosește pe aceea.',
                    'La această adresă nu mai primești mesaje despre cont, iar linkurile trimise până acum nu mai merg.'],
                null, 'Dacă era contul tău și nu înțelegi de ce, scrie la contact@iamlio.ro.'];
        case 'proba-a-inceput':
            $plata = !empty($d['card'])
                ? 'Azi nu plătești nimic. Prima plată, de ' . $pret . ', se face pe ' . data_ro($d['prima_plata'] ?? 0) . ', apoi în fiecare lună, până anulezi. '
                    . 'Dacă anulezi înainte de această dată, nu plătești nimic.'
                : 'Zilele gratuite se încheie pe ' . data_ro($d['prima_plata'] ?? 0) . '. Nu ai pus un card, deci nu se ia nimic singur; ca să continui (' . $pret
                    . ' pe lună), adaugă un card din pagina contului.';
            return ['Au început cele ' . $zile . ' gratuite', 'Totul e deschis, ' . $zile . ' gratuit',
                ['Toate poveștile, jocurile și lecțiile sunt deschise. Distracție plăcută!', $plata, $cumAnulezi], ['Contul meu', $cont], $ajutor, contractul($d, $pret, false)];
        case 'proba-se-termina':
            return ['Zilele gratuite se termină pe ' . data_ro($d['prima_plata'] ?? 0), 'Mai sunt câteva zile gratuite',
                ['Zilele gratuite se termină pe ' . data_ro($d['prima_plata'] ?? 0) . '. De atunci, accesul complet costă ' . $pret . ' pe lună și se reînnoiește singur.',
                    'Dacă vrei să continui, nu trebuie să faci nimic. Dacă nu, anulează înainte de această dată și nu plătești nimic.', $cumAnulezi],
                ['Contul meu', $cont], $ajutor];
        case 'abonament-activ':
            return ['Accesul complet e activ', 'Mulțumesc că ești alături de Lio!',
                ['Prima plată: ' . $pret . ', pe ' . data_ro($d['plata'] ?? time()) . '. Următoarea: ' . $pret . ', pe ' . data_ro($d['pana_la'] ?? 0) . ', apoi în fiecare lună.',
                    'Facturile și cardul le găsești în pagina contului. ' . $cumAnulezi], ['Contul meu', $cont], $ajutor, contractul($d, $pret, true)];
        case 'plata-esuata':
            return ['Plata pentru accesul complet nu a reușit', 'Plata nu a reușit',
                ['Banca nu a aprobat plata de ' . $pret . '. Se întâmplă des: un card expirat sau prea puțini bani pe el.',
                    'Totul rămâne deschis până pe ' . data_ro($d['pana_la'] ?? 0) . '. Verifică sau schimbă cardul din pagina contului; plata se încearcă din nou singură.'],
                ['Schimbă cardul', $cont], 'Dacă nu mai vrei accesul complet, îl poți anula din aceeași pagină. ' . $ajutor];
        case 'anulare':
            $pana = (int) ($d['pana_la'] ?? 0);
            return ['Accesul complet a fost anulat', 'Ai anulat accesul complet',
                [$pana > time() ? 'Nu mai plătești nimic. Totul rămâne deschis până pe ' . data_ro($pana) . '.' : 'Nu mai plătești nimic. Accesul complet s-a încheiat.',
                    'După aceea, contul și progresul copilului rămân, cu partea gratuită. Te poți răzgândi oricând, din pagina contului.'],
                ['Contul meu', $cont], $ajutor];
        case 'retragere':
            return ['Am primit cererea ta de retragere', 'Cererea de retragere a fost primită',
                ['Am înregistrat retragerea din contract pe ' . data_ro($d['timp'] ?? 0) . ', la ora ' . date('H:i', (int) ($d['timp'] ?? 0))
                    . '. Numărul cererii: ' . ($d['numar'] ?? '') . '.',
                    !empty($d['oprit']) ? 'Accesul complet s-a oprit și nu se mai ia nicio plată.' : 'Verific cererea și îți răspund la această adresă.',
                    'Dacă ai plătit, banii se întorc pe același card, în cel mult 14 zile de la cerere.'],
                null, 'Păstrează acest mail ca dovadă. Dacă nu ai trimis tu cererea, scrie-mi la contact@iamlio.ro.'];
        case 'retragere-publica':
            $cereri = $d['cereri'] ?? [];
            $una = count($cereri) === 1;
            $lista = implode('; ', array_map(function ($c) {
                return $c['numar'] . ', pe ' . data_ro($c['timp']) . ', la ora ' . date('H:i', (int) $c['timp']);
            }, $cereri));
            return ['Am primit cererea ta de retragere', $una ? 'Cererea de retragere a fost primită' : 'Cererile de retragere au fost primite',
                [($una ? 'Am înregistrat retragerea din contract. Numărul cererii, data și ora: ' : 'Am înregistrat ' . count($cereri) . ' cereri de retragere. Numărul, data și ora fiecăreia: ') . $lista . '.',
                    'Verific și îți răspund la această adresă.',
                    'Dacă ai plătit, banii se întorc pe același card, în cel mult 14 zile de la cerere.'],
                null, 'Păstrează acest mail ca dovadă. Dacă nu ai trimis tu cererea, scrie-mi la contact@iamlio.ro.'];
        case 'cont-sters':
            $bani = '';
            if (($d['numar'] ?? '') !== '') {
                $bani = 'Te-ai retras și din contract (cererea ' . $d['numar'] . '). Banii plătiți se întorc pe același card, în cel mult 14 zile.';
            } elseif (!empty($d['retragere_pana'])) {
                $bani = 'Ai plătit de curând. Până pe ' . data_ro($d['retragere_pana']) . ' te mai poți retrage din contract și primești toți banii înapoi, chiar dacă nu mai ai '
                    . 'cont: ' . adresa_site('retragere.html') . ' sau răspunde la acest mail.';
            }
            return ['Contul tău a fost șters', 'Contul a fost șters',
                array_values(array_filter(['Contul tău Iamlio și progresul din el au fost șterse. Dacă aveai acces complet, s-a oprit și nu se mai ia nicio plată.', $bani,
                    'Facturile rămân la procesatorul de plăți, cât cere legea.', 'Mulțumesc că ați stat cu Lio!'])), null, $ajutor];
        case 'panou-dispozitiv':
            return ['Cineva a intrat în panoul Iamlio de pe un dispozitiv nou', 'Intrare de pe un dispozitiv nou', ['Pe ' . data_ro($d['timp']) . ', la ' . date('H:i', $d['timp'])
                . ', s-a intrat în panoul de administrare de pe un dispozitiv nou: ' . $d['detaliu'] . '.', 'Dacă ai fost tu, nu e nimic de făcut. Dacă nu, schimbă imediat în GitHub '
                . 'secretele ADMIN_PASSWORD și ADMIN_ACTIVARE, apoi publică din nou site-ul: toate sesiunile se închid, iar telefonul se leagă din nou.'], null, 'Trimis din panoul de administrare.'];
        case 'panou-incercari':
            return ['Multe încercări greșite la panoul Iamlio', 'Cineva încearcă să intre în panou', ['În ultima oră au fost ' . $d['detaliu'] . ' încercări greșite de a intra în panoul de administrare. '
                . 'Sunt limitate, deci nu trebuie să faci nimic pe loc.', 'Dacă le-ai făcut tu, ignoră mailul. Dacă se repetă în mai multe zile, pune în GitHub o parolă nouă, lungă (ADMIN_PASSWORD), și publică site-ul.'],
                null, 'Trimis din panoul de administrare, cel mult o dată la șase ore.'];
        case 'panou-retragere':
            return ['Ai o cerere de retragere pe Iamlio', 'O cerere de retragere așteaptă', ['Cererea ' . $d['numar'] . ' a venit pe ' . data_ro($d['timp']) . '. Banii trebuie returnați până pe '
                . data_ro($d['timp'] + RETRAGERE_ZILE * 86400) . ' (14 zile).', 'Deschide panoul, la „De rezolvat”: acolo vezi toate cererile care așteaptă, cine le-a făcut și cât ai de returnat.'],
                null, 'Trimis din panoul de administrare, cel mult o dată pe oră. Datele clientului se văd doar în panou.'];
        case 'proba-mail':
            return ['Mail de probă de la Iamlio', 'Mailurile merg!', ['Dacă citești asta, site-ul poate trimite mailuri.'], null, 'Trimis din panoul de administrare.'];
    }
    throw new EroareMail('șablon necunoscut');
}

function mail_text($m)
{
    list(, $titlu, $paragrafe, $buton, $nota, $lista) = array_pad($m, 6, null);
    return $titlu . "\n\n" . implode("\n\n", $paragrafe) . ($buton ? "\n\n" . $buton[0] . ":\n" . $buton[1] : '')
        . ($lista ? "\n\n" . $lista[0] . "\n\n- " . implode("\n- ", $lista[1]) : '') . "\n\n" . $nota
        . "\n\n--\nIamlio · " . adresa_site() . "\n";
}

function mail_html($m)
{
    list($subiect, $titlu, $paragrafe, $buton, $nota, $lista) = array_pad($m, 6, null);
    $h = function ($text) { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); };
    $legat = function ($text) use ($h) { // adresele din text se pot apăsa
        return preg_replace('~https?://[^\s<&]*[^\s<&.,;)]~', '<a href="$0" style="color:#8A3A05">$0</a>', $h($text));
    };
    $corp = '';
    foreach ($paragrafe as $p) {
        $corp .= '<p style="margin:0 0 16px;font-size:17px;line-height:1.5">' . $legat($p) . '</p>';
    }
    if ($buton) {
        $corp .= '<p style="margin:24px 0"><a href="' . $h($buton[1]) . '" style="display:inline-block;background:#A8480A;color:#ffffff;'
            . 'text-decoration:none;font-weight:bold;font-size:18px;padding:14px 28px;border-radius:28px">' . $h($buton[0]) . '</a></p>'
            . '<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#6B5344">Dacă butonul nu merge, copiază adresa în browser:<br>'
            . '<span style="word-break:break-all">' . $h($buton[1]) . '</span></p>';
    }
    if ($lista) {
        $corp .= '<h2 style="margin:24px 0 8px;font-size:17px;line-height:1.3">' . $h($lista[0]) . '</h2><ul style="margin:0;padding-left:20px;font-size:14px;line-height:1.5">';
        foreach ($lista[1] as $rand) {
            $corp .= '<li style="margin:0 0 8px">' . $legat($rand) . '</li>';
        }
        $corp .= '</ul>';
    }
    return '<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'
        . $h($subiect) . '</title></head><body style="margin:0;padding:24px 12px;background:#FFF4E0;color:#3B2A20;font-family:Arial,Helvetica,sans-serif">'
        . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">'
        . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px"><tr><td style="padding:28px">'
        . '<img src="' . $h(adresa_site('assets/img/icon-192.png')) . '" alt="Lio, puiul de leu" width="72" height="72" style="display:block;border-radius:18px;margin:0 0 16px">'
        . '<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">' . $h($titlu) . '</h1>' . $corp
        . '<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #F0DFC8;font-size:14px;line-height:1.5;color:#6B5344">' . $h($nota) . '</p>'
        . '</td></tr></table><p style="font-size:13px;color:#6B5344">Iamlio · povești, jocuri și lecții pentru copii · <a href="' . $h(adresa_site()) . '" style="color:#6B5344">'
        . $h(preg_replace('#^https?://|/$#', '', adresa_site())) . '</a></p></td></tr></table></body></html>';
}

// ---------- livrarea ----------

function adresa_expeditor()
{
    $adresa = email_curat(secret('SMTP_FROM'));
    return $adresa !== '' ? $adresa : 'contact@iamlio.ro';
}

function livreaza($catre, $scris)
{
    $catre = email_curat($catre); // nimic care să poată adăuga antete
    if ($catre === '') {
        throw new EroareMail('adresă greșită');
    }
    $de = adresa_expeditor();
    $granita = 'iamlio-' . bin2hex(random_bytes(12));
    $antete = ['From: Lio <' . $de . '>', 'Reply-To: contact@iamlio.ro', 'Date: ' . date('r'),
        'Message-ID: <' . bin2hex(random_bytes(16)) . '@' . explode('@', $de)[1] . '>', 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
        'Content-Type: multipart/alternative; boundary="' . $granita . '"'];
    $corp = '';
    foreach (['plain' => mail_text($scris), 'html' => mail_html($scris)] as $fel => $text) {
        $corp .= "--$granita\r\nContent-Type: text/$fel; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text), 76, "\r\n");
    }
    $corp .= "--$granita--\r\n";
    $subiect = '=?UTF-8?B?' . base64_encode($scris[0]) . '?=';
    if (secret('SMTP_HOST') !== '') {
        prin_smtp($de, $catre, implode("\r\n", array_merge(['To: <' . $catre . '>', 'Subject: ' . $subiect], $antete)) . "\r\n\r\n" . $corp);
        return;
    }
    if (!function_exists('mail') || !@mail($catre, $subiect, $corp, implode("\r\n", $antete))) {
        throw new EroareMail('funcția mail() a serverului a refuzat; pune secretele SMTP_*');
    }
}

// SMTP autentificat, mereu criptat, cu certificatul verificat. Fără criptare merge doar un server de pe aceeași mașină (testele).
function prin_smtp($de, $catre, $mesaj)
{
    $gazda = secret('SMTP_HOST');
    $port = (int) (secret('SMTP_PORT') ?: 465);
    $local = in_array($gazda, ['127.0.0.1', 'localhost'], true) && secret('SMTP_CRIPTARE') === 'fara';
    $context = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $gazda, 'SNI_enabled' => true]]);
    $legatura = @stream_socket_client(($port === 465 && !$local ? 'ssl://' : 'tcp://') . $gazda . ':' . $port, $nr, $text, 10, STREAM_CLIENT_CONNECT, $context);
    if (!$legatura) {
        throw new EroareMail('nu mă pot conecta la serverul de mail');
    }
    stream_set_timeout($legatura, 15);
    $spune = function ($comanda, $asteptat, $pas) use ($legatura) {
        if ($comanda !== null && fwrite($legatura, $comanda . "\r\n") === false) {
            throw new EroareMail("legătura s-a întrerupt la pasul $pas");
        }
        $raspuns = '';
        do {
            $rand = fgets($legatura, 2048);
            if ($rand === false) {
                throw new EroareMail("serverul de mail nu răspunde la pasul $pas");
            }
            $raspuns .= $rand;
        } while (isset($rand[3]) && $rand[3] === '-');
        if (!in_array((int) substr($rand, 0, 3), $asteptat, true)) {
            throw new EroareMail("serverul de mail a refuzat pasul $pas (cod " . (int) substr($rand, 0, 3) . ')');
        }
        return $raspuns;
    };
    try {
        $eu = (string) parse_url(adresa_site(), PHP_URL_HOST);
        $spune(null, [220], 'salut');
        $spune('EHLO ' . $eu, [250], 'EHLO');
        if ($port !== 465 && !$local) {
            $spune('STARTTLS', [220], 'STARTTLS');
            if (!@stream_socket_enable_crypto($legatura, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) {
                throw new EroareMail('certificatul serverului de mail nu e valabil');
            }
            $spune('EHLO ' . $eu, [250], 'EHLO');
        }
        if (secret('SMTP_USER') !== '') {
            $spune('AUTH LOGIN', [334], 'autentificare');
            $spune(base64_encode(secret('SMTP_USER')), [334], 'autentificare');
            $spune(base64_encode(secret('SMTP_PASSWORD')), [235], 'autentificare');
        }
        $spune('MAIL FROM:<' . $de . '>', [250], 'expeditor');
        $spune('RCPT TO:<' . $catre . '>', [250, 251], 'destinatar');
        $spune('DATA', [354], 'mesaj');
        $spune(preg_replace('/^\./m', '..', rtrim($mesaj, "\r\n")) . "\r\n.", [250], 'mesaj');
        @fwrite($legatura, "QUIT\r\n");
    } finally {
        fclose($legatura);
    }
}
