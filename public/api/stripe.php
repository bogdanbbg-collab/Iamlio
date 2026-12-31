<?php
// Webhook-ul Stripe. Adresa e publică, deci nimic nu se crede până nu se verifică semnătura (HMAC pe corpul brut).
// Evenimentul spune doar „s-a schimbat ceva la clientul acesta”; starea se citește din nou de pe serverul Stripe. De aceea nu
// contează nici ordinea evenimentelor, nici dacă unul vine de două ori.
require __DIR__ . '/intretinere.php';

const SEMNATURA_TOLERANTA = 300;
const EVENIMENT_MAXIM = 1000000;

porneste_api(false); // Stripe nu are cookie-ul de probă

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    eroare(405, 'metoda', 'Metodă nepermisă.');
}

function semnatura_buna($corp, $antet, $secret)
{
    $timp = '';
    $semnaturi = [];
    foreach (explode(',', $antet) as $parte) {
        $doua = explode('=', trim($parte), 2);
        if ($doua[0] === 't' && isset($doua[1])) {
            $timp = $doua[1];
        } elseif ($doua[0] === 'v1' && isset($doua[1])) {
            $semnaturi[] = $doua[1]; // două, cât timp secretul se schimbă
        }
    }
    if ($secret === '' || !preg_match('/^\d{1,12}$/', $timp) || abs(time() - (int) $timp) > SEMNATURA_TOLERANTA) {
        return false;
    }
    $asteptata = hash_hmac('sha256', $timp . '.' . $corp, $secret);
    $buna = false;
    foreach (array_slice($semnaturi, 0, 10) as $s) {
        $buna = hash_equals($asteptata, $s) || $buna;
    }
    return $buna;
}

$corp = (string) file_get_contents('php://input', false, null, 0, EVENIMENT_MAXIM + 1);
$webhook = json_decode(setare('stripe_webhook_' . mod_live()), true) ?: [];
if (strlen($corp) > EVENIMENT_MAXIM || !semnatura_buna($corp, (string) ($_SERVER['HTTP_STRIPE_SIGNATURE'] ?? ''), (string) ($webhook['secret'] ?? ''))) {
    eroare(400, 'semnatura', 'Semnătură greșită.');
}
$eveniment = json_decode($corp, true);
$id = is_array($eveniment) ? id_stripe($eveniment['id'] ?? '') : '';
$fel = is_array($eveniment) && is_string($eveniment['type'] ?? null) ? $eveniment['type'] : '';
$obiect = is_array($eveniment['data']['object'] ?? null) ? $eveniment['data']['object'] : [];
if ($id === '' || $fel === '') {
    eroare(400, 'date-gresite', 'Eveniment necunoscut.');
}
pune_setare('stripe_webhook_ultim_' . mod_live(), (string) time());
if ((!empty($eveniment['livemode']) ? 1 : 0) !== mod_live() || !in_array($fel, STRIPE_EVENIMENTE, true)) {
    raspunde(200, ['primit' => true, 'folosit' => false]);
}
if (problema_stripe() !== '') {
    eroare(503, 'stripe-nepregatit', 'Cheia Stripe nu e bună.'); // Stripe încearcă din nou mai târziu
}

$vechi = un_rand('SELECT tratat FROM evenimente_stripe WHERE id = ?', [$id]);
if ($vechi && $vechi['tratat'] !== null) {
    raspunde(200, ['primit' => true, 'folosit' => false]);
}
if (!$vechi) {
    try {
        adauga('evenimente_stripe', ['id' => $id, 'fel' => substr($fel, 0, 80), 'primit' => time()]);
    } catch (PDOException $e) {
        if (!e_dublura($e)) {
            throw $e;
        }
    }
}

$client = id_stripe($obiect['customer'] ?? '');
if (strpos($fel, 'charge.dispute.') === 0 && id_stripe($obiect['charge'] ?? '') !== '') { // contestația nu spune clientul, doar plata
    $client = id_stripe(stripe('GET', 'charges/' . id_stripe($obiect['charge']))['customer'] ?? '');
}
$utilizator = $client === '' ? null : un_rand('SELECT id FROM utilizatori WHERE stripe_client = ? AND stripe_live = ?', [$client, mod_live()]);
if ($utilizator) {
    sincronizeaza_sigur($utilizator['id']); // dacă Stripe nu răspunde: 503, iar evenimentul vine din nou
    if ($fel === 'charge.dispute.created') {
        opreste_reinnoirea($utilizator['id']);
    }
    if ($fel === 'customer.subscription.trial_will_end') {
        anunta_sfarsitul_probei($utilizator['id'], id_stripe($obiect['id'] ?? ''));
    }
} elseif ($client !== '' && in_array($obiect['status'] ?? '', ['trialing', 'active'], true) && strpos($fel, 'customer.subscription.') === 0) {
    // de verificat de om: nu oprim singuri abonamente pe care nu le recunoaștem
    record_error('server', 'Stripe: abonament activ fără cont pe site, client ' . $client, 'stripe.php', 0);
}
if (strpos($fel, 'charge.dispute.') === 0) {
    noteaza_contestatia(id_stripe($obiect['id'] ?? ''), $client, $fel === 'charge.dispute.closed');
}
interogare('UPDATE evenimente_stripe SET tratat = ? WHERE id = ?', [time(), $id]);
raspunde(200, ['primit' => true, 'folosit' => (bool) $utilizator], function () { trimite_mailurile(); intretinere(); });

// Vestea că s-a încheiat poate veni prima: „deschisă” nu o mai redeschide.
function noteaza_contestatia($id, $client, $incheiata)
{
    $acum = time();
    if ($id !== '' && !un_rand('SELECT id FROM contestatii WHERE id = ?', [$id])) {
        try {
            adauga('contestatii', ['id' => $id, 'live' => mod_live(), 'client' => $client === '' ? null : $client, 'creat' => $acum, 'verificat' => $acum]);
        } catch (PDOException $e) {
            if (!e_dublura($e)) {
                throw $e;
            }
        }
    }
    if ($incheiata) {
        interogare('UPDATE contestatii SET rezolvat = ? WHERE id = ? AND rezolvat IS NULL', [$acum, $id]);
        uita_clientii_contestatiilor();
    }
}

// O plată contestată la bancă: nu se mai ia nicio lună, dar cea plătită rămâne deschisă până la capăt.
function opreste_reinnoirea($utilizator)
{
    $lacat = lacat_stripe($utilizator);
    $cont = utilizator_dupa_id($utilizator);
    if ($cont) {
        foreach (abonamente_vii($utilizator) as $a) {
            anuleaza_reinnoirea($a);
        }
        sincronizeaza($cont);
    }
    fclose($lacat);
}

// O singură dată pe abonament și doar dacă urmează într-adevăr o plată.
function anunta_sfarsitul_probei($utilizator, $abonament)
{
    $a = un_rand("SELECT a.*, u.email FROM abonamente a JOIN utilizatori u ON u.id = a.utilizator
        WHERE a.stripe_abonament = ? AND a.utilizator = ? AND a.stare = 'trialing' AND a.anulat_la_sfarsit = 0", [$abonament, $utilizator]);
    if ($a && interogare('UPDATE abonamente SET avertizat = 1 WHERE stripe_abonament = ? AND avertizat = 0', [$abonament])->rowCount() === 1) {
        pune_mail($a['email'], 'proba-se-termina', ['prima_plata' => (int) $a['proba_sfarsit']], $utilizator);
    }
}
