<?php
// Măsurătorile pentru panoul de administrare: de unde vin vizitele, dispozitivele, orele, activitățile, poveștile terminate și viteza
// paginilor. Numai totaluri pe zi, fără nimic despre un vizitator anume. Fișierul nu răspunde singur la nimic (vezi masurare.php).
//
// api/data/masurare/zi-AAAA-LL-ZZ.json, un fișier pe zi (scrierile rămân mici oricât ar crește istoricul); după ZILE_TINUTE zile se
// adună în luna-AAAA-LL.json, cu aceeași formă:
//   i: intrări pe feluri de surse · t: alte site-uri · d: vizitatori pe dispozitive · o: afișări pe ore
//   a: activitate → [începute, terminate, greșeli, terminate cu durată, secunde]
//   p: poveste → de câte ori s-a ajuns la fiecare foaie (0 = coperta, ultima = „Sfârșit”)
//   v: pagină|dispozitiv → histogramele vitezei (l: LCP, i: INP, c: CLS × 1000)
require_once __DIR__ . '/comun.php';

const PAGINI = ['acasa', 'povesti', 'poveste', 'jocuri', 'invata', 'prezentare', 'despre', 'metoda', 'cont', 'abonament', 'altele'];
const DISPOZITIVE = ['telefon', 'tableta', 'calculator'];
const ZILE_TINUTE = 400;
const SITURI_PE_ZI = 60; // restul: „alte site-uri”
// marginile de sus ale treptelor; ultima treaptă e tot ce e peste
const TREPTE = [
    'l' => [500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 10000, 60000],
    'i' => [50, 100, 150, 200, 300, 400, 500, 700, 1000, 10000],
    'c' => [10, 25, 50, 100, 150, 200, 250, 350, 500, 5000],
];

function folder_masurare()
{
    $folder = data_path('masurare');
    if (!is_dir($folder)) {
        @mkdir($folder, 0750, true);
    }
    return $folder;
}

// a + b, oricât de adânc: numerele se adună, listele se unesc.
function aduna($a, $b)
{
    foreach ($b as $cheie => $valoare) {
        if (is_array($valoare)) {
            $a[$cheie] = aduna(isset($a[$cheie]) && is_array($a[$cheie]) ? $a[$cheie] : [], $valoare);
        } elseif (is_int($valoare)) {
            $a[$cheie] = (isset($a[$cheie]) && is_int($a[$cheie]) ? $a[$cheie] : 0) + $valoare;
        }
    }
    return $a;
}

// Adaugă la ziua de azi. $de_adunat are forma de sus; ce nu e la locul lui se verifică înainte, în masurare.php și vizita.php.
function noteaza_masuratori($de_adunat)
{
    if (!$de_adunat) {
        return true;
    }
    $lacat = lock_resource('masurare');
    $fisier = folder_masurare() . '/zi-' . date('Y-m-d') . '.json';
    $noua = !is_file($fisier);
    $zi = read_json_file($fisier);
    foreach (array_keys($de_adunat['t'] ?? []) as $sit) {
        if (!isset($zi['t'][$sit]) && count($zi['t'] ?? []) >= SITURI_PE_ZI) {
            $de_adunat['t']['alte site-uri'] = ($de_adunat['t']['alte site-uri'] ?? 0) + $de_adunat['t'][$sit];
            unset($de_adunat['t'][$sit]);
        }
    }
    $scris = write_json_atomic($fisier, aduna($zi, $de_adunat));
    if ($noua) {
        aduna_zilele_vechi();
    }
    fclose($lacat);
    return $scris;
}

// Zilele mai vechi de ZILE_TINUTE intră în totalul lunii lor. „zile” ține minte care au intrat: o întrerupere nu le adună de două ori.
function aduna_zilele_vechi()
{
    $limita = date('Y-m-d', strtotime('-' . ZILE_TINUTE . ' days'));
    foreach (glob(folder_masurare() . '/zi-*.json') ?: [] as $fisier) {
        $zi = substr(basename($fisier, '.json'), 3);
        if ($zi >= $limita) {
            continue;
        }
        $luna = folder_masurare() . '/luna-' . substr($zi, 0, 7) . '.json';
        $total = read_json_file($luna) + ['zile' => []];
        if (!in_array($zi, $total['zile'], true)) {
            $zile = array_merge($total['zile'], [$zi]);
            unset($total['zile']);
            if (!write_json_atomic($luna, aduna($total, read_json_file($fisier)) + ['zile' => $zile])) {
                continue;
            }
        }
        @unlink($fisier);
    }
}

// Cheile vechi ale unui istoric pe zile (vizite, citiri) trec în totaluri pe luni, tot după ZILE_TINUTE zile.
function luni_din_zile($zile, $luni, $tinute = ZILE_TINUTE)
{
    ksort($zile);
    while (count($zile) > $tinute) {
        $zi = (string) key($zile);
        $luna = substr($zi, 0, 7);
        $luni[$luna] = aduna(isset($luni[$luna]) && is_array($luni[$luna]) ? $luni[$luna] : [], is_array($zile[$zi]) ? $zile[$zi] : []);
        unset($zile[$zi]);
    }
    return [$zile, $luni];
}

// ---------- ce trimite browserul ----------

// iPad-ul se prezintă drept Macintosh: îl dă de gol ecranul cu atingere ($atinge vine din pagină).
function dispozitiv_vizita($atinge)
{
    $agent = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    if (preg_match('/iPad|Tablet/i', $agent) || (preg_match('/Android/i', $agent) && !preg_match('/Mobi/i', $agent))
        || ($atinge && strpos($agent, 'Macintosh') !== false)) {
        return 'tableta';
    }
    return preg_match('/Mobi|iPhone|Android/i', $agent) ? 'telefon' : 'calculator';
}

function e_robot()
{
    return (bool) preg_match('~bot\b|crawl|spider|slurp|Lighthouse|facebookexternalhit|preview~i', (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
}

// Felul sursei după numele site-ului de unde a venit vizitatorul: [fel, numele site-ului sau ''].
function sursa_vizitei($sit)
{
    $sit = strtolower($sit);
    if ($sit === '') {
        return ['direct', ''];
    }
    // cel mult 60 de semne, doar un nume de site: nicio cale, niciun parametru
    if (strlen($sit) > 60 || !preg_match('/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,20}$/D', $sit)) {
        return ['alt-site', 'alte site-uri'];
    }
    $sit = preg_replace('/^(www|m|l|lm|amp)\./', '', $sit);
    $feluri = [
        'ai' => '/(^|\.)(chatgpt\.com|openai\.com|claude\.ai|gemini\.google\.com|perplexity\.ai|copilot\.microsoft\.com|deepseek\.com|mistral\.ai|grok\.com|meta\.ai)$/',
        'google' => '/(^|\.)google\.[a-z.]{2,6}$|^com\.google\./',
        'cautare' => '/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z]+|search\.brave\.com|qwant\.com|startpage\.com)$/',
        'retele' => '/(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|pin\.it|whatsapp\.com|wa\.me|t\.me|telegram\.org|t\.co|x\.com|twitter\.com|reddit\.com|linkedin\.com|lnkd\.in|messenger\.com|threads\.(net|com))$/',
    ];
    foreach ($feluri as $fel => $model) {
        if (preg_match($model, $sit)) {
            return [$fel, ''];
        }
    }
    return ['alt-site', $sit];
}

// Id-urile activităților de pe site → vârsta lor nu contează aici: doar dacă există. Nivelurile: „bate-1”; lecțiile: „lectie-…”.
function activitati_site()
{
    $iduri = [];
    foreach (read_json_file(__DIR__ . '/../assets/jocuri/index.json')['jocuri'] ?? [] as $joc) {
        for ($n = 1; $n <= (int) $joc['niveluri']; $n++) {
            $iduri[$joc['id'] . '-' . $n] = true;
        }
    }
    $invata = read_json_file(__DIR__ . '/../assets/lectii/index.json');
    foreach ($invata['lectii'] ?? [] as $lectie) {
        $iduri['lectie-' . $lectie['id']] = true;
    }
    foreach ($invata['unitati'] ?? [] as $unitate) {
        if (!empty($unitate['rec'])) {
            $iduri['lectie-' . $unitate['rec']] = true;
        }
    }
    return $iduri;
}

function treapta($fel, $valoare)
{
    foreach (TREPTE[$fel] as $nr => $margine) {
        if ($valoare <= $margine) {
            return $nr;
        }
    }
    return count(TREPTE[$fel]) - 1;
}

// ---------- pentru panou ----------

// A patra parte cea mai lentă începe aici (p75), citit din histogramă, cu loc egal în treaptă.
function p75($fel, $histograma)
{
    $total = array_sum($histograma);
    if ($total <= 0) {
        return null;
    }
    $prag = $total * 0.75;
    $adunat = 0;
    foreach (TREPTE[$fel] as $nr => $margine) {
        $aici = (int) ($histograma[$nr] ?? 0);
        if ($aici > 0 && $adunat + $aici >= $prag) {
            $jos = $nr ? TREPTE[$fel][$nr - 1] : 0;
            $sus = $nr === count(TREPTE[$fel]) - 1 ? $jos : $margine; // „peste”: se arată marginea de jos
            return (int) round($jos + ($sus - $jos) * ($prag - $adunat) / $aici);
        }
        $adunat += $aici;
    }
    return null;
}

// Regula panoului, aceeași peste tot: un număr de la 1 la 4 ar putea descrie o singură familie, deci se scrie „sub 5”.
function numar_mic($n)
{
    return $n > 0 && $n < 5 ? 'sub 5' : $n;
}

// Pentru procente: un număr ascuns intră în calcul ca 4, ca procentul să nu îl dea de gol (panoul scrie atunci „cel mult” sau „cel puțin”).
function numar_ascuns($n)
{
    return $n > 0 && $n < 5 ? 4 : $n;
}
