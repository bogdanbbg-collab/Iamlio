<?php
// Seiful: folderul cu datele conturilor (baza SQLite, cheia de semnare, copiile zilnice). Regula „nimic din api/data nu se
// servește” ține de .htaccess; un server care nu-l respectă ar da baza oricui îi știe numele. De aceea:
// - seiful stă în afara site-ului, lângă el, dacă serverul lasă; altfel în api/data/, într-un folder cu nume aleator. Numele e
//   scris doar în api/data/seif.php, un fișier PHP: cerut din browser, nu arată nimic;
// - înainte de a scrie ceva, serverul își cere singur un fișier din api/data/, ca un vizitator. Dacă îl primește, refuză.
// Fișierele de dinainte (cheie.txt, citiri.json…) rămân la locul lor. Fișierul nu răspunde singur la nimic.
require_once __DIR__ . '/comun.php';

const VERIFICARE_SECUNDE = 86400;

// Conturile nu pot merge acum. Mesajul ajunge în panoul de administrare: fără căi și fără date.
class EroareSeif extends RuntimeException
{
}

// Un fișier din seif.
function seif($nume = '')
{
    static $folder = null;
    if ($folder === null) {
        cere_date_inchise();
        $folder = gaseste_seiful();
    }
    return $folder . ($nume === '' ? '' : '/' . $nume);
}

// Cheia cu care se fac amprentele și semnăturile conturilor.
function cheie_conturi()
{
    static $cheie = null;
    if ($cheie === null) {
        $citita = trim((string) @file_get_contents(seif('cheie.txt')));
        if (strlen($citita) !== 64) {
            throw new EroareSeif('seiful conturilor nu are cheia lui');
        }
        $cheie = $citita;
    }
    return $cheie;
}

function citeste_locul_seifului()
{
    $semn = DATA_DIR . '/seif.php';
    clearstatcache(true, $semn);
    if (!is_file($semn)) {
        return null;
    }
    $loc = include $semn;
    return is_string($loc) ? $loc : '';
}

function gaseste_seiful()
{
    $loc = citeste_locul_seifului();
    if ($loc !== null && $loc !== '' && is_dir($loc)) {
        return $loc;
    }
    $lacat = lock_resource('seif');
    $loc = citeste_locul_seifului();
    if ($loc === null || $loc === '' || !is_dir($loc)) {
        // semnul lipsește sau site-ul s-a mutat pe alt server: se caută seiful acestui site
        $gasite = seifurile_site_ului();
        if (count($gasite) > 1 || (!$gasite && $loc !== null)) {
            // o bază nouă, goală, ar părea că toate conturile au dispărut
            throw new EroareSeif(count($gasite) > 1 ? 'sunt mai multe seifuri ale conturilor' : 'seiful conturilor a dispărut de la locul lui');
        }
        $loc = $gasite ? $gasite[0] : seif_nou();
        $semn = DATA_DIR . '/seif.php';
        $temporar = $semn . '.' . bin2hex(random_bytes(4)) . '.tmp';
        file_put_contents($temporar, '<?php return ' . var_export($loc, true) . ";\n");
        chmod($temporar, 0600);
        rename($temporar, $semn);
    }
    fclose($lacat);
    return $loc;
}

function locuri_de_seif()
{
    return [dirname(__DIR__, 2) . '/iamlio-seif-', DATA_DIR . '/seif-'];
}

function seifurile_site_ului()
{
    $gasite = [];
    foreach (locuri_de_seif() as $inceput) {
        foreach (@glob($inceput . '*', GLOB_ONLYDIR) ?: [] as $folder) {
            if (is_file($folder . '/cheie.txt') && trim((string) @file_get_contents($folder . '/site.txt')) === adresa_site()) {
                $gasite[] = $folder;
            }
        }
    }
    return $gasite;
}

function seif_nou()
{
    foreach (locuri_de_seif() as $nr => $inceput) {
        $parinte = dirname($inceput . 'x');
        if ($nr === 0 && (!@is_writable($parinte) || ((int) @fileperms($parinte) & 0002))) {
            continue; // nu avem voie acolo sau ar putea scrie oricine
        }
        $folder = $inceput . bin2hex(random_bytes(16));
        if (!@mkdir($folder, 0700)) {
            continue;
        }
        $scrise = true;
        // chiar dacă folderul de lângă site ar fi și el pe web: nici listă, nici fișiere
        foreach (['.htaccess' => "Require all denied\n", 'index.html' => '', 'site.txt' => adresa_site(), 'cheie.txt' => bin2hex(random_bytes(32))] as $nume => $text) {
            $scrise = $scrise && @file_put_contents($folder . '/' . $nume, $text) === strlen($text) && @chmod($folder . '/' . $nume, 0600);
        }
        if ($scrise) {
            return $folder;
        }
    }
    throw new EroareSeif('nu există niciun loc în care seiful conturilor să poată fi scris');
}

// ---------- se văd fișierele din api/data/ pe internet? ----------

// „inchis”, „public” sau „necunoscut” (serverul nu se poate chema singur; atunci rămâne verificarea făcută la publicare).
function intreaba_date_inchise()
{
    if (!function_exists('curl_init')) {
        return 'necunoscut';
    }
    $curl = curl_init(adresa_site('api/data/abonament.json') . '?' . bin2hex(random_bytes(4)));
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 4,
        CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 3]);
    $text = curl_exec($curl);
    $http = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
    unset($curl);
    if (in_array($http, [401, 403, 404, 410], true)) {
        return 'inchis';
    }
    return $http === 200 && strpos((string) $text, '"incuiate"') !== false ? 'public' : 'necunoscut';
}

// Rezultatul se ține o zi, dar o publicare nouă se verifică din nou.
function date_inchise($acum_iar = false)
{
    $semn = data_path('verificat.json');
    $publicare = (int) @filemtime(DATA_DIR . '/abonament.json');
    $citeste = function () use ($semn, $publicare) {
        $v = read_json_file($semn);
        $valabil = ($v['rezultat'] ?? '') === 'inchis' ? 2 * VERIFICARE_SECUNDE : (($v['rezultat'] ?? '') === 'necunoscut' ? 3600 : 60);
        return ($v['publicare'] ?? null) === $publicare && (int) ($v['timp'] ?? 0) > time() - $valabil ? $v['rezultat'] : '';
    };
    $stiut = $acum_iar ? '' : $citeste();
    if ($stiut === '') {
        $lacat = lock_resource('verificat');
        $stiut = $acum_iar ? '' : $citeste();
        if ($stiut === '') {
            $stiut = intreaba_date_inchise();
            write_json_atomic($semn, ['timp' => time(), 'publicare' => $publicare, 'rezultat' => $stiut]);
        }
        fclose($lacat);
    }
    return $stiut;
}

function cere_date_inchise()
{
    if (date_inchise() === 'public') {
        throw new EroareSeif('folderul api/data se vede pe internet (serverul nu respectă .htaccess): conturile nu pornesc până nu e închis');
    }
}
