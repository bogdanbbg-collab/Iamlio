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
    interogare('UPDATE utilizatori SET stripe_client = ?, stripe_live = ?, stripe_plata = NULL, proba_folosita = ? WHERE id = ?',
        [id_stripe($client['id'] ?? ''), mod_live(), proba_disponibila($utilizator) ? null : $utilizator['proba_folosita'], $utilizator['id']]);
    return utilizator_dupa_id($utilizator['id']);
}

function abonament_viu($utilizator)
{
    foreach (abonamente_utilizator($utilizator['id']) as $a) {
        if (in_array($a['stare'], ['trialing', 'active', 'past_due', 'unpaid', 'paused'], true)) {
            return $a;
        }
    }
    return null;
}

function porneste_plata($utilizator, $cerere)
{
    $utilizator = client_stripe($utilizator);
    try {
        sincronizeaza($utilizator); // un abonament făcut acum un minut în altă filă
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
    inchide_plata($utilizator);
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
    // aceeași cerere repetată după un răspuns pierdut dă aceeași pagină de plată; după una închisă (stripe_plata), alta nouă
    $cheie = 'plata-' . hash('sha256', json_encode($campuri) . '|' . (string) $utilizator['stripe_plata'] . '|' . intdiv(time(), 600));
    $plata = stripe('POST', 'checkout/sessions', $campuri, $cheie);
    $adresa = (string) ($plata['url'] ?? '');
    interogare('UPDATE utilizatori SET stripe_plata = ? WHERE id = ?', [json_encode(['id' => id_stripe($plata['id'] ?? ''), 'creat' => time()]), $utilizator['id']]);
    return $adresa;
}

// Anularea la sfârșitul perioadei sau răzgândirea. Starea nouă se citește din Stripe, nu se presupune.
function schimba_reinnoirea($utilizator, $anuleaza)
{
    $a = abonament_viu($utilizator);
    if (!$a) {
        eroare(409, 'fara-abonament', 'Nu ai un abonament pornit.');
    }
    $s = stripe('GET', 'subscriptions/' . $a['stripe_abonament']);
    if ($anuleaza && in_array($s['status'] ?? '', ['past_due', 'unpaid', 'paused'], true)) {
        opreste_acum($a['stripe_abonament']); // o lună neplătită: se oprește de tot, ca banca să nu mai fie întrebată
    } elseif ($anuleaza) {
        stripe('POST', 'subscriptions/' . $a['stripe_abonament'], ['cancel_at_period_end' => 'true']);
    } elseif (timp_sau_null($s['cancel_at'] ?? null) !== null && empty($s['cancel_at_period_end'])) {
        stripe('POST', 'subscriptions/' . $a['stripe_abonament'], ['cancel_at' => '']);
    } else {
        stripe('POST', 'subscriptions/' . $a['stripe_abonament'], ['cancel_at_period_end' => 'false']);
    }
    sincronizeaza($utilizator);
}

switch ($functie) {
    case 'porneste':
        $date = cerere_json();
        $utilizator = cere_cont();
        if ($utilizator['email_confirmat'] === null) {
            eroare(403, 'neconfirmat', 'Mai întâi confirmă adresa de mail.');
        }
        cere_stripe_bun();
        limita_sau_429('plata', $utilizator['id'], 20, 3600);
        $lacat = lacat_stripe($utilizator['id']);
        $adresa = porneste_plata(utilizator_dupa_id($utilizator['id']), $date);
        fclose($lacat);
        raspunde(200, ['adresa' => $adresa]);

    case 'portal':
        cerere_json();
        $utilizator = cere_cont();
        cere_stripe_bun();
        limita_sau_429('portal', $utilizator['id'], 30, 3600);
        if ($utilizator['stripe_client'] === null || (int) $utilizator['stripe_live'] !== mod_live()) {
            eroare(409, 'fara-abonament', 'Nu ai încă un abonament.');
        }
        $campuri = ['customer' => $utilizator['stripe_client'], 'return_url' => adresa_site('cont/'), 'locale' => 'ro'];
        if (setare('stripe_portal_' . mod_live()) !== '') {
            $campuri['configuration'] = setare('stripe_portal_' . mod_live());
        }
        raspunde(200, ['adresa' => (string) (stripe('POST', 'billing_portal/sessions', $campuri)['url'] ?? '')]);

    case 'anuleaza':
    case 'reia':
        cerere_json();
        $utilizator = cere_cont();
        cere_stripe_bun();
        limita_sau_429('anulare', $utilizator['id'], 30, 3600);
        $lacat = lacat_stripe($utilizator['id']);
        schimba_reinnoirea($utilizator, $functie === 'anuleaza');
        fclose($lacat);
        jurnal($utilizator['id'], $functie === 'anuleaza' ? 'abonament-anulat' : 'abonament-reluat');
        raspunde(200, ['ok' => true, 'stare' => stare_cont(utilizator_dupa_id($utilizator['id']))], $dupa);

    case 'retragere':
        $date = cerere_json();
        $retea = network_of((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
        limita_sau_429('retragere', $retea, 10, 3600);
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
        $utilizator = utilizator_curent();
        retragere($utilizator && $utilizator['email'] === $email ? $utilizator : null, $nume, $email, $dupa);
}

// Din cont: abonamentul se oprește pe loc. Fără intrare în cont, cererea se înregistrează, dar nu oprește nimic singură: altfel
// oricine ar putea opri abonamentul altcuiva știindu-i adresa. O rezolvă proprietarul, din panoul de administrare.
function retragere($utilizator, $nume, $email, $dupa)
{
    $acum = time();
    $numar = strtoupper(bin2hex(random_bytes(4)));
    $abonament = null;
    $dinCont = $utilizator !== null;
    if ($dinCont) {
        foreach (abonamente_utilizator($utilizator['id']) as $a) {
            // termenul se socotește de la prima plată (sau de la început, dacă n-a fost probă): varianta mai bună pentru client
            $termen = max((int) $a['creat'], (int) $a['proba_sfarsit']) + RETRAGERE_ZILE * 86400;
            if (se_poate_opri($a['stare']) && $acum <= $termen) {
                $abonament = $a;
                break;
            }
        }
        if (!$abonament) {
            $viu = abonament_viu($utilizator);
            eroare(409, $viu ? 'termen-depasit' : 'fara-abonament', $viu
                ? 'Au trecut cele 14 zile de retragere. Poți anula abonamentul oricând din pagina contului și îl folosești până la sfârșitul perioadei plătite.'
                : 'Nu ai un abonament din care să te retragi.');
        }
        cere_stripe_bun();
    } else {
        $utilizator = un_rand('SELECT * FROM utilizatori WHERE email = ? AND email_confirmat IS NOT NULL', [$email]);
        $viu = $utilizator ? abonament_viu($utilizator) : null;
        $abonament = $viu ?: null;
    }
    // cererea se scrie întâi: data și ora ei contează, chiar dacă Stripe nu răspunde acum
    adauga('retrageri', ['id' => $numar, 'utilizator' => $utilizator ? $utilizator['id'] : null, 'nume' => $nume,
        'email' => $dinCont ? $utilizator['email'] : $email, 'live' => mod_live(), 'stripe_abonament' => $abonament ? $abonament['stripe_abonament'] : null,
        'din_cont' => $dinCont ? 1 : 0, 'creat' => $acum, 'stare' => 'noua']);
    $oprit = false;
    if ($dinCont) {
        $lacat = lacat_stripe($utilizator['id']);
        try {
            opreste_retras($abonament['stripe_abonament']);
            $oprit = true;
        } catch (EroareStripe $e) {
            noteaza_eroare($e); // rămâne în panou; se oprește de acolo
        }
        fclose($lacat);
        jurnal($utilizator['id'], 'retragere');
    }
    if ($utilizator && sub_limita('mail', $utilizator['email'], 3, 3600)) {
        pune_mail($utilizator['email'], 'retragere', ['timp' => $acum, 'numar' => $numar, 'oprit' => $oprit], $utilizator['id']);
    }
    raspunde(200, ['ok' => true, 'numar' => $numar, 'primit' => data_iso($acum), 'oprit' => $oprit], $dupa);
}

eroare(404, 'necunoscut', 'Nu există așa ceva.');
