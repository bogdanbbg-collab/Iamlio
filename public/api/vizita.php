<?php
// Vizitele site-ului, pentru panoul de administrare: doar totaluri pe zi.
// POST ?pagina=acasa|povesti|… (PAGINI) → numără o afișare; un vizitator e numărat o singură dată pe zi.
//   &de=<site>   vizitatorul a venit din altă parte: doar numele site-ului („google.com”; gol = direct)
//   &atinge=1    ecran cu atingere (altfel un iPad ar părea calculator)
//
// Confidențialitate: fără cookie-uri pentru vizitatori și fără adrese IP salvate. Ca un vizitator să fie numărat
// o dată pe zi, se păstrează până la sfârșitul zilei doar amprente HMAC (vezi comun.php), apoi se șterg.
// Vizitele administratorului și ale roboților care se prezintă nu se numără.
require __DIR__ . '/masuratori.php';
require __DIR__ . '/paza.php';

const MAX_PER_VISITOR_DAY = 300;

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    send_json(405, ['error' => 'metodă nepermisă']);
}
refuse_other_sites();
if (e_robot() || e_administrator()) {
    send_json(200, ['numarat' => false]);
}

$page = isset($_GET['pagina']) && in_array($_GET['pagina'], PAGINI, true) ? $_GET['pagina'] : 'altele';
$seen = count_mark('vizita', MAX_PER_VISITOR_DAY); // 0: prea multe rețele azi, se numără doar afișarea
if ($seen > MAX_PER_VISITOR_DAY) {
    send_json(200, ['numarat' => false]);
}
$lock = lock_resource('vizite');
$file = data_path('vizite.json');
$stored = load_data('vizite');
$today = date('Y-m-d');
$days = isset($stored['zile']) && is_array($stored['zile']) ? $stored['zile'] : [];
$day = isset($days[$today]) && is_array($days[$today]) ? $days[$today] : ['vizitatori' => 0, 'afisari' => []];
if ($seen === 1) {
    $day['vizitatori'] = (int) $day['vizitatori'] + 1;
}
$day['afisari'][$page] = (isset($day['afisari'][$page]) ? (int) $day['afisari'][$page] : 0) + 1;
$days[$today] = $day;
list($days, $months) = luni_din_zile($days, isset($stored['luni']) && is_array($stored['luni']) ? $stored['luni'] : []);

if (!write_json_atomic($file, ['zile' => (object) $days, 'luni' => (object) $months, 'azi' => $today])) {
    send_json(500, ['error' => 'vizita nu a putut fi salvată']);
}
backup_data('vizite', ['zile' => (object) $days, 'luni' => (object) $months]);
fclose($lock);
$more = ['o' => [date('G') => 1]];
if ($seen === 1) {
    $more['d'][dispozitiv_vizita(text_param($_GET, 'atinge') === '1')] = 1;
}
if (isset($_GET['de'])) {
    list($kind, $where) = sursa_vizitei(text_param($_GET, 'de'));
    $more['i'][$kind] = 1;
    if ($where !== '') {
        $more['t'][$where] = 1;
    }
}
noteaza_masuratori($more);
if (($stored['azi'] ?? '') !== $today) {
    clean_old_data();
}
if (is_file(DATA_DIR . '/abonament-pornit')) { // conturile pornite: mailurile și curățenia, după ce răspunsul a plecat
    require __DIR__ . '/intretinere.php';
    raspunde(200, ['numarat' => true], 'intretinere');
}
send_json(200, ['numarat' => true]);
