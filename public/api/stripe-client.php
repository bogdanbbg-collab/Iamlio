<?php
// Stripe prin cURL, fără biblioteci. Fișierul nu răspunde singur la nimic.
// Regula de aur: starea unui abonament vine numai din citirea lui de pe serverul Stripe (sincronizeaza), niciodată din
// ce spune browserul sau din conținutul unui eveniment.
require_once __DIR__ . '/conturi.php';
require_once __DIR__ . '/mailuri.php';

const STRIPE_VERSIUNE = '2026-12-16.endive'; // versiunea API-ului pentru care e scris codul; se schimbă doar aici, după teste
const STRIPE_PRET = 'iamlio_lunar';          // lookup_key
const STRIPE_PRODUS = 'iamlio_abonament';
const STRIPE_EVENIMENTE = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated',
    'customer.subscription.deleted', 'customer.subscription.trial_will_end', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded',
    'charge.dispute.created', 'charge.dispute.closed'];
const STRIPE_PAUZA = 20; // secunde fără nicio cerere, după una la care Stripe nu a răspuns

// De ce nu se poate lua bani acum ('' = se poate). O cheie adevărată în probă ar lua bani adevărați; una de test, după
// pornire, ar da abonamente pe gratis.
function problema_stripe()
{
    $cheie = secret('STRIPE_SECRET_KEY');
    if ($cheie === '') {
        return 'Lipsește secretul STRIPE_SECRET_KEY.';
    }
    if (!preg_match('/^(sk|rk)_(test|live)_/', $cheie, $m)) {
        return 'STRIPE_SECRET_KEY nu arată ca o cheie secretă Stripe (sk_test_… sau sk_live_…).';
    }
    if (mod_abonament() === 'proba' && $m[2] === 'live') {
        return 'În probă e voie doar cu o cheie de test (sk_test_…); cea pusă e adevărată (live).';
    }
    if (mod_abonament() === 'pornit' && $m[2] === 'test') {
        return 'Site-ul e pornit pentru toată lumea, dar cheia Stripe e de test: nu s-ar încasa nimic.';
    }
    return '';
}

// Plata pornește doar dacă Stripe ne poate anunța: altfel cineva ar plăti fără să i se deschidă nimic.
function cere_plati_pregatite()
{
    cere_stripe_bun();
    $webhook = json_decode(setare('stripe_webhook_' . mod_live()), true);
    if (!is_array($webhook) || ($webhook['secret'] ?? '') === '') {
        record_error('server', 'Stripe: nu e pregătit webhook-ul; apasă „Pregătește Stripe” în panoul de administrare', 'stripe-client.php', 0);
        eroare(503, 'stripe-nepregatit', 'Accesul complet nu se poate porni acum. Partea gratuită merge ca de obicei.');
    }
}

// Stripe căzut sau lent: câteva secunde nimeni nu-l mai întreabă, ca toate procesele PHP să nu stea după el.
function stripe_in_pauza($pune = false)
{
    $semn = data_path('stripe-pauza.txt');
    if ($pune) {
        @touch($semn);
    }
    clearstatcache(true, $semn);
    return is_file($semn) && time() - filemtime($semn) < STRIPE_PAUZA;
}

// Cererile făcute doar ca să arătăm o pagină nu așteaptă mult și nu se repetă.
function stripe_rapid($pune = false)
{
    static $rapid = false;
    return $rapid = $rapid || $pune;
}

function cere_stripe_bun()
{
    if (problema_stripe() !== '') {
        eroare(503, 'stripe-nepregatit', 'Accesul complet nu se poate porni acum. Partea gratuită merge ca de obicei.');
    }
}

// O cerere către Stripe. Întoarce răspunsul ca listă; aruncă EroareStripe (doar codul erorii, fără chei sau date).
function stripe($metoda, $cale, $campuri = [], $idempotenta = '')
{
    if (array_key_exists('customer', $campuri) && id_stripe($campuri['customer']) === '') {
        throw new EroareStripe('client lipsa', 0); // fără client, listele Stripe ar fi ale tuturor clienților
    }
    if (stripe_in_pauza()) {
        throw new EroareStripe('pauza', 0);
    }
    // adresa se poate schimba numai din fișierul de secrete (testele au un Stripe fals), niciodată din cerere
    $baza = secret('STRIPE_API') !== '' ? secret('STRIPE_API') : 'https://api.stripe.com';
    $text = http_build_query($campuri, '', '&', PHP_QUERY_RFC3986);
    $antete = ['Authorization: Bearer ' . secret('STRIPE_SECRET_KEY'), 'Stripe-Version: ' . STRIPE_VERSIUNE];
    if ($idempotenta !== '' && $metoda === 'POST') {
        $antete[] = 'Idempotency-Key: ' . $idempotenta;
    }
    for ($incercare = 1; ; $incercare++) {
        $curl = curl_init($baza . '/v1/' . $cale . ($metoda !== 'POST' && $text !== '' ? '?' . $text : ''));
        $optiuni = [CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $metoda, CURLOPT_HTTPHEADER => $antete,
            CURLOPT_CONNECTTIMEOUT => stripe_rapid() ? 2 : 4, CURLOPT_TIMEOUT => stripe_rapid() ? 4 : 12, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2];
        if ($metoda === 'POST') {
            $optiuni[CURLOPT_POSTFIELDS] = $text;
        }
        curl_setopt_array($curl, $optiuni);
        $raspuns = curl_exec($curl);
        $http = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
        unset($curl);
        $trecator = $raspuns === false || $http === 409 || $http === 429 || $http >= 500;
        // se repetă doar ce nu poate face același lucru de două ori
        if ($trecator && $incercare < 2 && !stripe_rapid() && ($metoda !== 'POST' || $idempotenta !== '')) {
            usleep(400000);
            continue;
        }
        break;
    }
    if ($raspuns === false || $http >= 500) {
        stripe_in_pauza(true);
    }
    $date = $raspuns === false ? null : json_decode((string) $raspuns, true);
    if ($http < 200 || $http >= 300 || !is_array($date)) {
        $eroare = is_array($date) && is_array($date['error'] ?? null) ? $date['error'] : [];
        $cod = $eroare['code'] ?? ($eroare['type'] ?? ($http ? 'http ' . $http : 'fara raspuns'));
        throw new EroareStripe(preg_replace('/[^\w .-]/', '', (string) $cod), $http);
    }
    return $date;
}

function id_stripe($valoare)
{
    $id = is_array($valoare) ? ($valoare['id'] ?? '') : $valoare;
    return is_string($id) && preg_match('/^[A-Za-z0-9_]{3,80}$/', $id) ? $id : '';
}

// Două citiri ale aceluiași cont nu se pot încăleca: altfel cea mai veche s-ar putea scrie ultima.
// Nu se așteaptă la nesfârșit după altă cerere a aceluiași cont.
function lacat_stripe($utilizator, $asteapta = 8)
{
    $pana = microtime(true) + $asteapta;
    while (!($lacat = lock_resource('stripe-' . substr(hash('sha256', $utilizator), 0, 2), false))) {
        if (microtime(true) >= $pana) {
            throw new EroareStripe('ocupat', 0);
        }
        usleep(50000);
    }
    return $lacat;
}

// ---------- citirea abonamentelor ----------

function timp_sau_null($valoare)
{
    return is_int($valoare) && $valoare > 0 ? $valoare : null;
}

// Un abonament din Stripe → rândul din `abonamente`. Perioada stă pe articol (items.data[0]); anularea la sfârșit vine fie
// ca `cancel_at_period_end`, fie ca dată (`cancel_at`), după cum a fost făcută din cont sau din portalul Stripe.
function rand_abonament($s, $utilizator)
{
    $articol = $s['items']['data'][0] ?? [];
    $sfarsit = timp_sau_null($articol['current_period_end'] ?? null);
    $anulat = !empty($s['cancel_at_period_end']) || timp_sau_null($s['cancel_at'] ?? null) !== null;
    if (timp_sau_null($s['cancel_at'] ?? null) !== null) {
        $sfarsit = $s['cancel_at'];
    }
    if (timp_sau_null($s['ended_at'] ?? null) !== null) {
        $sfarsit = $s['ended_at'];
    }
    return ['stripe_abonament' => id_stripe($s['id'] ?? ''), 'utilizator' => $utilizator, 'live' => empty($s['livemode']) ? 0 : 1,
        'stare' => substr((string) ($s['status'] ?? ''), 0, 30), 'creat' => (int) ($s['created'] ?? 0),
        'perioada_inceput' => timp_sau_null($articol['current_period_start'] ?? null), 'perioada_sfarsit' => $sfarsit,
        'proba_sfarsit' => timp_sau_null($s['trial_end'] ?? null), 'anulat_la_sfarsit' => $anulat ? 1 : 0, 'actualizat' => time()];
}

// Citește din Stripe toate abonamentele clientului și le scrie la noi. Se cheamă cu lacat_stripe luat.
function sincronizeaza($utilizator)
{
    if (id_stripe($utilizator['stripe_client']) === '') {
        throw new EroareStripe('client lipsa', 0);
    }
    $lista = stripe('GET', 'subscriptions', ['customer' => $utilizator['stripe_client'], 'status' => 'all', 'limit' => 100]);
    $vii = 0;
    foreach (array_reverse($lista['data'] ?? []) as $s) {
        if (id_stripe($s['id'] ?? '') === '') {
            continue;
        }
        $nou = rand_abonament($s, $utilizator['id']);
        $vii += in_array($nou['stare'], ['trialing', 'active', 'past_due'], true) ? 1 : 0;
        tranzactie(function () use ($nou, $s, $utilizator) {
            $vechi = un_rand('SELECT * FROM abonamente WHERE stripe_abonament = ?', [$nou['stripe_abonament']]);
            if ($vechi) {
                $coloane = array_diff(array_keys($nou), ['stripe_abonament']);
                interogare('UPDATE abonamente SET ' . implode(' = ?, ', $coloane) . ' = ? WHERE stripe_abonament = ?',
                    array_merge(array_values(array_diff_key($nou, ['stripe_abonament' => 0])), [$nou['stripe_abonament']]));
            } else {
                adauga('abonamente', $nou);
            }
            if (timp_sau_null($s['trial_start'] ?? null) !== null) {
                interogare('UPDATE utilizatori SET proba_folosita = ? WHERE id = ? AND proba_folosita IS NULL', [$s['trial_start'], $utilizator['id']]);
                if (!$vechi) {
                    noteaza_proba($utilizator['email'], $s['trial_start']);
                }
            }
            anunta_schimbarea($utilizator, $vechi, $nou, $s);
        });
    }
    interogare('UPDATE utilizatori SET stripe_citit = ? WHERE id = ?', [time(), $utilizator['id']]);
    if ($vii > 1) {
        record_error('server', 'Stripe: un client are două abonamente active; verifică în panoul Stripe clientul ' . $utilizator['stripe_client'],
            'stripe-client.php', 0);
    }
}

// Mailurile de serviciu, din diferența dintre ce știam și ce spune Stripe acum: același eveniment primit de două ori nu
// trimite două mailuri.
function anunta_schimbarea($utilizator, $vechi, $nou, $s)
{
    $inainte = $vechi ? $vechi['stare'] : '';
    $sfarsit = ['pana_la' => $nou['perioada_sfarsit'], 'prima_plata' => $nou['proba_sfarsit']];
    // confirmarea contractului: ce scrie în ea vine din abonamentul adevărat
    $pret = $s['items']['data'][0]['price'] ?? [];
    $contract = $sfarsit + ['card' => !empty($s['default_payment_method']), 'plata' => $nou['perioada_inceput'], 'retragere_pana' => termen_retragere($nou),
        'versiune' => (string) ($s['metadata']['versiune_termeni'] ?? $utilizator['acord_versiune']),
        'suma' => is_int($pret['unit_amount'] ?? null) && ($pret['currency'] ?? '') === 'ron' ? $pret['unit_amount'] : null];
    if ($nou['stare'] === 'trialing' && $inainte === '') {
        pune_mail($utilizator['email'], 'proba-a-inceput', $contract, $utilizator['id']);
    }
    if ($nou['stare'] === 'active' && !in_array($inainte, ['active', 'past_due'], true)) {
        pune_mail($utilizator['email'], 'abonament-activ', $contract, $utilizator['id']);
    }
    if ($nou['stare'] === 'past_due' && $inainte !== 'past_due') {
        pune_mail($utilizator['email'], 'plata-esuata', ['pana_la' => (int) $nou['perioada_inceput'] + RAGAZ_PLATA], $utilizator['id']);
    }
    $oprit = $nou['anulat_la_sfarsit'] === 1 || $nou['stare'] === 'canceled';
    $eraOprit = $vechi && ((int) $vechi['anulat_la_sfarsit'] === 1 || $vechi['stare'] === 'canceled');
    if ($oprit && !$eraOprit && $inainte !== '') {
        pune_mail($utilizator['email'], 'anulare', $sfarsit, $utilizator['id']);
    }
}

function utilizator_dupa_id($id)
{
    return un_rand('SELECT * FROM utilizatori WHERE id = ? AND sters IS NULL', [$id]);
}

// Sincronizare sub blocare, cu datele contului recitite după ce blocarea e a noastră.
function sincronizeaza_sigur($id, $asteapta = 8)
{
    $lacat = lacat_stripe($id, $asteapta);
    try {
        $utilizator = utilizator_dupa_id($id);
        if ($utilizator && $utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live()) {
            sincronizeaza($utilizator);
        }
    } finally {
        fclose($lacat);
    }
}

// ---------- oprirea ----------

// Oprește imediat un abonament. Unul care nu mai există la Stripe e deja oprit.
function opreste_acum($abonament)
{
    try {
        stripe('DELETE', 'subscriptions/' . $abonament);
    } catch (EroareStripe $e) {
        if ($e->http !== 404) {
            throw $e;
        }
    }
}

// Nu se mai reînnoiește; ce s-a plătit rămâne deschis până la capăt. O lună neplătită se oprește de tot, ca banca să nu mai fie
// întrebată.
function anuleaza_reinnoirea($a)
{
    if (in_array($a['stare'], ['trialing', 'active'], true)) {
        if ((int) $a['anulat_la_sfarsit'] !== 1) {
            stripe('POST', 'subscriptions/' . $a['stripe_abonament'], ['cancel_at_period_end' => 'true']);
        }
    } else {
        opreste_acum($a['stripe_abonament']);
    }
}

// La o retragere pleacă mailul ei, nu și cel de anulare: rândul nostru se închide înainte de următoarea citire din Stripe.
function opreste_retras($abonament)
{
    opreste_acum($abonament);
    interogare("UPDATE abonamente SET stare = 'canceled', anulat_la_sfarsit = 1, perioada_sfarsit = ?, actualizat = ? WHERE stripe_abonament = ?",
        [time(), time(), $abonament]);
}

// Cererea de retragere, scrisă înainte de orice altceva: data și ora ei contează, chiar dacă Stripe nu răspunde acum.
function scrie_retragerea($utilizator, $nume, $email, $abonamente, $din_cont)
{
    $r = ['id' => strtoupper(bin2hex(random_bytes(4))), 'utilizator' => $utilizator ? $utilizator['id'] : null, 'nume' => $nume, 'email' => $email,
        'live' => mod_live(), 'abonamente' => iduri_abonamente($abonamente), 'din_cont' => $din_cont ? 1 : 0, 'creat' => time(), 'stare' => 'noua'];
    adauga('retrageri', $r);
    anunta_retragerea($r);
    return $r;
}

function iduri_abonamente($abonamente)
{
    return $abonamente ? implode(',', array_column($abonamente, 'stripe_abonament')) : null;
}

// Oprește pe loc tot ce are contul. Se cheamă cu lacat_stripe luat; dacă Stripe nu răspunde, cererea rămâne în panou.
function opreste_pentru_retragere($utilizator, $numar)
{
    inchide_platile($utilizator);
    sincronizeaza($utilizator);
    $vii = abonamente_vii($utilizator['id']);
    if ($vii) {
        interogare('UPDATE retrageri SET abonamente = ? WHERE id = ?', [iduri_abonamente($vii), $numar]);
    }
    foreach ($vii as $a) {
        opreste_retras($a['stripe_abonament']);
    }
}

// Toate abonamentele care ar mai putea lua bani. De obicei unul; două doar dacă s-au plătit două pagini în aceeași clipă.
function abonamente_vii($id)
{
    return array_values(array_filter(abonamente_utilizator($id), function ($a) { return se_poate_opri($a['stare']); }));
}

function se_poate_opri($stare)
{
    return in_array($stare, ['trialing', 'active', 'past_due', 'unpaid', 'paused', 'incomplete'], true);
}

// Închide toate paginile de plată rămase deschise (alte file, alte dispozitive). Una care între timp s-a plătit nu se mai
// poate închide, dar abonamentul ei apare la următoarea citire: de aceea se cheamă mereu înainte de sincronizeaza().
function inchide_platile($utilizator)
{
    $deschise = stripe('GET', 'checkout/sessions', ['customer' => $utilizator['stripe_client'], 'status' => 'open', 'limit' => 100]);
    foreach ($deschise['data'] ?? [] as $plata) {
        $id = id_stripe($plata['id'] ?? '');
        if ($id === '') {
            continue;
        }
        try {
            stripe('POST', 'checkout/sessions/' . $id . '/expire');
        } catch (EroareStripe $e) {
            // plătită sau expirată chiar acum e bine; orice altceva oprește (altfel ar rămâne deschisă)
            if ($e->http !== 400 || (stripe('GET', 'checkout/sessions/' . $id)['status'] ?? 'open') === 'open') {
                throw $e;
            }
        }
    }
}

// ---------- „Pregătește Stripe” (panoul de administrare): se poate apăsa de oricâte ori ----------

function pregateste_stripe()
{
    $facut = [];
    $pret = configuratie()['pret'] ?? [];
    $suma = (int) ($pret['suma'] ?? 0);
    $moneda = (string) ($pret['moneda'] ?? 'ron');
    if ($suma < 200) {
        throw new RuntimeException('prețul lipsește din configurație');
    }

    try {
        stripe('GET', 'products/' . STRIPE_PRODUS);
        stripe('POST', 'products/' . STRIPE_PRODUS, ['active' => 'true', 'name' => 'Iamlio — acces complet, lunar',
            'description' => 'Toate poveștile, jocurile și lecțiile lui Lio.']);
        $facut[] = 'produsul: exista, actualizat';
    } catch (EroareStripe $e) {
        if ($e->http !== 404) {
            throw $e;
        }
        stripe('POST', 'products', ['id' => STRIPE_PRODUS, 'name' => 'Iamlio — acces complet, lunar',
            'description' => 'Toate poveștile, jocurile și lecțiile lui Lio.'], id_nou());
        $facut[] = 'produsul: creat';
    }

    $gasit = pret_stripe();
    if ($gasit && ($gasit['unit_amount'] ?? 0) === $suma && ($gasit['currency'] ?? '') === $moneda
        && ($gasit['recurring']['interval'] ?? '') === 'month' && ($gasit['recurring']['interval_count'] ?? 1) === 1) {
        $facut[] = 'prețul: exista';
    } else {
        // abonamentele deja pornite rămân la prețul lor; cel nou e pentru cine se abonează de acum
        stripe('POST', 'prices', ['product' => STRIPE_PRODUS, 'unit_amount' => $suma, 'currency' => $moneda,
            'recurring' => ['interval' => 'month'], 'lookup_key' => STRIPE_PRET, 'transfer_lookup_key' => 'true'], id_nou());
        $facut[] = $gasit ? 'prețul: schimbat pentru abonamentele noi' : 'prețul: creat';
    }

    $portal = ['name' => 'Iamlio', 'default_return_url' => adresa_site('cont/'), 'metadata' => ['iamlio' => 'portal'],
        'business_profile' => ['privacy_policy_url' => adresa_site('confidentialitate.html'), 'terms_of_service_url' => adresa_site('termeni.html')],
        'features' => [
            'customer_update' => ['enabled' => 'true', 'allowed_updates' => ['name', 'address', 'tax_id']],
            'invoice_history' => ['enabled' => 'true'], 'payment_method_update' => ['enabled' => 'true'],
            'subscription_cancel' => ['enabled' => 'true', 'mode' => 'at_period_end', 'proration_behavior' => 'none']]];
    $id = '';
    foreach (stripe('GET', 'billing_portal/configurations', ['active' => 'true', 'limit' => 100])['data'] ?? [] as $c) {
        if (($c['metadata']['iamlio'] ?? '') === 'portal') {
            $id = id_stripe($c['id'] ?? '');
            break;
        }
    }
    $facut[] = $id !== '' ? 'portalul clienților: exista, actualizat' : 'portalul clienților: creat';
    $raspuns = stripe('POST', 'billing_portal/configurations' . ($id !== '' ? '/' . $id : ''), $portal, $id === '' ? id_nou() : '');
    pune_setare('stripe_portal_' . mod_live(), id_stripe($raspuns['id'] ?? ''));

    $facut[] = pregateste_webhook();
    pune_setare('stripe_pregatit_' . mod_live(), (string) time());
    return $facut;
}

function pret_stripe()
{
    $lista = stripe('GET', 'prices', ['lookup_keys' => [STRIPE_PRET], 'active' => 'true', 'limit' => 1]);
    return $lista['data'][0] ?? null;
}

// Secretul webhook-ului se vede o singură dată, la creare, și rămâne în baza noastră. Dacă nu-l avem, sau dacă webhook-ul are
// altă versiune ori alte evenimente, se face unul nou și abia apoi se șterge cel vechi.
function pregateste_webhook()
{
    $adresa = adresa_site('api/stripe.php');
    $stiut = json_decode(setare('stripe_webhook_' . mod_live()), true) ?: [];
    $vechi = [];
    foreach (stripe('GET', 'webhook_endpoints', ['limit' => 100])['data'] ?? [] as $w) {
        if (($w['url'] ?? '') !== $adresa) {
            continue;
        }
        $evenimente = $w['enabled_events'] ?? [];
        if (($w['id'] ?? '') === ($stiut['id'] ?? null) && ($w['status'] ?? '') === 'enabled' && ($w['api_version'] ?? '') === STRIPE_VERSIUNE
            && !array_diff(STRIPE_EVENIMENTE, $evenimente) && !array_diff($evenimente, STRIPE_EVENIMENTE)) {
            return 'webhook-ul: exista';
        }
        $vechi[] = id_stripe($w['id'] ?? '');
    }
    $nou = stripe('POST', 'webhook_endpoints', ['url' => $adresa, 'enabled_events' => STRIPE_EVENIMENTE,
        'api_version' => STRIPE_VERSIUNE, 'description' => 'Iamlio: abonamente'], id_nou());
    pune_setare('stripe_webhook_' . mod_live(), json_encode(['id' => id_stripe($nou['id'] ?? ''), 'secret' => (string) ($nou['secret'] ?? '')]));
    foreach (array_filter($vechi) as $id) {
        stripe('DELETE', 'webhook_endpoints/' . $id);
    }
    return $vechi ? 'webhook-ul: refăcut' : 'webhook-ul: creat';
}

// ---------- banii înapoi, la o retragere ----------

// Ultima plată adevărată a unui abonament: ['fel', 'id', 'suma' (în bani), 'timp'] sau null dacă nu s-a plătit nimic (era în probă).
function ultima_plata($abonament)
{
    foreach (stripe('GET', 'invoices', ['subscription' => $abonament, 'status' => 'paid', 'limit' => 100])['data'] ?? [] as $factura) {
        if (($factura['amount_paid'] ?? 0) <= 0) {
            continue; // factura de 0 lei a perioadei de probă
        }
        foreach (stripe('GET', 'invoice_payments', ['invoice' => $factura['id'], 'status' => 'paid', 'limit' => 100])['data'] ?? [] as $plata) {
            $fel = $plata['payment']['type'] ?? '';
            $id = id_stripe($plata['payment'][$fel] ?? '');
            if (in_array($fel, ['payment_intent', 'charge'], true) && $id !== '') {
                return ['fel' => $fel, 'id' => $id, 'suma' => (int) ($plata['amount_paid'] ?? $factura['amount_paid']),
                    'timp' => (int) ($factura['status_transitions']['paid_at'] ?? $factura['created'] ?? 0) ?: null];
            }
        }
    }
    return null;
}

// Returnează ultima plată a unui abonament. Întoarce ['suma' => în bani, 0 dacă nu s-a plătit nimic, 'deja' => fusese returnată dinainte].
function returneaza_plata($abonament, $cheie)
{
    $plata = ultima_plata($abonament);
    if (!$plata) {
        return ['suma' => 0, 'deja' => false];
    }
    $deja = false;
    try {
        stripe('POST', 'refunds', [$plata['fel'] => $plata['id'], 'reason' => 'requested_by_customer'], $cheie . '-' . $plata['id']);
    } catch (EroareStripe $e) {
        if ($e->cod !== 'charge_already_refunded') {
            throw $e;
        }
        $deja = true;
    }
    return ['suma' => $plata['suma'], 'deja' => $deja];
}
