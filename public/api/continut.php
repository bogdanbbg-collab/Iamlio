<?php
// Conținutul cu abonament: story.json, jocurile și lecțiile. Aici ajung (prin .htaccess) doar cererile pentru fișierele din
// lista „incuiate” din api/data/abonament.json. Fișierele întregi stau în api/data/continut/, pe care serverul nu îl servește
// direct. Fără .htaccess s-ar vedea și acela: de aceea publicarea verifică întâi că api/data/ e închis.
//
// În `pornit`, un joc sau o lecție fără abonament → fișierul cu partea gratuită (api/data/continut/gratuit/…).
// În `proba`, cine nu are cookie-ul de probă primește totul, ca azi.
require __DIR__ . '/conturi.php';

const FISIER_CONTINUT = '#^(?:stories/[a-z0-9]+(?:-[a-z0-9]+)*/story|assets/(?:jocuri|lectii)/[a-z0-9]+(?:-[a-z0-9]+)*)\.json$#D';

porneste_api(false, false);

if (!in_array($_SERVER['REQUEST_METHOD'] ?? '', ['GET', 'HEAD'], true)) {
    header('Allow: GET, HEAD');
    eroare(405, 'metoda', 'Metodă nepermisă.');
}
$cale = text_param($_GET, 'f');
if (!preg_match(FISIER_CONTINUT, $cale)) {
    eroare(404, 'necunoscut', 'Nu există așa ceva.');
}
$incuiat = in_array($cale, configuratie()['incuiate'] ?? [], true);
if (!$incuiat) { // în probă regula din .htaccess prinde și fișierele gratuite
    trimite_fisier(__DIR__ . '/../' . $cale);
}
$intreg = DATA_DIR . '/continut/' . $cale;
$poveste = strpos($cale, 'stories/') === 0;
try {
    if (!conturi_active() || (cod_sesiune() !== '' && are_acces(cont_din_sesiune()))) {
        trimite_fisier($intreg);
    }
} catch (Throwable $e) { // conturile nu merg acum: cine are abonament află că e o pană, iar partea gratuită rămâne deschisă
    noteaza_eroare($e);
    if ($poveste) {
        eroare(503, 'indisponibil', 'Serverul nu poate răspunde acum. Mai încearcă peste câteva minute.');
    }
}
if ($poveste) {
    eroare_incuiat();
}
trimite_fisier(DATA_DIR . '/continut/gratuit/' . $cale);

function cont_din_sesiune()
{
    if (lipsuri_server() !== '') {
        throw new EroareSeif('pe server lipsește ' . lipsuri_server());
    }
    return utilizator_curent();
}

function eroare_incuiat()
{
    raspunde(402, ['incuiat' => true]);
}

function trimite_fisier($fisier)
{
    if (!is_file($fisier)) {
        eroare(404, 'necunoscut', 'Nu există așa ceva.');
    }
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store');
    header('X-LiteSpeed-Cache-Control: no-cache');
    header('X-Content-Type-Options: nosniff');
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'HEAD') {
        readfile($fisier);
    }
    exit;
}
