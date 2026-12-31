<?php
// Ce s-a întâmplat pe o pagină, trimis o dată, când e părăsită (sendBeacon din assets/js/masurare.js): activitățile începute și terminate,
// foile de poveste văzute, viteza. POST cu JSON:
//   {p: pagina, atinge: 0|1, a: {activitate: [începute, terminate, greșeli, terminate cu durată, secunde]}, s: {poveste: [de la foaia, până la foaia]},
//    v: {l, i, c}}
// Se păstrează doar totaluri pe zi (masuratori.php). Doar id-uri de pe site; fiecare număr are un maxim. Vizitele administratorului și
// roboții nu se numără.
require __DIR__ . '/masuratori.php';
require __DIR__ . '/paza.php';

const CORP_MAXIM = 6000;
const PE_RETEA_PE_ZI = 1000; // o grădiniță întreagă pe aceeași rețea
const ACTIVITATI_PE_CERERE = 40;
const ODATA = 5;              // de câte ori poate începe sau termina cineva aceeași activitate între două trimiteri
const PE_ACTIVITATE_PE_ZI = 60; // aceeași activitate, aceeași rețea

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    send_json(405, ['error' => 'metodă nepermisă']);
}
refuse_other_sites();
$corp = (string) file_get_contents('php://input', false, null, 0, CORP_MAXIM + 1);
if (strlen($corp) > CORP_MAXIM) {
    send_json(413, ['error' => 'prea mare']);
}
$date = json_decode($corp, true, 5);
if (!is_array($date) || !in_array($date['p'] ?? null, PAGINI, true)) {
    send_json(400, ['error' => 'raport invalid']);
}
if (e_robot() || e_administrator()) {
    send_json(200, ['numarat' => false]);
}

$cate = count_mark('masurare', PE_RETEA_PE_ZI);
if ($cate > PE_RETEA_PE_ZI) { // 0: prea multe rețele azi ca să mai fie ținute minte; se numără în continuare
    send_json(429, ['error' => 'prea multe rapoarte']);
}

$numar = function ($valoare, $maxim) {
    return is_int($valoare) || is_float($valoare) ? (int) max(0, min($maxim, round($valoare))) : 0;
};
$de_adunat = [];

if (!empty($date['a']) && is_array($date['a'])) {
    $stiute = activitati_site();
    foreach (array_slice($date['a'], 0, ACTIVITATI_PE_CERERE, true) as $id => $n) {
        if (!isset($stiute[$id]) || !is_array($n)) {
            continue;
        }
        $voie = take_quota('activitati', [$id . '|0' => $numar($n[0] ?? 0, ODATA), $id . '|1' => $numar($n[1] ?? 0, ODATA)], PE_ACTIVITATE_PE_ZI);
        $terminate = $voie[$id . '|1'];
        $cu_durata = min($terminate, $numar($n[3] ?? 0, ODATA));
        $rand = [$voie[$id . '|0'], $terminate, $terminate ? $numar($n[2] ?? 0, 100 * $terminate) : 0, $cu_durata, $numar($n[4] ?? 0, 1800 * $cu_durata)];
        if (array_sum($rand)) {
            $de_adunat['a'][$id] = $rand;
        }
    }
}

if (!empty($date['s']) && is_array($date['s'])) {
    $pagini = [];
    foreach (read_json_file(__DIR__ . '/../stories/index.json')['stories'] ?? [] as $poveste) {
        $pagini[$poveste['id']] = (int) ($poveste['pages'] ?? 0);
    }
    foreach (array_slice($date['s'], 0, 3, true) as $id => $foi) { // o pagină deschide o singură poveste
        if (!isset($pagini[$id]) || !is_array($foi)) {
            continue;
        }
        $ultima = $pagini[$id] + 1; // „Sfârșit”
        $de_la = $numar($foi[0] ?? 0, $ultima);
        $pana_la = $numar($foi[1] ?? -1, $ultima);
        // toate foile până la ultima, ca lista să rămână listă (0 = nimic nou)
        $randul = array_fill(0, $ultima + 1, 0);
        for ($foaie = $de_la; $foaie <= $pana_la; $foaie++) {
            $randul[$foaie] = 1;
        }
        $de_adunat['p'][$id] = $randul;
    }
}

if (!empty($date['v']) && is_array($date['v'])) {
    $unde = $date['p'] . '|' . dispozitiv_vizita(($date['atinge'] ?? 0) === 1);
    foreach (TREPTE as $fel => $margini) {
        if (isset($date['v'][$fel]) && (is_int($date['v'][$fel]) || is_float($date['v'][$fel])) && $date['v'][$fel] >= 0) {
            $histograma = array_fill(0, count($margini), 0);
            $histograma[treapta($fel, $date['v'][$fel])] = 1;
            $de_adunat['v'][$unde][$fel] = $histograma;
        }
    }
}

if (!noteaza_masuratori($de_adunat)) {
    send_json(500, ['error' => 'măsurătorile nu au putut fi salvate']);
}
send_json(200, ['numarat' => (bool) $de_adunat]);
