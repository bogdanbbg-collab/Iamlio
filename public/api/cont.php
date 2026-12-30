<?php
// Contul părintelui: înregistrare, intrare, parolă, email, progresul copilului, datele mele, ștergere.
// ?f=… după contractul din planificare/conturi/SPEC.md (secțiunea 5).
require __DIR__ . '/intretinere.php';
require __DIR__ . '/progres.php';

const MAILURI_PE_ORA = 3; // către aceeași adresă, la cererea oricui

porneste_api();
$inceput = microtime(true);
$functie = text_param($_GET, 'f');
$dupa = function () { trimite_mailurile(); intretinere(); };

// Răspunsul la fel pentru orice adresă, cu sau fără cont; mailul spune mai multe doar celui care are căsuța.
function raspuns_neutru($inceput, $dupa)
{
    asteapta_pana_la($inceput, 0.6);
    raspunde(200, ['ok' => true], $dupa);
}

function retea_curenta()
{
    return network_of((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
}

function cere_parola($utilizator, $parola)
{
    limita_sau_429('parola-cont', $utilizator['id'], 10, 3600);
    if (!parola_buna($parola, $utilizator['parola'])) {
        eroare(400, 'parola-gresita', 'Parola nu e cea a contului.', 'parola');
    }
}

function profil($utilizator)
{
    return un_rand('SELECT * FROM profiluri WHERE utilizator = ? ORDER BY id LIMIT 1' . (pe_mysql() ? ' FOR UPDATE' : ''), [$utilizator]);
}

function salveaza_progres($utilizator, $date)
{
    return tranzactie(function () use ($utilizator, $date) {
        $profil = profil($utilizator);
        $vechi = $profil ? (json_decode($profil['progres'], true) ?: []) : [];
        $unit = uneste_progres($vechi, $date);
        $text = json_encode($unit);
        if (!$profil) {
            adauga('profiluri', ['id' => id_nou(), 'utilizator' => $utilizator, 'porecla' => 'Copilul meu', 'progres' => $text,
                'versiune' => 1, 'actualizat' => time()]);
            return ['versiune' => 1, 'date' => $unit];
        }
        $versiune = (int) $profil['versiune'];
        if ($text !== $profil['progres']) {
            $versiune++;
            interogare('UPDATE profiluri SET progres = ?, versiune = ?, actualizat = ? WHERE id = ?', [$text, $versiune, time(), $profil['id']]);
        }
        return ['versiune' => $versiune, 'date' => $unit];
    });
}

// Un cod din mail, folosit o singură dată: din două cereri deodată, una singură îl primește.
function foloseste_cod($cod, $feluri)
{
    if (!preg_match('/^[a-f0-9]{64}$/', $cod)) {
        return null;
    }
    $amprenta = hash('sha256', $cod);
    $rand = un_rand('SELECT * FROM coduri WHERE amprenta = ?', [$amprenta]);
    if (!$rand || !in_array($rand['fel'], $feluri, true)
        || interogare('UPDATE coduri SET folosit = ? WHERE amprenta = ? AND folosit IS NULL AND expira > ?', [time(), $amprenta, time()])->rowCount() !== 1) {
        return null;
    }
    return $rand;
}

function cod_gresit()
{
    eroare(400, 'cod-gresit', 'Legătura nu mai e valabilă: a expirat sau a fost deja folosită. Cere una nouă.');
}

function fara_coduri($utilizator, $fel)
{
    interogare('DELETE FROM coduri WHERE utilizator = ? AND fel = ?', [$utilizator, $fel]);
}

switch ($functie) {
    case 'stare':
        $utilizator = utilizator_curent();
        // tocmai s-a întors de la plată, iar webhook-ul poate întârzia: se întreabă direct Stripe, cel mult o dată la 10 secunde
        $plata = $utilizator ? json_decode((string) $utilizator['stripe_plata'], true) : null;
        if (is_array($plata) && time() - (int) ($plata['creat'] ?? 0) < 1800 && time() - (int) $utilizator['stripe_citit'] >= 10
            && problema_stripe() === '' && !are_acces($utilizator)) {
            try {
                sincronizeaza_sigur($utilizator['id']);
                $utilizator = utilizator_dupa_id($utilizator['id']);
            } catch (EroareStripe $e) {
                noteaza_eroare($e);
            }
        }
        $stare = stare_cont($utilizator);
        // un semn al contului, ca progresul să nu se amestece pe un dispozitiv cu două conturi (rămâne la schimbarea adresei)
        $stare['cont'] = $utilizator ? substr(hash('sha256', 'cont|' . $utilizator['id']), 0, 16) : null;
        raspunde(200, $stare, $utilizator ? 'intretinere' : null);

    case 'inregistrare':
        $date = cerere_json(PROGRES_MAXIM);
        limita_sau_429('inregistrare', retea_curenta(), 20, 3600);
        $email = email_curat(camp($date, 'email'));
        $parola = camp($date, 'parola');
        if ($email === '') {
            eroare(400, 'email-gresit', 'Adresa de mail nu pare scrisă corect.', 'email');
        }
        if (($problema = problema_parola($parola, $email)) !== '') {
            eroare(400, 'parola-slaba', $problema, 'parola');
        }
        if (($date['termeni'] ?? null) !== true) {
            eroare(400, 'termeni', 'Ca să faci contul, trebuie să fii de acord cu termenii.', 'termeni');
        }
        $hash = parola_hash($parola); // și când adresa are deja cont: altfel s-ar vedea din durată
        $voie = sub_limita('mail', $email, MAILURI_PE_ORA, 3600);
        $progres = isset($date['progres']) && is_array($date['progres']) ? $date['progres'] : null;
        $acum = time();
        $existent = un_rand('SELECT * FROM utilizatori WHERE email = ?', [$email]);
        if ($existent && $existent['email_confirmat'] !== null) {
            if ($voie) {
                pune_mail($email, 'ai-deja-cont', [], $existent['id']);
            }
            raspuns_neutru($inceput, $dupa);
        }
        if ($existent && !$voie) {
            raspuns_neutru($inceput, $dupa); // nici parola nu se schimbă: codul deja trimis rămâne al ei
        }
        if ($existent) {
            // încă neconfirmat: contează ultima înregistrare, iar codurile celor dinainte nu mai merg. Altfel cineva ar putea
            // „rezerva” adresa altcuiva cu parola lui și ar aștepta confirmarea.
            $id = $existent['id'];
            fara_coduri($id, 'confirmare');
            interogare("DELETE FROM mailuri WHERE utilizator = ? AND stare = 'asteapta'", [$id]);
            interogare('DELETE FROM profiluri WHERE utilizator = ?', [$id]);
            interogare('UPDATE utilizatori SET parola = ?, acord_versiune = ?, acord_timp = ?, creat = ? WHERE id = ? AND email_confirmat IS NULL',
                [$hash, versiune_termeni($date), $acum, $acum, $id]);
        } else {
            $id = id_nou();
            try {
                adauga('utilizatori', ['id' => $id, 'email' => $email, 'parola' => $hash, 'creat' => $acum,
                    'acord_versiune' => versiune_termeni($date), 'acord_timp' => $acum, 'stare' => 'activ']);
            } catch (PDOException $e) {
                if (!e_dublura($e)) {
                    throw $e;
                }
                raspuns_neutru($inceput, $dupa); // același formular trimis de două ori deodată
            }
        }
        if ($progres !== null) {
            salveaza_progres($id, $progres);
        }
        if ($voie) {
            pune_mail($email, 'confirmare', [], $id);
        }
        raspuns_neutru($inceput, $dupa);

    case 'retrimite':
        $date = cerere_json();
        limita_sau_429('retrimite', retea_curenta(), 10, 3600);
        $email = email_curat(camp($date, 'email'));
        $gasit = $email === '' ? null : un_rand('SELECT id FROM utilizatori WHERE email = ? AND email_confirmat IS NULL', [$email]);
        if ($email !== '' && sub_limita('mail', $email, MAILURI_PE_ORA, 3600) && $gasit) {
            pune_mail($email, 'confirmare', [], $gasit['id']);
        }
        raspuns_neutru($inceput, $dupa);

    case 'confirmare':
        $date = cerere_json();
        limita_sau_429('cod', retea_curenta(), 30, 3600);
        $rand = foloseste_cod(camp($date, 'cod'), ['confirmare', 'email-nou']);
        $utilizator = $rand ? utilizator_dupa_id($rand['utilizator']) : null;
        if (!$utilizator) {
            cod_gresit();
        }
        if ($rand['fel'] === 'email-nou') {
            $vechi = $utilizator['email'];
            // cine a deschis mailul are căsuța: un cont neconfirmat „rezervat” pe adresa asta de altcineva dispare
            $rezervat = un_rand('SELECT id FROM utilizatori WHERE email = ? AND email_confirmat IS NULL', [$rand['date']]);
            if ($rezervat) {
                sterge_datele($rezervat['id']);
            }
            try {
                interogare('UPDATE utilizatori SET email = ? WHERE id = ?', [$rand['date'], $utilizator['id']]);
            } catch (PDOException $e) {
                if (!e_dublura($e)) {
                    throw $e;
                }
                eroare(409, 'email-folosit', 'Adresa aceasta are deja alt cont.');
            }
            fara_coduri($utilizator['id'], 'email-nou');
            fara_coduri($utilizator['id'], 'resetare'); // cele trimise pe adresa veche
            jurnal($utilizator['id'], 'email-schimbat');
            pune_mail($vechi, 'email-schimbat', [], $utilizator['id']);
            // fără sesiune nouă: adresa putea fi scrisă greșit, iar cine primește mailul nu trebuie să ajungă în contul altcuiva
            $curent = utilizator_curent();
            raspunde(200, ['ok' => true, 'stare' => stare_cont($curent ? utilizator_dupa_id($curent['id']) : null)], function () use ($dupa, $utilizator, $rand) {
                if ($utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live() && problema_stripe() === '') {
                    try {
                        stripe('POST', 'customers/' . $utilizator['stripe_client'], ['email' => $rand['date']]);
                    } catch (EroareStripe $e) {
                        noteaza_eroare($e);
                    }
                }
                $dupa();
            });
        }
        interogare('UPDATE utilizatori SET email_confirmat = ? WHERE id = ? AND email_confirmat IS NULL', [time(), $utilizator['id']]);
        fara_coduri($utilizator['id'], 'confirmare');
        jurnal($utilizator['id'], 'confirmare');
        pune_mail($utilizator['email'], 'bun-venit', [], $utilizator['id']);
        sesiune_noua($utilizator['id']);
        raspunde(200, ['ok' => true, 'stare' => stare_cont(utilizator_dupa_id($utilizator['id']))], $dupa);

    case 'intrare':
        $date = cerere_json();
        $email = email_curat(camp($date, 'email'));
        $parola = camp($date, 'parola');
        // pe rețea și adresă împreună (cine greșește des nu blochează contul altcuiva), plus o limită largă pe fiecare în parte
        limita_sau_429('intrare', retea_curenta(), 60, 3600);
        limita_sau_429('intrare-email', $email . '|' . retea_curenta(), 10, 3600);
        limita_sau_429('intrare-total', $email, 200, 3600);
        $utilizator = $email === '' ? null : un_rand('SELECT * FROM utilizatori WHERE email = ? AND sters IS NULL', [$email]);
        $buna = parola_buna($parola, $utilizator ? $utilizator['parola'] : parola_falsa());
        if (!$utilizator || !$buna) {
            if ($utilizator) {
                jurnal($utilizator['id'], 'intrare-gresita');
            }
            asteapta_pana_la($inceput, 0.6);
            eroare(401, 'intrare-gresita', 'Adresa sau parola nu se potrivesc.');
        }
        if ($utilizator['email_confirmat'] === null) { // se află doar cu parola bună
            eroare(403, 'neconfirmat', 'Mai întâi confirmă adresa, din mailul pe care ți l-am trimis.');
        }
        if (password_needs_rehash($utilizator['parola'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT,
            defined('PASSWORD_ARGON2ID') ? ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1] : ['cost' => 12])) {
            interogare('UPDATE utilizatori SET parola = ? WHERE id = ?', [parola_hash($parola), $utilizator['id']]);
        }
        sesiune_noua($utilizator['id']);
        jurnal($utilizator['id'], 'intrare');
        raspunde(200, ['ok' => true, 'stare' => stare_cont($utilizator)], $dupa);

    case 'iesire':
        cerere_json();
        if (cod_sesiune() !== '') {
            interogare('DELETE FROM sesiuni WHERE amprenta = ?', [hash('sha256', cod_sesiune())]);
            pune_cookie(nume_cookie(), '', time() - 3600);
        }
        raspunde(200, ['ok' => true]);

    case 'iesire-peste-tot':
        cerere_json();
        $utilizator = cere_cont();
        interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$utilizator['id']]);
        pune_cookie(nume_cookie(), '', time() - 3600);
        jurnal($utilizator['id'], 'iesire-peste-tot');
        raspunde(200, ['ok' => true]);

    case 'parola-uitata':
        $date = cerere_json();
        limita_sau_429('parola-uitata', retea_curenta(), 10, 3600);
        $email = email_curat(camp($date, 'email'));
        $gasit = $email === '' ? null : un_rand('SELECT id FROM utilizatori WHERE email = ? AND sters IS NULL', [$email]);
        if ($email !== '' && sub_limita('mail', $email, MAILURI_PE_ORA, 3600) && $gasit) {
            pune_mail($email, 'resetare', [], $gasit['id']);
        }
        raspuns_neutru($inceput, $dupa);

    case 'parola-noua':
        $date = cerere_json();
        limita_sau_429('cod', retea_curenta(), 30, 3600);
        $parola = camp($date, 'parola');
        $cod = camp($date, 'cod');
        // întâi parola: una respinsă nu consumă codul
        $rand = preg_match('/^[a-f0-9]{64}$/', $cod) ? un_rand('SELECT u.email FROM coduri c JOIN utilizatori u ON u.id = c.utilizator
            WHERE c.amprenta = ? AND c.fel = ? AND c.folosit IS NULL AND c.expira > ?', [hash('sha256', $cod), 'resetare', time()]) : null;
        if (!$rand) {
            cod_gresit();
        }
        if (($problema = problema_parola($parola, $rand['email'])) !== '') {
            eroare(400, 'parola-slaba', $problema, 'parola');
        }
        $rand = foloseste_cod($cod, ['resetare']);
        if (!$rand) {
            cod_gresit();
        }
        $utilizator = utilizator_dupa_id($rand['utilizator']);
        // cine deschide mailul are căsuța, deci adresa e și confirmată
        interogare('UPDATE utilizatori SET parola = ?, email_confirmat = COALESCE(email_confirmat, ?) WHERE id = ?', [parola_hash($parola), time(), $utilizator['id']]);
        foreach (['resetare', 'confirmare', 'email-nou'] as $fel) {
            fara_coduri($utilizator['id'], $fel);
        }
        interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$utilizator['id']]);
        jurnal($utilizator['id'], 'parola-resetata');
        pune_mail($utilizator['email'], 'parola-schimbata', [], $utilizator['id']);
        raspunde(200, ['ok' => true], $dupa);

    case 'schimba-parola':
        $date = cerere_json();
        $utilizator = cere_cont();
        limita_sau_429('parola-cont', $utilizator['id'], 10, 3600);
        if (!parola_buna(camp($date, 'veche'), $utilizator['parola'])) {
            eroare(400, 'parola-gresita', 'Parola veche nu e cea a contului.', 'veche');
        }
        if (($problema = problema_parola(camp($date, 'noua'), $utilizator['email'])) !== '') {
            eroare(400, 'parola-slaba', $problema, 'noua');
        }
        interogare('UPDATE utilizatori SET parola = ? WHERE id = ?', [parola_hash(camp($date, 'noua')), $utilizator['id']]);
        interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$utilizator['id']]);
        fara_coduri($utilizator['id'], 'resetare');
        sesiune_noua($utilizator['id']); // dispozitivul acesta rămâne în cont, cu un cod nou
        jurnal($utilizator['id'], 'parola-schimbata');
        pune_mail($utilizator['email'], 'parola-schimbata', [], $utilizator['id']);
        raspunde(200, ['ok' => true], $dupa);

    case 'schimba-email':
        $date = cerere_json();
        $utilizator = cere_cont();
        $email = email_curat(camp($date, 'email'));
        if ($email === '' || $email === $utilizator['email']) {
            eroare(400, 'email-gresit', $email === '' ? 'Adresa de mail nu pare scrisă corect.' : 'E chiar adresa de acum.', 'email');
        }
        cere_parola($utilizator, camp($date, 'parola'));
        if (sub_limita('mail', $email, MAILURI_PE_ORA, 3600)) {
            $altul = un_rand('SELECT id FROM utilizatori WHERE email = ? AND email_confirmat IS NOT NULL', [$email]);
            fara_coduri($utilizator['id'], 'email-nou');
            if ($altul) {
                pune_mail($email, 'ai-deja-cont', [], $altul['id']);
            } else {
                pune_mail($email, 'email-nou', ['email' => $email], $utilizator['id']);
            }
        }
        raspuns_neutru($inceput, $dupa);

    case 'progres':
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
            $utilizator = cere_cont();
            $profil = un_rand('SELECT versiune, progres FROM profiluri WHERE utilizator = ? ORDER BY id LIMIT 1', [$utilizator['id']]);
            raspunde(200, ['versiune' => $profil ? (int) $profil['versiune'] : 0,
                'date' => uneste_progres([], $profil ? json_decode($profil['progres'], true) : [])]);
        }
        $date = cerere_json(PROGRES_MAXIM);
        $utilizator = cere_cont();
        limita_sau_429('progres', $utilizator['id'], 900, 3600);
        if (!isset($date['date']) || !is_array($date['date'])) {
            eroare(400, 'date-gresite', 'Lipsește progresul.');
        }
        raspunde(200, salveaza_progres($utilizator['id'], $date['date']), 'intretinere');

    case 'date':
        $utilizator = cere_cont();
        $profiluri = [];
        foreach (randuri('SELECT porecla, progres, actualizat FROM profiluri WHERE utilizator = ?', [$utilizator['id']]) as $p) {
            $profiluri[] = ['porecla' => $p['porecla'], 'actualizat' => data_iso($p['actualizat']), 'progres' => uneste_progres([], json_decode($p['progres'], true))];
        }
        $acesta = hash('sha256', cod_sesiune());
        raspunde(200, [
            'email' => $utilizator['email'], 'cont_facut' => data_iso($utilizator['creat']), 'email_confirmat' => data_iso($utilizator['email_confirmat']),
            'acord_termeni' => ['versiune' => $utilizator['acord_versiune'], 'timp' => data_iso($utilizator['acord_timp'])],
            'stripe_client' => $utilizator['stripe_client'],
            'dispozitive' => array_map(function ($s) use ($acesta) {
                return ['nume' => $s['dispozitiv'], 'intrat' => data_iso($s['creat']), 'vazut' => data_iso($s['vazut']), 'acesta' => $s['amprenta'] === $acesta];
            }, randuri('SELECT * FROM sesiuni WHERE utilizator = ? AND expira > ? ORDER BY vazut DESC', [$utilizator['id'], time()])),
            'abonamente' => array_map(function ($a) {
                return ['id' => $a['stripe_abonament'], 'stare' => $a['stare'], 'inceput' => data_iso($a['creat']), 'pana_la' => data_iso($a['perioada_sfarsit'])];
            }, abonamente_utilizator($utilizator['id'])),
            'jurnal' => array_map(function ($j) {
                return ['fapt' => $j['fapt'], 'timp' => data_iso($j['creat'])];
            }, randuri('SELECT fapt, creat FROM jurnal WHERE utilizator = ? ORDER BY creat DESC', [$utilizator['id']])),
            'profiluri' => $profiluri,
        ]);

    case 'sterge':
        $date = cerere_json();
        $utilizator = cere_cont();
        cere_parola($utilizator, camp($date, 'parola'));
        // întâi plățile: dacă Stripe nu răspunde, contul rămâne (altfel cineva ar plăti pentru un cont care nu mai există)
        if ($utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live()) {
            cere_stripe_bun();
            $lacat = lacat_stripe($utilizator['id']);
            $utilizator = utilizator_dupa_id($utilizator['id']);
            inchide_plata($utilizator);
            sincronizeaza($utilizator);
            foreach (abonamente_utilizator($utilizator['id']) as $a) {
                if (se_poate_opri($a['stare'])) {
                    opreste_acum($a['stripe_abonament']);
                }
            }
            sterge_datele($utilizator['id']);
            fclose($lacat);
        } else {
            sterge_datele($utilizator['id']);
        }
        pune_mail($utilizator['email'], 'cont-sters');
        pune_cookie(nume_cookie(), '', time() - 3600);
        raspunde(200, ['ok' => true], $dupa);
}
eroare(404, 'necunoscut', 'Nu există așa ceva.');
