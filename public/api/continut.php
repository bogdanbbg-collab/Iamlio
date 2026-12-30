<?php
// Conținutul cu abonament: story.json, jocurile și lecțiile. Aici ajung (prin .htaccess) doar cererile pentru fișierele din
// lista „incuiate” din api/data/abonament.json. Fișierele întregi stau în api/data/continut/, pe care serverul nu îl servește
// direct: chiar dacă regula din .htaccess n-ar merge, conținutul nu se vede (o adresă lipsă, nu o poveste pe gratis).
//
// În `pornit`, un joc sau o lecție fără abonament → fișierul cu partea gratuită (api/data/continut/gratuit/…).
// În `proba`, cine nu are cookie-ul de probă primește totul, ca azi.
require __DIR__ . '/conturi.php';

const FISIER_CONTINUT = '#^(?:stories/[a-z0-9]+(?:-[a-z0-9]+)*/story|assets/(?:jocuri|lectii)/[a-z0-9]+(?:-[a-z0-9]+)*)\.json$#D';

porneste_api(false);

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
if (!conturi_active() || are_acces(utilizator_curent())) {
    trimite_fisier($intreg);
}
if (strpos($cale, 'stories/') === 0) {
    eroare_incuiat();
}
trimite_fisier(DATA_DIR . '/continut/gratuit/' . $cale);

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
