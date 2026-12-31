<?php
// Contul părintelui: înregistrare, intrare, parolă, email, progresul copilului, datele mele, ștergere.
// ?f=… după contractul din planificare/conturi/SPEC.md (secțiunea 5).
require __DIR__ . '/intretinere.php';
require __DIR__ . '/progres.php';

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

function cere_parola($utilizator, $parola)
{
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
    $date = doar_de_pe_site($date);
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

// Un cod din mail încă bun (fără să-l folosească: o parolă respinsă nu îl consumă).
function cod_bun($cod, $feluri)
{
    if (!preg_match('/^[a-f0-9]{64}$/D', $cod)) {
        return null;
    }
    $rand = un_rand('SELECT * FROM coduri WHERE amprenta = ? AND folosit IS NULL AND expira > ?', [hash('sha256', $cod), time()]);
    return $rand && in_array($rand['fel'], $feluri, true) ? $rand : null;
}

// O singură dată: din două cereri deodată, una singură îl primește. Se cheamă în cu_contul().
function consuma_cod($rand)
{
    return interogare('UPDATE coduri SET folosit = ? WHERE amprenta = ? AND folosit IS NULL AND expira > ?', [time(), $rand['amprenta'], time()])->rowCount() === 1;
}

function cod_gresit()
{
    eroare(400, 'cod-gresit', 'Linkul nu mai merge: a expirat sau a fost deja folosit.');
}

// O înregistrare neterminată pe adresa asta (făcută de oricine) nu ține locul celui care chiar are căsuța.
function elibereaza_adresa($email)
{
    $rezervat = un_rand('SELECT id FROM utilizatori WHERE email = ? AND email_confirmat IS NULL', [$email]);
    if ($rezervat) {
        sterge_datele($rezervat['id']);
    }
}

// Pune adresa; false dacă o are alt cont.
function muta_emailul($utilizator, $email)
{
    try {
        interogare('UPDATE utilizatori SET email = ?, email_de_trimis = 1 WHERE id = ?', [$email, $utilizator]);
        return true;
    } catch (PDOException $e) {
        if (!e_dublura($e)) {
            throw $e;
        }
        return false;
    }
}

// a•••@d•••.ro: de recunoscut de cine îl știe, fără să-l spună altcuiva.
function email_mascat($email)
{
    list($nume, $domeniu) = array_pad(explode('@', $email, 2), 2, '');
    return substr($nume, 0, 1) . '•••@' . substr($domeniu, 0, 1) . '•••' . strrchr('.' . $domeniu, '.');
}

switch ($functie) {
    case 'stare':
        $utilizator = utilizator_curent();
        // tocmai s-a întors de la plată, iar webhook-ul poate întârzia: se întreabă direct Stripe, cel mult o dată la 10 secunde.
        // Citirea se notează înainte (una singură din mai multe file o face), fără așteptări lungi: pagina întreabă oricum din nou.
        if ($utilizator && time() - (int) $utilizator['plata_creata'] < 1800 && problema_stripe() === '' && !stripe_in_pauza() && !are_acces($utilizator)
            && interogare('UPDATE utilizatori SET stripe_citit = ? WHERE id = ? AND stripe_citit <= ?', [time(), $utilizator['id'], time() - 10])->rowCount() === 1) {
            stripe_rapid(true);
            try {
                sincronizeaza_sigur($utilizator['id'], 0);
                $utilizator = utilizator_dupa_id($utilizator['id']);
            } catch (EroareStripe $e) {
                noteaza_eroare($e);
            }
        }
        $stare = stare_cont($utilizator);
        // un semn al contului, ca progresul să nu se amestece pe un dispozitiv cu două conturi (rămâne la schimbarea adresei)
        $stare['cont'] = $utilizator ? semn_cont($utilizator['id']) : null;
        raspunde(200, $stare, $utilizator ? 'intretinere' : null);

    // Doar adresa. Parola o alege cine deschide mailul (la `confirmare`): cine scrie adresa altuia nu rămâne cu nimic.
    case 'inregistrare':
        cerere_buna();
        limita_cererilor_de_mail('inregistrare');
        $date = corp_json();
        $email = email_curat(camp($date, 'email'));
        if ($email === '') {
            eroare(400, 'email-gresit', 'Adresa de mail nu pare scrisă corect.', 'email');
        }
        if (($date['termeni'] ?? null) !== true) {
            eroare(400, 'termeni', 'Ca să faci contul, trebuie să fii de acord cu termenii.', 'termeni');
        }
        if (!loc_de_mail('inregistrare', $email) || !loc_pentru_inregistrare()) { // înainte de a căuta adresa: răspunsul e la fel pentru oricine
            eroare(503, 'indisponibil', 'Sunt prea multe înregistrări acum. Mai încearcă peste câteva ore.');
        }
        $existent = un_rand('SELECT id, email_confirmat FROM utilizatori WHERE email = ?', [$email]);
        if ($existent && $existent['email_confirmat'] !== null) {
            if (voie_mail('ai-deja-cont', $email)) {
                pune_mail($email, 'ai-deja-cont', [], $existent['id']);
            }
        } elseif (voie_mail('confirmare', $email)) {
            $id = $existent ? $existent['id'] : id_nou();
            try {
                if (!$existent) {
                    adauga('utilizatori', ['id' => $id, 'email' => $email, 'parola' => '', 'creat' => time(),
                        'acord_versiune' => versiune_termeni($date), 'acord_timp' => time(), 'stare' => 'activ']);
                }
                pune_mail($email, 'confirmare', [], $id);
            } catch (PDOException $e) {
                if (!e_dublura($e)) { // același formular trimis de două ori deodată
                    throw $e;
                }
            }
        }
        raspuns_neutru($inceput, $dupa);

    case 'retrimite':
        cerere_buna();
        limita_cererilor_de_mail('retrimite');
        $email = email_curat(camp(corp_json(), 'email'));
        cere_loc_de_mail('inregistrare', $email);
        $gasit = $email === '' ? null : un_rand('SELECT id, email_confirmat FROM utilizatori WHERE email = ? AND sters IS NULL', [$email]);
        // un cont deja gata nu mai are ce confirma: mailul îi spune cum intră. Răspunsul e la fel pentru oricine
        $fel = $gasit && $gasit['email_confirmat'] !== null ? 'ai-deja-cont' : 'confirmare';
        if ($gasit && voie_mail($fel, $email)) {
            pune_mail($email, $fel, [], $gasit['id']);
        }
        raspuns_neutru($inceput, $dupa);

    // Al cui cont deschide legătura din mail: pagina îl arată înainte de a cere parola. Nu folosește codul.
    case 'cod-despre':
        cerere_buna();
        limita_retelei('cod', 300, 3600);
        $rand = cod_bun(camp(corp_json(), 'cod'), ['confirmare', 'resetare', 'email-nou', 'oprire-email']);
        $cont = $rand ? utilizator_dupa_id($rand['utilizator']) : null;
        if (!$cont) {
            cod_gresit();
        }
        $scop = ['resetare' => 'parola-noua', 'oprire-email' => 'opreste-email'][$rand['fel']] ?? $rand['fel']; // ca după # în link
        $vechi = $rand['fel'] === 'oprire-email' ? (string) (json_decode((string) $rand['date'], true)['vechi'] ?? '') : $cont['email'];
        raspunde(200, ['email_mascat' => email_mascat($vechi), 'scop' => $scop]
            + ($rand['fel'] === 'email-nou' ? ['email_nou_mascat' => email_mascat((string) $rand['date'])] : []));

    case 'confirmare':
        cerere_buna();
        limita_retelei('cod', 300, 3600);
        $date = corp_json();
        $rand = cod_bun(camp($date, 'cod'), ['confirmare', 'email-nou']);
        $cont = $rand ? utilizator_dupa_id($rand['utilizator']) : null;
        if (!$cont) {
            cod_gresit();
        }
        if ($rand['fel'] === 'confirmare') {
            $parola = camp($date, 'parola');
            if (($problema = problema_parola($parola, $cont['email'])) !== '') {
                eroare(400, 'parola-slaba', $problema, 'parola');
            }
            $hash = parola_hash($parola);
            $facut = cu_contul($cont['id'], function ($u) use ($rand, $hash, $date) {
                if ($u['email_confirmat'] !== null || !consuma_cod($rand)) {
                    return false;
                }
                // acordul e al celui care termină înregistrarea
                interogare('UPDATE utilizatori SET parola = ?, email_confirmat = ?, acord_versiune = ?, acord_timp = ? WHERE id = ?',
                    [$hash, time(), isset($date['versiune_termeni']) ? versiune_termeni($date) : $u['acord_versiune'], time(), $u['id']]);
                anuleaza_coduri($u['id']);
                jurnal($u['id'], 'confirmare');
                pune_mail($u['email'], 'bun-venit', ['proba' => proba_disponibila($u)], $u['id']);
                sesiune_noua($u['id']);
                return true;
            });
            if (!$facut) {
                cod_gresit();
            }
            raspunde(200, ['ok' => true, 'stare' => stare_cont(utilizator_dupa_id($cont['id']))], $dupa);
        }
        $nou = (string) $rand['date'];
        elibereaza_adresa($nou);
        $curent = utilizator_curent(); // citit înainte ca sesiunile să se închidă
        $facut = cu_contul($cont['id'], function ($u) use ($rand, $nou, $curent) {
            if (!consuma_cod($rand)) {
                return 'cod';
            }
            if (!muta_emailul($u['id'], $nou)) {
                return 'folosit';
            }
            anuleaza_coduri($u['id']);
            // rămâne doar browserul din care se confirmă, dacă e deja în cont. Nicio sesiune nouă: adresa putea fi scrisă greșit,
            // iar cine primește mailul nu trebuie să ajungă în contul altcuiva
            interogare('DELETE FROM sesiuni WHERE utilizator = ? AND amprenta <> ?', [$u['id'], $curent && $curent['id'] === $u['id'] ? hash('sha256', cod_sesiune()) : '']);
            jurnal($u['id'], 'email-schimbat');
            pune_mail($u['email'], 'email-schimbat', [], $u['id']);
            return 'gata';
        });
        if ($facut === 'folosit') {
            eroare(409, 'email-folosit', 'Adresa aceasta are deja alt cont.');
        }
        if ($facut !== 'gata') {
            cod_gresit();
        }
        raspunde(200, ['ok' => true, 'stare' => stare_cont($curent ? utilizator_dupa_id($curent['id']) : null)], function () use ($dupa, $cont) {
            email_in_stripe($cont['id']);
            $dupa();
        });

    // „Nu eu am cerut asta”, din mailul de pe adresa veche: merge și după ce adresa s-a schimbat deja.
    case 'opreste-email':
        cerere_buna();
        limita_retelei('cod', 300, 3600);
        $rand = cod_bun(camp(corp_json(), 'cod'), ['oprire-email']);
        if (!$rand) {
            cod_gresit();
        }
        $vechi = (string) (json_decode((string) $rand['date'], true)['vechi'] ?? '');
        elibereaza_adresa($vechi);
        $facut = cu_contul($rand['utilizator'], function ($u) use ($rand, $vechi) {
            if (!consuma_cod($rand) || !muta_emailul($u['id'], $vechi)) {
                return false;
            }
            // cine a cerut schimbarea știa parola: nici ea nu mai merge
            interogare("UPDATE utilizatori SET parola = '' WHERE id = ?", [$u['id']]);
            interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$u['id']]);
            anuleaza_coduri($u['id']);
            anuleaza_opririle($u['id'], (int) (json_decode((string) $rand['date'], true)['rang'] ?? 0));
            jurnal($u['id'], 'email-oprit');
            if ($u['email'] !== $vechi) {
                pune_mail($u['email'], 'email-revenit', [], $u['id']);
            }
            pune_mail($vechi, 'resetare', [], $u['id']);
            return true;
        });
        if (!$facut) {
            cod_gresit();
        }
        raspunde(200, ['ok' => true], function () use ($dupa, $rand) {
            email_in_stripe($rand['utilizator']);
            $dupa();
        });

    case 'intrare':
        cerere_buna();
        $stiut = dispozitiv_stiut();
        if (!$stiut) {
            limita_sau_429('intrare-cereri', retea_curenta(), 3000, 3600);
        }
        $date = corp_json();
        $email = email_curat(camp($date, 'email'));
        $parola = camp($date, 'parola');
        $utilizator = $email === '' ? null : un_rand('SELECT * FROM utilizatori WHERE email = ? AND email_confirmat IS NOT NULL AND sters IS NULL', [$email]);
        // Se numără doar parolele greșite. Un dispozitiv din care s-a mai intrat în contul acesta are numai limita lui, deci nimeni
        // nu poate bloca intrarea altcuiva; pe unul nou blocat, resetarea parolei îl face cunoscut.
        $limite = $utilizator && $stiut && $stiut[0] === semn_cont($utilizator['id'])
            ? [['intrare-dispozitiv', implode('|', $stiut), 10]]
            : [['intrare-email', $email . '|' . retea_curenta(), 10], ['intrare', retea_curenta(), 300], ['intrare-total', $email, 1000]];
        foreach ($limite as $l) { // numărate înainte: o sută de încercări deodată nu trec împreună
            limita_sau_429($l[0], $l[1], $l[2], 3600);
        }
        $hash = $utilizator && $utilizator['parola'] !== '' ? $utilizator['parola'] : parola_falsa();
        $buna = parola_buna($parola, $hash) && $utilizator && $hash === $utilizator['parola'];
        if ($buna) {
            $nou = password_needs_rehash($hash, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT,
                defined('PASSWORD_ARGON2ID') ? ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1] : ['cost' => 12]) ? parola_hash($parola) : $hash;
            $buna = cu_contul($utilizator['id'], function ($u) use ($hash, $nou) {
                if ($u['parola'] !== $hash) {
                    return false; // parola s-a schimbat chiar acum
                }
                if ($nou !== $hash) {
                    interogare('UPDATE utilizatori SET parola = ? WHERE id = ?', [$nou, $u['id']]);
                }
                sesiune_noua($u['id']);
                jurnal($u['id'], 'intrare');
                return true;
            });
        }
        if (!$buna) {
            if ($utilizator) {
                jurnal($utilizator['id'], 'intrare-gresita');
            }
            asteapta_pana_la($inceput, 0.6);
            eroare(401, 'intrare-gresita', 'Adresa sau parola nu se potrivesc.');
        }
        foreach ($limite as $l) {
            da_inapoi($l[0], $l[1], 3600);
        }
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
        cu_contul($utilizator['id'], function ($u) {
            interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$u['id']]);
            anuleaza_coduri($u['id']);
            jurnal($u['id'], 'iesire-peste-tot');
        });
        pune_cookie(nume_cookie(), '', time() - 3600);
        raspunde(200, ['ok' => true]);

    case 'parola-uitata':
        cerere_buna();
        limita_resetarilor();
        $email = email_curat(camp(corp_json(), 'email'));
        cere_loc_de_mail('resetare', $email);
        $gasit = $email === '' ? null : un_rand('SELECT id, email_confirmat FROM utilizatori WHERE email = ? AND sters IS NULL', [$email]);
        // o înregistrare neterminată nu are încă parolă: primește din nou linkul de confirmare, unde o alege
        $fel = $gasit && $gasit['email_confirmat'] === null ? 'confirmare' : 'resetare';
        // fiecare la limita lui: altfel înregistrările cu adrese inventate ar consuma resetările tuturor
        if ($gasit && voie_mail($fel, $email)) {
            pune_mail($email, $fel, [], $gasit['id']);
        }
        raspuns_neutru($inceput, $dupa);

    case 'parola-noua':
        cerere_buna();
        limita_retelei('cod', 300, 3600);
        $date = corp_json();
        $rand = cod_bun(camp($date, 'cod'), ['resetare']);
        $cont = $rand ? utilizator_dupa_id($rand['utilizator']) : null;
        if (!$cont) {
            cod_gresit();
        }
        if (($problema = problema_parola(camp($date, 'parola'), $cont['email'])) !== '') {
            eroare(400, 'parola-slaba', $problema, 'parola');
        }
        $hash = parola_hash(camp($date, 'parola'));
        $facut = cu_contul($cont['id'], function ($u) use ($rand, $hash) {
            if (!consuma_cod($rand)) {
                return false;
            }
            interogare('UPDATE utilizatori SET parola = ? WHERE id = ?', [$hash, $u['id']]);
            interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$u['id']]);
            anuleaza_coduri($u['id']);
            jurnal($u['id'], 'parola-resetata');
            pune_mail($u['email'], 'parola-schimbata', [], $u['id']);
            return true;
        });
        if (!$facut) {
            cod_gresit();
        }
        tine_minte_dispozitivul($cont['id']); // aici se intră imediat, chiar dacă altcineva a umplut limita de încercări
        raspunde(200, ['ok' => true], $dupa);

    case 'schimba-parola':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('parola-cont', $utilizator['id'], 10, 3600);
        $date = corp_json();
        if (!parola_buna(camp($date, 'veche'), $utilizator['parola'])) {
            eroare(400, 'parola-gresita', 'Parola veche nu e cea a contului.', 'veche');
        }
        if (($problema = problema_parola(camp($date, 'noua'), $utilizator['email'])) !== '') {
            eroare(400, 'parola-slaba', $problema, 'noua');
        }
        $hash = parola_hash(camp($date, 'noua'));
        $facut = cu_contul($utilizator['id'], function ($u) use ($utilizator, $hash) {
            if ($u['parola'] !== $utilizator['parola']) {
                return false;
            }
            interogare('UPDATE utilizatori SET parola = ? WHERE id = ?', [$hash, $u['id']]);
            interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$u['id']]);
            anuleaza_coduri($u['id']);
            sesiune_noua($u['id']); // dispozitivul acesta rămâne în cont, cu un cod nou
            jurnal($u['id'], 'parola-schimbata');
            pune_mail($u['email'], 'parola-schimbata', [], $u['id']);
            return true;
        });
        if (!$facut) {
            eroare(400, 'parola-gresita', 'Parola veche nu e cea a contului.', 'veche');
        }
        raspunde(200, ['ok' => true], $dupa);

    case 'schimba-email':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('parola-cont', $utilizator['id'], 10, 3600);
        $date = corp_json();
        $email = email_curat(camp($date, 'email'));
        if ($email === '' || $email === $utilizator['email']) {
            eroare(400, 'email-gresit', $email === '' ? 'Adresa de mail nu pare scrisă corect.' : 'E chiar adresa de acum.', 'email');
        }
        cere_parola($utilizator, camp($date, 'parola'));
        limita_sau_429('schimba-email', $utilizator['id'], 10, 86400); // pe cont: ce fac alții pe aceeași rețea nu contează
        $altul = un_rand('SELECT id FROM utilizatori WHERE email = ? AND email_confirmat IS NOT NULL', [$email]);
        cu_contul($utilizator['id'], function ($u) use ($utilizator, $email, $altul) {
            if ($u['parola'] !== $utilizator['parola'] || !un_rand('SELECT amprenta FROM sesiuni WHERE amprenta = ?', [hash('sha256', cod_sesiune())])) {
                return; // parola s-a schimbat sau sesiunea s-a închis chiar acum
            }
            interogare("DELETE FROM coduri WHERE utilizator = ? AND fel = 'email-nou'", [$u['id']]);
            interogare("DELETE FROM mailuri WHERE utilizator = ? AND stare = 'asteapta' AND sablon = 'email-nou'", [$u['id']]);
            if ($altul) {
                pune_mail($email, 'ai-deja-cont', [], $altul['id']);
            } else {
                pune_mail($email, 'email-nou', ['email' => $email], $u['id']);
            }
            interogare('UPDATE utilizatori SET cereri_email = cereri_email + 1 WHERE id = ?', [$u['id']]);
            pune_mail($u['email'], 'email-cerut', ['vechi' => $u['email'], 'rang' => (int) $u['cereri_email'] + 1], $u['id']);
        });
        raspuns_neutru($inceput, $dupa);

    case 'progres':
        if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET') {
            $utilizator = cere_cont();
            $profil = un_rand('SELECT versiune, progres FROM profiluri WHERE utilizator = ? ORDER BY id LIMIT 1', [$utilizator['id']]);
            raspunde(200, ['cont' => semn_cont($utilizator['id']), 'versiune' => $profil ? (int) $profil['versiune'] : 0,
                'date' => uneste_progres([], $profil ? json_decode($profil['progres'], true) : [])]);
        }
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('progres', $utilizator['id'], 900, 3600);
        $date = corp_json(PROGRES_MAXIM);
        if (!isset($date['date']) || !is_array($date['date'])) {
            eroare(400, 'date-gresite', 'Lipsește progresul.');
        }
        // pagina spune al cui cont crede că e deschis (`stare.cont`); altă filă poate a intrat între timp în alt cont
        if (isset($date['cont']) && $date['cont'] !== semn_cont($utilizator['id'])) {
            eroare(409, 'alt-cont', 'Pe acest dispozitiv s-a deschis între timp alt cont. Reîncarcă pagina.');
        }
        raspunde(200, ['cont' => semn_cont($utilizator['id'])] + salveaza_progres($utilizator['id'], $date['date']), 'intretinere');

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
            'retrageri' => array_map(function ($r) {
                return ['numar' => $r['id'], 'nume' => $r['nume'], 'email' => $r['email'], 'primita' => data_iso($r['creat']), 'stare' => $r['stare'],
                    'rezolvata' => data_iso($r['rezolvat']), 'suma_returnata' => $r['suma'] === null ? null : (int) $r['suma']];
            }, randuri('SELECT * FROM retrageri WHERE utilizator = ? OR email = ? ORDER BY creat DESC', [$utilizator['id'], $utilizator['email']])),
            'mailuri' => array_map(function ($m) {
                return ['fel' => $m['sablon'], 'catre' => $m['catre'], 'cerut' => data_iso($m['creat']), 'stare' => $m['stare']];
            }, randuri('SELECT * FROM mailuri WHERE utilizator = ? OR catre = ? ORDER BY creat DESC', [$utilizator['id'], $utilizator['email']])),
            'contestatii' => array_map(function ($c) {
                return ['primita' => data_iso($c['creat']), 'rezolvata' => data_iso($c['rezolvat'])];
            }, randuri('SELECT creat, rezolvat FROM contestatii WHERE client = ?', [(string) $utilizator['stripe_client']])),
            'proba_folosita' => data_iso($utilizator['proba_folosita']),
            'jurnal' => array_map(function ($j) {
                return ['fapt' => $j['fapt'], 'timp' => data_iso($j['creat'])];
            }, randuri('SELECT fapt, creat FROM jurnal WHERE utilizator = ? ORDER BY creat DESC', [$utilizator['id']])),
            'profiluri' => $profiluri,
        ]);

    case 'sterge':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('parola-cont', $utilizator['id'], 10, 3600);
        $date = corp_json();
        // „Retrage-te și șterge contul”: declarația de retragere și ștergerea, dintr-un singur pas
        $seRetrage = ($date['retragere'] ?? null) === true;
        $nume = clip(camp($date, 'nume', 200), 100);
        if ($seRetrage && $nume === '') {
            eroare(400, 'nume', 'Scrie numele tău.', 'nume');
        }
        cere_parola($utilizator, camp($date, 'parola'));
        // blocat de la început: o plată pornită în aceeași clipă din altă filă așteaptă și apoi nu mai găsește contul
        $lacat = lacat_stripe($utilizator['id']);
        $utilizator = utilizator_dupa_id($utilizator['id']);
        if (!$utilizator) {
            eroare(401, 'neautentificat', 'Contul a fost deja șters.');
        }
        $deStripe = $utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live();
        if ($deStripe) {
            cere_stripe_bun();
        }
        $cerere = null;
        if ($seRetrage) { // una scrisă la o încercare de dinainte (Stripe n-a răspuns) nu se scrie a doua oară
            $cerere = un_rand("SELECT * FROM retrageri WHERE utilizator = ? AND din_cont = 1 AND live = ? AND stare = 'noua' ORDER BY creat DESC", [$utilizator['id'], mod_live()]);
            if (!$cerere && retragere_pana($utilizator['id']) === null) {
                eroare(409, 'termen-depasit', 'Nu mai ești în cele 14 zile de retragere. Poți șterge contul fără ea.');
            }
            $deInainte = (bool) $cerere;
            $cerere = $cerere ?: scrie_retragerea($utilizator, $nume, $utilizator['email'], abonamente_vii($utilizator['id']), true);
        }
        // întâi plățile: dacă Stripe nu răspunde, contul rămâne (altfel cineva ar plăti pentru un cont care nu mai există)
        $ramas = [];
        try {
            if ($deStripe && $cerere) {
                opreste_pentru_retragere($utilizator, $cerere['id']);
            } elseif ($deStripe) {
                inchide_platile($utilizator);
                sincronizeaza($utilizator);
                $stare = stare_cont($utilizator)['abonament'];
                if ($stare['platit'] && $stare['retragere_pana'] !== null) { // a plătit de curând: mailul îi spune cum își ia banii înapoi
                    $ramas = ['retragere_pana' => retragere_pana($utilizator['id'])];
                }
                foreach (abonamente_vii($utilizator['id']) as $a) {
                    opreste_acum($a['stripe_abonament']);
                }
            }
        } catch (EroareStripe $e) {
            if (!$cerere) {
                throw $e;
            }
            noteaza_eroare($e);
            if (!$deInainte) { // confirmarea pleacă o singură dată, oricâte încercări ar mai fi
                pune_mail($utilizator['email'], 'retragere', ['timp' => (int) $cerere['creat'], 'numar' => $cerere['id'], 'oprit' => false]);
            }
            raspunde(503, ['eroare' => 'stripe', 'mesaj' => 'Am înregistrat retragerea (numărul ' . $cerere['id'] . '), dar plățile nu răspund acum, așa că '
                . 'încă nu am șters contul. Mai încearcă peste câteva minute.'], $dupa);
        }
        sterge_datele($utilizator['id']);
        fclose($lacat);
        if ($cerere) {
            pune_mail($utilizator['email'], 'retragere', ['timp' => (int) $cerere['creat'], 'numar' => $cerere['id'], 'oprit' => true]);
        }
        pune_mail($utilizator['email'], 'cont-sters', $ramas + ['numar' => $cerere ? $cerere['id'] : '']);
        pune_cookie(nume_cookie(), '', time() - 3600);
        pune_cookie(nume_cookie_dispozitiv(), '', time() - 3600);
        raspunde(200, ['ok' => true] + ($cerere ? ['numar' => $cerere['id'], 'primit' => data_iso($cerere['creat'])] : []), $dupa);
}
eroare(404, 'necunoscut', 'Nu există așa ceva.');
