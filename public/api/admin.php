<?php
// Panoul de administrare (/admin/). Contractul: planificare/admin/SPEC.md; intrarea și sesiunile: paza.php.
//
// GET ?f=stare                 → în ce stare e intrarea: neconfigurat | intrare | legare | gata (singurul răspuns fără sesiune)
// GET                          → datele de bază: poveștile, citirile, părerile, vizitele, erorile, conturile, starea serverului
// GET ?f=perioada&zile=1|7|8|30|90|365 → cifrele perioadei și ale celei dinainte (admin-cifre.php)
// GET ?f=activitati            → numele jocurilor (pe niveluri) și ale lecțiilor
// GET ?f=useri | securitate | csv&ce=…&zile=…
// POST ?f=intrare | legare | iesire | <acțiune>, cu JSON; vezi actiuni() mai jos
require __DIR__ . '/paza.php';
require __DIR__ . '/admin-cifre.php';
require __DIR__ . '/admin-conturi.php';
require __DIR__ . '/admin-useri.php';

const ACTIUNI_GRAVE = ['telefon-nou', 'coduri-noi', 'retragere-returneaza', 'retragere-inchide', 'user-sterge']; // cer din nou parola și un cod

const ACTIUNI = ['sterge-erori', 'inchide-celelalte', 'telefon-nou', 'coduri-noi', 'user-cauta', 'user-confirmare', 'user-parola', 'user-iesire', 'user-sterge',
    'proba-intra', 'proba-iesi', 'stripe-pregateste', 'mail-proba', 'retragere-returneaza', 'retragere-inchide', 'retragere-arata'];

header('X-Robots-Tag: noindex, nofollow');
ini_set('display_errors', '0');

$metoda = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$functie = text_param($_GET, 'f');

if ($metoda === 'GET') {
    if ($functie === 'stare') {
        send_json(200, stare_intrare());
    }
    $sesiune = cere_panou();
    switch ($functie) {
        case '':
            send_json(200, date_de_baza());
        case 'perioada':
            send_json(200, cifre_perioada((int) text_param($_GET, 'zile')));
        case 'activitati':
            send_json(200, nume_activitati());
        case 'useri':
            send_json(200, cifre_useri());
        case 'securitate':
            send_json(200, stare_securitate($sesiune));
        case 'csv':
            trimite_csv(text_param($_GET, 'ce'), (int) text_param($_GET, 'zile'));
    }
    send_json(404, ['error' => 'Nu există așa ceva.']);
}
if ($metoda !== 'POST') {
    header('Allow: GET, POST');
    send_json(405, ['error' => 'Metodă nepermisă.']);
}
$date = corp_panou();
if (lipsuri_panou()) {
    send_json(401, ['error' => 'Autentificare necesară.']);
}
if ($functie === 'intrare') {
    intrare($date);
}
if ($functie === 'legare') {
    leaga_telefonul($date);
}
$sesiune = cere_panou();
cere_semn($sesiune);
if ($functie === 'iesire') {
    inchide_sesiunea();
    jurnal_panou('iesire');
    send_json(200, ['ok' => true]);
}
if (!are_voie($sesiune, $functie)) {
    send_json(403, ['error' => 'Nu ai voie.']);
}
actiuni($functie, $date, $sesiune);
send_json(404, ['error' => 'Nu există așa ceva.']);

// ---------- intrarea ----------

function stare_intrare()
{
    $lipsa = lipsuri_panou();
    if ($lipsa) {
        return ['stare' => 'neconfigurat', 'lipsa' => $lipsa];
    }
    if ($s = sesiune_panou()) {
        return ['stare' => 'gata', 'semn' => $s['semn'], 'pana_la' => (int) $s['expira'], 'nefolosit' => PANOU_NEFOLOSIT];
    }
    if ($s = sesiune_panou('legare')) {
        return ['stare' => 'legare', 'semn' => $s['semn'], 'cheie' => $s['secret'] ?? ''];
    }
    return ['stare' => 'intrare']; // dacă telefonul e legat sau nu, nu e treaba unui străin
}

// Parola și al doilea cod vin împreună, iar o greșeală primește același răspuns oriunde ar fi: nimeni nu află că a nimerit parola.
// Cu telefonul legat, al doilea cod e cel de pe telefon (sau unul de rezervă); înainte de legare, codul de activare.
function intrare($date)
{
    $cod = camp_panou($date, 'cod', 200);
    $legat = telefon_legat();
    $gata = numara_incercarea($legat && rezerva_stiuta($cod));
    $parola = amprenta_buna(camp_panou($date, 'parola'), paza_config());
    $activare = activare_buna($cod); // calculat mereu: nici durata răspunsului nu spune dacă telefonul e legat
    $fel = $legat ? pas2_bun($cod, $parola) : ($activare ? 'activare' : '');
    $buna = $parola && $fel !== '';
    $gata($buna);
    if (!$buna) {
        noteaza_greseala();
        raspunde(401, ['error' => 'Parola sau codul nu se potrivesc.'], 'fa_treburile');
    }
    if (!$legat) {
        pune_secretul(deschide_sesiunea('legare'), secret_totp());
        jurnal_panou('activare');
        send_json(200, stare_intrare());
    }
    intra_de_tot($fel === 'rezerva' ? 'intrare-cu-rezerva' : 'intrare');
    raspunde(200, stare_intrare(), 'fa_treburile');
}

function intra_de_tot($fapt)
{
    $stiut = dispozitiv_panou() !== '';
    $cod = $stiut ? cod_din_cookie(nume_cookie_panou(true)) : bin2hex(random_bytes(32));
    deschide_sesiunea('complet', hash('sha256', $cod));
    pune_cookie_panou(nume_cookie_panou(true), $cod, time() + DISPOZITIV_ZILE * 86400);
    jurnal_panou($fapt, $stiut ? '' : 'dispozitiv nou');
    if (!$stiut) {
        dupa_raspuns(function () { avertizeaza('dispozitiv', browser_family()); });
    }
}

function fa_treburile()
{
    foreach (dupa_raspuns() as $treaba) {
        $treaba();
    }
}

function pune_secretul($s, $secret)
{
    schimba_sesiunile(function ($date) use ($s, $secret) {
        $date['sesiuni'][$s['amprenta']]['secret'] = $secret;
        return $date;
    });
}

// A doua jumătate a primei intrări (sau un telefon nou, din Setări): codul de pe telefon dovedește că a fost scanat.
function leaga_telefonul($date)
{
    $s = sesiune_panou('legare') ?: sesiune_panou();
    if (!$s || empty($s['secret'])) {
        send_json(401, ['error' => 'Autentificare necesară.']);
    }
    cere_semn($s);
    $gata = numara_incercarea(false, true);
    $pas = pas_totp($s['secret'], cod_curat(camp_panou($date, 'cod', 40)), 0);
    $gata($pas > 0);
    if (!$pas) {
        raspunde(400, ['error' => 'Codul nu se potrivește. Verifică dacă ora telefonului e pusă automat, apoi scrie codul de acum.'], 'fa_treburile');
    }
    $lacat = lock_resource('admin-pas2');
    if ($s['fel'] === 'legare' && telefon_legat()) { // l-a legat altcineva între timp, cu aceleași secrete
        send_json(409, ['error' => 'Telefonul a fost deja legat. Intră cu parola și codul de pe el.']);
    }
    $coduri = coduri_noi();
    scrie_pas2(['secret' => $s['secret'], 'legat' => time(), 'activare' => paza_config()['activare']['id'], 'ultimul' => $pas,
        'coduri' => array_map('amprenta_rezerva', $coduri)]);
    fclose($lacat);
    schimba_sesiunile(function ($d) { // ce era deschis cu telefonul vechi se închide
        $d['sesiuni'] = [];
        $d['dispozitive'] = [];
        return $d;
    });
    uita_totalul();
    intra_de_tot('telefon-legat');
    raspunde(200, ['coduri' => $coduri] + stare_intrare(), 'fa_treburile');
}

// ---------- ce poate face administratorul ----------

function actiuni($ce, $date, $sesiune)
{
    if (!in_array($ce, ACTIUNI, true)) {
        return;
    }
    fapta_panou($ce);
    if (in_array($ce, ACTIUNI_GRAVE, true)) {
        cere_din_nou($date);
    }
    switch ($ce) {
        case 'sterge-erori':
            $lacat = lock_resource('erori');
            write_json_atomic(data_path('erori.json'), ['grupuri' => (object) [], 'zi' => date('Y-m-d'), 'azi' => 0]);
            fclose($lacat);
            send_json(200, ['mesaj' => 'Lista de erori e goală.']);
        case 'inchide-celelalte':
            schimba_sesiunile(function ($d) use ($sesiune) {
                $d['sesiuni'] = array_intersect_key($d['sesiuni'], [$sesiune['amprenta'] => 1]);
                return $d;
            });
            send_json(200, ['mesaj' => 'Celelalte sesiuni s-au închis.']);
        case 'telefon-nou':
            $secret = secret_totp();
            pune_secretul($sesiune, $secret);
            send_json(200, ['cheie' => $secret]);
        case 'coduri-noi':
            $lacat = lock_resource('admin-pas2');
            $coduri = coduri_noi();
            scrie_pas2(['coduri' => array_map('amprenta_rezerva', $coduri)] + pas2());
            fclose($lacat);
            send_json(200, ['coduri' => $coduri]);
    }
    admin_useri($ce, $date);
    admin_conturi($ce, $date);
}

function stare_securitate($sesiune)
{
    $sesiuni = [];
    foreach (sesiuni_panou()['sesiuni'] as $amprenta => $s) {
        if (sesiune_valabila($s, time()) && $s['fel'] === 'complet') {
            $sesiuni[] = ['browser' => $s['browser'], 'creat' => (int) $s['creat'], 'vazut' => (int) $s['vazut'], 'aceasta' => $amprenta === $sesiune['amprenta']];
        }
    }
    $p = pas2();
    return ['sesiuni' => $sesiuni, 'telefon_legat' => (int) ($p['legat'] ?? 0), 'coduri_ramase' => count($p['coduri'] ?? []),
        'mail' => !empty(paza_config()['email']), 'jurnal' => citeste_jurnalul(), 'greseli' => citeste_greselile()];
}

// ---------- datele de bază ----------

function date_de_baza()
{
    $citiri = read_json_file(data_path('citiri.json'));
    $erori = read_json_file(data_path('erori.json'));
    $pareri = read_json_file(data_path('pareri.json'));
    $copii = glob(data_path('copii') . '/citiri-*.json') ?: [];
    $lista = function ($date, $nume) { return isset($date[$nume]) && is_array($date[$nume]) ? $date[$nume] : []; };
    return [
        'acum' => date('c'),
        'azi' => date('Y-m-d'),
        // scris la publicare de scripts/stories.py: poveștile, versiunea publicată, consumul, disponibilitatea
        'site' => (object) read_json_file(data_path('admin-info.json')),
        'citiri' => ['totaluri' => (object) $lista($citiri, 'citiri')],
        // „Ți-a plăcut povestea?”: pe poveste, câte voturi 1 (😐), 2 (🙂), 3 (😍)
        'pareri' => (object) $lista($pareri, 'totaluri'),
        // conturile și abonamentul: numai totaluri, fără adrese de mail întregi
        'conturi' => stare_conturi(),
        'erori' => array_values(array_map(function ($g) { unset($g['amprente']); return $g; }, $lista($erori, 'grupuri'))),
        // intrări greșite în ultimele 24 de ore
        'greseli_panou' => array_sum(array_column(array_filter(citeste_greselile(), function ($g) { return time() - $g['t'] < 86400; }), 'n')),
        'server' => ['php' => PHP_VERSION, 'ultima_copie' => $copii ? date('c', max(array_map('filemtime', $copii))) : null, 'copii' => count($copii)],
    ];
}
