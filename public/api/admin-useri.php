<?php
// Conturile, văzute din panou: totaluri și un singur cont, căutat după adresa lui exactă. Nu există nicio listă de adrese. Nu se văd
// parola, cardul sau progresul copilului. Acțiunile folosesc aceleași funcții ca pagina contului (cont.php). Inclus de admin.php.
require_once __DIR__ . '/intretinere.php';

function cifre_useri()
{
    if (mod_abonament() === 'oprit') {
        return ['mod' => 'oprit'];
    }
    try {
        $acum = time();
        $live = mod_live();
        $zile = [];
        for ($i = 29; $i >= 0; $i--) {
            $zile[date('Y-m-d', strtotime("-$i days"))] = ['noi' => 0, 'confirmate' => 0];
        }
        foreach (randuri('SELECT creat, email_confirmat FROM utilizatori WHERE creat > ?', [$acum - 31 * 86400]) as $u) {
            $zi = date('Y-m-d', $u['creat']);
            if (isset($zile[$zi])) {
                $zile[$zi]['noi']++;
                $zile[$zi]['confirmate'] += $u['email_confirmat'] === null ? 0 : 1;
            }
        }
        $incheiate = $platitori = $platesc = $pleaca = $anulate = $plati_azi = 0;
        $miezul_noptii = strtotime('today');
        foreach (randuri('SELECT stare, creat, anulat_la_sfarsit, proba_sfarsit, perioada_inceput, perioada_sfarsit, actualizat FROM abonamente WHERE live = ?', [$live]) as $a) {
            $stare = stare_abonament($a, $acum);
            $incheiata = (int) $a['proba_sfarsit'] > 0 && $a['proba_sfarsit'] <= $acum;
            // după probă a început o perioadă nouă, plătită
            $platit = $incheiata && (int) $a['perioada_inceput'] >= $a['proba_sfarsit'] - 3600 && !in_array($a['stare'], ['past_due', 'unpaid', 'incomplete'], true);
            $incheiate += $incheiata ? 1 : 0;
            $platitori += $platit ? 1 : 0;
            if ($a['stare'] === 'active' && $stare && $stare[1]) { // cine a anulat are acces până la capăt, dar nu mai plătește
                (int) $a['anulat_la_sfarsit'] === 1 ? $pleaca++ : $platesc++;
            }
            // o perioadă plătită începută azi (nu cea de probă, care nu costă)
            $plati_azi += $a['stare'] === 'active' && (int) $a['perioada_inceput'] >= $miezul_noptii && (int) $a['proba_sfarsit'] <= $a['perioada_inceput'] + 3600 ? 1 : 0;
            $anulate += ((int) $a['anulat_la_sfarsit'] === 1 || $a['stare'] === 'canceled') && $a['actualizat'] > $acum - 30 * 86400 ? 1 : 0;
        }
        return ['mod' => mod_abonament(), 'zile' => $zile,
            'conturi' => (int) valoare('SELECT COUNT(*) FROM utilizatori WHERE email_confirmat IS NOT NULL'),
            'neconfirmate' => (int) valoare('SELECT COUNT(*) FROM utilizatori WHERE email_confirmat IS NULL'),
            'active_30' => (int) valoare("SELECT COUNT(*) FROM utilizatori u WHERE u.email_confirmat IS NOT NULL AND (EXISTS (SELECT 1 FROM sesiuni s WHERE s.utilizator = u.id AND s.vazut > ?)
                OR EXISTS (SELECT 1 FROM jurnal j WHERE j.utilizator = u.id AND j.fapt IN ('intrare', 'confirmare') AND j.creat > ?))", [$acum - 30 * 86400, $acum - 30 * 86400]),
            'probe_pornite' => (int) valoare("SELECT COUNT(*) FROM abonamente WHERE live = ? AND proba_sfarsit IS NOT NULL AND stare <> 'incomplete'", [$live]),
            'probe_incheiate' => $incheiate, 'platitori' => $platitori, 'platesc_acum' => $platesc, 'pleaca' => $pleaca, 'anulate_30' => $anulate,
            'azi' => ['noi' => $zile[date('Y-m-d')]['noi'], 'confirmate' => $zile[date('Y-m-d')]['confirmate'], 'plati' => $plati_azi,
                'bani' => $plati_azi * (int) (configuratie()['pret']['suma'] ?? 0)],
            // estimarea: câți plătesc acum × prețul, înainte de comisionul Stripe și de taxe
            'pe_luna_bani' => $platesc * (int) (configuratie()['pret']['suma'] ?? 0)];
    } catch (Throwable $e) {
        noteaza_eroare($e);
        return ['mod' => mod_abonament(), 'problema' => $e instanceof EroareSeif ? 'Conturile sunt oprite: ' . $e->getMessage() . '.' : 'Baza de date nu răspunde.'];
    }
}

function fisa_userului($u)
{
    $abonament = abonament_curent($u['id']);
    return ['id' => $u['id'], 'email' => $u['email'], 'creat' => (int) $u['creat'], 'confirmat' => $u['email_confirmat'] === null ? null : (int) $u['email_confirmat'],
        'ultima_intrare' => (int) valoare("SELECT MAX(creat) FROM jurnal WHERE utilizator = ? AND fapt IN ('intrare', 'confirmare')", [$u['id']]) ?: null,
        'dispozitive' => (int) valoare('SELECT COUNT(*) FROM sesiuni WHERE utilizator = ? AND expira > ?', [$u['id'], time()]),
        'greseli_24h' => (int) valoare("SELECT COUNT(*) FROM jurnal WHERE utilizator = ? AND fapt = 'intrare-gresita' AND creat > ?", [$u['id'], time() - 86400]),
        'acces' => $abonament ? ['stare' => $abonament['stare'][0], 'pana_la' => $abonament['stare'][2], 'se_reinnoieste' => $abonament['stare'][3]] : ['stare' => 'fara'],
        'mailuri' => randuri('SELECT sablon, stare, creat FROM mailuri WHERE utilizator = ? OR catre = ? ORDER BY creat DESC LIMIT 5', [$u['id'], $u['email']])];
}

function admin_useri($ce, $date)
{
    if (!in_array($ce, ['user-cauta', 'user-confirmare', 'user-parola', 'user-iesire', 'user-sterge'], true)) {
        return;
    }
    if (mod_abonament() === 'oprit') {
        send_json(409, ['error' => 'Conturile sunt oprite (variabila ABONAMENT).']);
    }
    set_exception_handler(function ($e) {
        noteaza_eroare($e);
        send_json(409, ['error' => $e instanceof EroareStripe ? 'Stripe nu răspunde acum; nu s-a șters nimic. Mai încearcă peste câteva minute.' : 'Nu a mers. Mai încearcă peste câteva minute.']);
    });
    if ($ce === 'user-cauta') {
        $email = email_curat(camp_panou($date, 'email', 190));
        if (!$email) {
            send_json(400, ['error' => 'Scrie adresa întreagă, așa cum e în cont.']);
        }
        $u = un_rand('SELECT * FROM utilizatori WHERE email = ? AND sters IS NULL', [$email]);
        fapta_panou(null, email_ascuns($email) . ($u ? '' : ' (fără cont)'));
        send_json(200, ['user' => $u ? fisa_userului($u) : null]);
    }
    $u = utilizator_dupa_id(camp_panou($date, 'id', 64));
    if (!$u) {
        send_json(404, ['error' => 'Contul nu mai există.']);
    }
    fapta_panou(null, email_ascuns($u['email']));
    if ($ce === 'user-iesire') {
        iesi_peste_tot($u['id']);
        send_json(200, ['mesaj' => 'A ieșit de pe toate dispozitivele. Parola a rămas aceeași.', 'user' => fisa_userului($u)]);
    }
    if ($ce === 'user-sterge') {
        if (email_curat(camp_panou($date, 'confirmare', 190)) !== $u['email']) {
            send_json(400, ['error' => 'Adresa scrisă pentru confirmare nu e cea a contului.']);
        }
        sterge_contul($u['id']);
        raspunde(200, ['mesaj' => 'Contul s-a șters, iar plățile lui s-au oprit. Omul primește un mail.'], 'dupa_cerere');
    }
    $sablon = $ce === 'user-confirmare' ? 'confirmare' : 'resetare';
    if (($sablon === 'confirmare') === ($u['email_confirmat'] !== null)) {
        send_json(409, ['error' => $sablon === 'confirmare' ? 'Contul e deja confirmat.' : 'Contul nu e confirmat: trimite întâi confirmarea.']);
    }
    // aceleași limite ca pentru oricine: nici din panou nu pleacă mailuri în serie spre cineva
    if (!loc_de_mail(fel_mail($sablon), $u['email']) || !voie_mail($sablon, $u['email'])) {
        send_json(429, ['error' => 'I s-au trimis deja destule mailuri în ultima oră. Mai încearcă mai târziu.']);
    }
    pune_mail($u['email'], $sablon, [], $u['id']);
    raspunde(200, ['mesaj' => $sablon === 'confirmare' ? 'Mailul de confirmare a plecat.' : 'Linkul pentru o parolă nouă a plecat.', 'user' => fisa_userului($u)], 'dupa_cerere');
}
