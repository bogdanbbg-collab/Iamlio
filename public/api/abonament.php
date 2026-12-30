<?php
// Abonamentul: plata (Stripe Checkout), portalul clienților, anularea, reluarea și retragerea din contract.
// ?f=… după contractul din planificare/conturi/SPEC.md. Datele cardului nu trec niciodată pe aici.
require __DIR__ . '/intretinere.php';

porneste_api();
$functie = text_param($_GET, 'f');
$dupa = function () { trimite_mailurile(); intretinere(); };

// Clientul din Stripe al contului, făcut la prima nevoie (o singură dată, chiar dacă răspunsul s-a pierdut pe drum).
function client_stripe($utilizator, $refa = false)
{
    if ($utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live() && !$refa) {
        return $utilizator;
    }
    $client = stripe('POST', 'customers', ['email' => $utilizator['email'], 'preferred_locales' => ['ro'], 'metadata' => ['utilizator' => $utilizator['id']]],
        'client-' . hash('sha256', $utilizator['id'] . '|' . $utilizator['email'] . '|' . ($refa ? $utilizator['stripe_client'] : '') . '|' . mod_live()));
    // probă de test făcută înainte de pornire: nu se pune la socoteală pentru cea adevărată
    interogare('UPDATE utilizatori SET stripe_client = ?, stripe_live = ?, plata_creata = NULL, proba_folosita = ? WHERE id = ?',
        [id_stripe($client['id'] ?? ''), mod_live(), (int) $utilizator['stripe_live'] === mod_live() ? $utilizator['proba_folosita'] : null, $utilizator['id']]);
    return utilizator_dupa_id($utilizator['id']);
}

// Unul „incomplete” (prima plată neterminată) nu împiedică o încercare nouă.
function abonament_viu($utilizator)
{
    foreach (abonamente_vii($utilizator['id']) as $a) {
        if ($a['stare'] !== 'incomplete') {
            return $a;
        }
    }
    return null;
}

// Paginile de plată se închid întâi, apoi se citește ce abonamente sunt: după asta nu mai poate apărea altul.
function aduna_abonamentele($utilizator)
{
    inchide_platile($utilizator);
    sincronizeaza($utilizator);
}

function porneste_plata($utilizator, $cerere)
{
    $utilizator = client_stripe($utilizator);
    try {
        aduna_abonamentele($utilizator);
    } catch (EroareStripe $e) {
        if ($e->http !== 404 && $e->cod !== 'resource_missing') {
            throw $e;
        }
        $utilizator = client_stripe($utilizator, true); // clientul nu mai există în contul Stripe de acum (alt sandbox)
    }
    if (abonament_viu($utilizator)) {
        eroare(409, 'ai-deja', 'Ai deja un abonament. Îl găsești în pagina contului.');
    }
    $utilizator = utilizator_dupa_id($utilizator['id']);
    $pret = pret_stripe();
    if (!$pret || ($pret['unit_amount'] ?? null) !== (configuratie()['pret']['suma'] ?? 0)) {
        record_error('server', 'Stripe: prețul nu e pregătit sau diferă de cel de pe site; apasă „Pregătește Stripe” în panoul de administrare', 'abonament.php', 0);
        eroare(503, 'stripe-nepregatit', 'Abonamentele nu sunt disponibile acum. Partea gratuită merge ca de obicei.');
    }
    $date = ['metadata' => ['utilizator' => $utilizator['id']]];
    if (($cerere['incepere_imediata'] ?? null) === true) { // dovada acordului rămâne lângă abonament, în Stripe
        $date['metadata']['incepere_imediata'] = 'da';
        $date['metadata']['versiune_termeni'] = versiune_termeni($cerere);
    }
    $campuri = ['mode' => 'subscription', 'locale' => 'ro', 'customer' => $utilizator['stripe_client'], 'client_reference_id' => $utilizator['id'],
        'line_items' => [['price' => id_stripe($pret['id'] ?? ''), 'quantity' => 1]], 'adaptive_pricing' => ['enabled' => 'false'],
        'success_url' => adresa_site('cont/?abonare=gata'), 'cancel_url' => adresa_site('cont/?abonare=renuntat'), 'payment_method_collection' => 'always'];
    if (proba_disponibila($utilizator)) {
        $date['trial_period_days'] = (int) (configuratie()['proba_zile'] ?? 7);
        $date['trial_settings'] = ['end_behavior' => ['missing_payment_method' => 'cancel']];
        if ((configuratie()['proba_card'] ?? 'mereu') === 'optional') {
            $campuri['payment_method_collection'] = 'if_required';
        }
    }
    $campuri['subscription_data'] = $date;
    // cheia ține doar de cererea asta (repetată singură de stripe()); o pagină al cărei răspuns s-a pierdut o închide aduna_abonamentele
    $plata = stripe('POST', 'checkout/sessions', $campuri, id_nou());
    $adresa = (string) ($plata['url'] ?? '');
    interogare('UPDATE utilizatori SET plata_creata = ? WHERE id = ?', [time(), $utilizator['id']]);
    return $adresa;
}

// Anularea (a tuturor abonamentelor vii) sau răzgândirea. Starea nouă se citește din Stripe, nu se presupune.
function schimba_reinnoirea($utilizator, $anuleaza)
{
    if (id_stripe($utilizator['stripe_client'] ?? '') === '' || (int) $utilizator['stripe_live'] !== mod_live()) {
        eroare(409, 'fara-abonament', 'Nu ai un abonament pornit.');
    }
    aduna_abonamentele($utilizator);
    $vii = array_values(array_filter(abonamente_vii($utilizator['id']), function ($a) { return $a['stare'] !== 'incomplete'; }));
    if (!$vii) {
        eroare(409, 'fara-abonament', 'Nu ai un abonament pornit.');
    }
    if ($anuleaza) {
        foreach ($vii as $a) {
            anuleaza_reinnoirea($a);
        }
    } else {
        // unul singur: două pornite din greșeală nu se reiau amândouă
        $a = $vii[0];
        $s = stripe('GET', 'subscriptions/' . $a['stripe_abonament']);
        $prin_data = timp_sau_null($s['cancel_at'] ?? null) !== null && empty($s['cancel_at_period_end']);
        stripe('POST', 'subscriptions/' . $a['stripe_abonament'], $prin_data ? ['cancel_at' => ''] : ['cancel_at_period_end' => 'false']);
    }
    sincronizeaza($utilizator);
}

// Contul din sesiune, recitit după ce blocarea e a noastră: poate tocmai a fost șters din altă filă.
function cont_blocat($utilizator)
{
    $utilizator = utilizator_dupa_id($utilizator['id']);
    if (!$utilizator) {
        eroare(401, 'neautentificat', 'Intră în cont ca să continui.');
    }
    return $utilizator;
}

switch ($functie) {
    case 'porneste':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('plata', $utilizator['id'], 20, 3600);
        $date = corp_json();
        if ($utilizator['email_confirmat'] === null) {
            eroare(403, 'neconfirmat', 'Mai întâi confirmă adresa de mail.');
        }
        cere_plati_pregatite();
        $lacat = lacat_stripe($utilizator['id']);
        $adresa = porneste_plata(cont_blocat($utilizator), $date);
        fclose($lacat);
        raspunde(200, ['adresa' => $adresa]);

    case 'portal':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('portal', $utilizator['id'], 30, 3600);
        corp_json();
        cere_stripe_bun();
        if (id_stripe($utilizator['stripe_client'] ?? '') === '' || (int) $utilizator['stripe_live'] !== mod_live()) {
            eroare(409, 'fara-abonament', 'Nu ai încă un abonament.');
        }
        $campuri = ['customer' => $utilizator['stripe_client'], 'return_url' => adresa_site('cont/'), 'locale' => 'ro'];
        if (setare('stripe_portal_' . mod_live()) !== '') {
            $campuri['configuration'] = setare('stripe_portal_' . mod_live());
        }
        raspunde(200, ['adresa' => (string) (stripe('POST', 'billing_portal/sessions', $campuri)['url'] ?? '')]);

    case 'anuleaza':
    case 'reia':
        cerere_buna();
        $utilizator = cere_cont();
        limita_sau_429('anulare', $utilizator['id'], 30, 3600);
        corp_json();
        cere_stripe_bun();
        $lacat = lacat_stripe($utilizator['id']);
        schimba_reinnoirea(cont_blocat($utilizator), $functie === 'anuleaza');
        fclose($lacat);
        jurnal($utilizator['id'], $functie === 'anuleaza' ? 'abonament-anulat' : 'abonament-reluat');
        raspunde(200, ['ok' => true, 'stare' => stare_cont(utilizator_dupa_id($utilizator['id']))], $dupa);

    case 'retragere':
        cerere_buna();
        $utilizator = utilizator_curent();
        if ($utilizator) {
            limita_sau_429('retragere-cont', $utilizator['id'], 10, 3600); // ce fac alții pe aceeași rețea nu contează
        } else {
            limita_retelei('retragere', 30, 3600);
        }
        $date = corp_json();
        $nume = clip(camp($date, 'nume', 200), 100);
        $email = email_curat(camp($date, 'email'));
        if ($nume === '') {
            eroare(400, 'nume', 'Scrie numele tău.', 'nume');
        }
        if ($email === '') {
            eroare(400, 'email-gresit', 'Adresa de mail nu pare scrisă corect.', 'email');
        }
        if (($date['confirmare'] ?? null) !== true) {
            eroare(400, 'confirmare', 'Confirmă că vrei să te retragi din contract.', 'confirmare');
        }
        // altă adresă decât a contului deschis: cererea e despre celălalt cont
        retragere($utilizator && $utilizator['email'] === $email ? $utilizator : null, $nume, $email, $dupa);
}

// Din cont: abonamentul se oprește pe loc. Fără intrare în cont, cererea se înregistrează, dar nu oprește nimic singură: altfel
// oricine ar putea opri abonamentul altcuiva știindu-i adresa. O rezolvă proprietarul, din panoul de administrare.
function retragere($utilizator, $nume, $email, $dupa)
{
    $acum = time();
    $numar = strtoupper(bin2hex(random_bytes(4)));
    $dinCont = $utilizator !== null;
    if ($dinCont) {
        $vii = abonamente_vii($utilizator['id']);
        $inTermen = array_filter($vii, function ($a) use ($acum) {
            // termenul se socotește de la prima plată (sau de la început, dacă n-a fost probă): varianta mai bună pentru client
            return $acum <= max((int) $a['creat'], (int) $a['proba_sfarsit']) + RETRAGERE_ZILE * 86400;
        });
        if (!$inTermen) {
            eroare(409, $vii ? 'termen-depasit' : 'fara-abonament', $vii
                ? 'Au trecut cele 14 zile de retragere. Poți anula abonamentul oricând din pagina contului și îl folosești până la sfârșitul perioadei plătite.'
                : 'Nu ai un abonament din care să te retragi.');
        }
        cere_stripe_bun();
    } else {
        $utilizator = un_rand('SELECT * FROM utilizatori WHERE email = ? AND email_confirmat IS NOT NULL', [$email]);
        $vii = $utilizator ? abonamente_vii($utilizator['id']) : [];
    }
    $iduri = function ($abonamente) { return $abonamente ? implode(',', array_column($abonamente, 'stripe_abonament')) : null; };
    // cererea se scrie întâi: data și ora ei contează, chiar dacă Stripe nu răspunde acum
    adauga('retrageri', ['id' => $numar, 'utilizator' => $utilizator ? $utilizator['id'] : null, 'nume' => $nume, 'email' => $email,
        'live' => mod_live(), 'abonamente' => $iduri($vii), 'din_cont' => $dinCont ? 1 : 0, 'creat' => $acum, 'stare' => 'noua']);
    $oprit = false;
    if ($dinCont) {
        try {
            $lacat = lacat_stripe($utilizator['id']);
            aduna_abonamentele(cont_blocat($utilizator));
            $vii = abonamente_vii($utilizator['id']) ?: $vii;
            interogare('UPDATE retrageri SET abonamente = ? WHERE id = ?', [$iduri($vii), $numar]);
            foreach ($vii as $a) {
                opreste_retras($a['stripe_abonament']);
            }
            $oprit = true;
            fclose($lacat);
        } catch (EroareStripe $e) {
            noteaza_eroare($e); // rămâne în panou; se oprește de acolo
        }
        jurnal($utilizator['id'], 'retragere');
    }
    // confirmarea pleacă și la o adresă fără cont: cererea a fost primită oricum. Prea multe deodată așteaptă la rând (trimite_mailurile)
    pune_mail($email, 'retragere', ['timp' => $acum, 'numar' => $numar, 'oprit' => $oprit, 'public' => !$dinCont]);
    raspunde(200, ['ok' => true, 'numar' => $numar, 'primit' => data_iso($acum), 'oprit' => $oprit], $dupa);
}

eroare(404, 'necunoscut', 'Nu există așa ceva.');
