<?php
// Cifrele panoului pentru o perioadă, comparate cu perioada dinainte, și exportul CSV. Inclus de admin.php, după ce administratorul a
// intrat; nu răspunde singur la nimic. 1, 7, 8, 30 și 90 înseamnă zile (până azi inclusiv); 365, ultimele 12 luni calendaristice.
require_once __DIR__ . '/masuratori.php';

const PERIOADE = [1, 7, 8, 30, 90, 365];
// „povesti” și „povesti_terminate” vin amândouă din foile văzute (prima și ultima); „citiri” e contorul public de pe site
const NUMARATE = ['vizitatori', 'afisari', 'povesti', 'povesti_terminate', 'incepute', 'terminate', 'citiri'];
const SIGUR = 20; // sub atâtea măsurători, viteza se arată, dar nu primește „bun” sau „slab”
// cum se cheamă fiecare, în panou și în CSV
const NUME = [
    'pagini' => ['acasa' => 'Prima pagină', 'povesti' => 'Biblioteca de povești', 'poveste' => 'Cititorul (o poveste deschisă)', 'jocuri' => 'Jocuri', 'invata' => 'Lecții',
        'prezentare' => 'Paginile poveștilor și categoriilor (Google)', 'despre' => 'Despre', 'metoda' => 'Metoda (silabe)', 'cont' => 'Contul', 'abonament' => 'Acces complet', 'altele' => 'Alte pagini'],
    'surse' => ['direct' => 'Direct (adresa scrisă, WhatsApp, semne de carte)', 'google' => 'Google', 'cautare' => 'Alte motoare de căutare', 'ai' => 'Asistenți AI (ChatGPT, Gemini, Claude…)',
        'retele' => 'Rețele sociale', 'alt-site' => 'Alte site-uri'],
    'dispozitive' => ['telefon' => 'Telefon', 'tableta' => 'Tabletă', 'calculator' => 'Calculator'],
];
const PUTINE = 5; // sub atâtea, un procent sau o medie nu spune nimic și ar putea descrie o singură familie

// Bucățile graficului: [[de la, până la], …], cea mai veche întâi.
function bucatile($zile, $inapoi = 0)
{
    $bucati = [];
    if ($zile === 365) {
        for ($i = 11; $i >= 0; $i--) {
            $inceput = date('Y-m-01', strtotime(date('Y-m-01') . ' -' . ($i + 12 * $inapoi) . ' months'));
            $bucati[] = [$inceput, date('Y-m-t', strtotime($inceput))];
        }
        return $bucati;
    }
    $azi = strtotime(date('Y-m-d') . ' 12:00');
    for ($i = $zile - 1; $i >= 0; $i--) {
        $zi = date('Y-m-d', strtotime('-' . ($i + $zile * $inapoi) . ' days', $azi));
        $bucati[] = [$zi, $zi];
    }
    return $bucati;
}

function luna_intreaga($de_la, $pana_la)
{
    return substr($de_la, 8) === '01' && $pana_la === date('Y-m-t', strtotime($de_la));
}

// Totalul unui istoric { zile: {zi: …}, luni: {lună: …} } între două zile. Lunile strânse intră doar în perioadele de luni întregi.
function total_istoric($istoric, $de_la, $pana_la)
{
    $total = [];
    foreach ($istoric['zile'] ?? [] as $zi => $n) {
        if ($zi >= $de_la && $zi <= $pana_la && is_array($n)) {
            $total = aduna($total, $n);
        }
    }
    $luna = substr($de_la, 0, 7);
    if (luna_intreaga($de_la, $pana_la) && is_array($istoric['luni'][$luna] ?? null)) {
        $total = aduna($total, $istoric['luni'][$luna]);
    }
    return $total;
}

// Citirile zilelor mai vechi de CITIRI_ZILE: pe luni întregi sunt deja în luna lor, altfel se știe doar totalul fiecărei zile.
function citiri_stranse($citiri, $de_la, $pana_la)
{
    if (luna_intreaga($de_la, $pana_la)) {
        return 0;
    }
    return array_sum(array_filter($citiri['totaluri_zile'] ?? [], function ($zi) use ($de_la, $pana_la) { return $zi >= $de_la && $zi <= $pana_la; }, ARRAY_FILTER_USE_KEY));
}

function total_masuratori($de_la, $pana_la)
{
    $total = [];
    for ($zi = $de_la; $zi <= $pana_la && $zi <= date('Y-m-d'); $zi = date('Y-m-d', strtotime($zi . ' 12:00 +1 day'))) {
        $total = aduna($total, read_json_file(folder_masurare() . '/zi-' . $zi . '.json'));
    }
    if (luna_intreaga($de_la, $pana_la)) {
        $luna = read_json_file(folder_masurare() . '/luna-' . substr($de_la, 0, 7) . '.json');
        unset($luna['zile']);
        $total = aduna($total, $luna);
    }
    return $total;
}

function prima_zi_masurata()
{
    $nume = array_map(function ($f) { return preg_replace('/^(zi|luna)-|\.json$/', '', basename($f)); }, glob(folder_masurare() . '/*-*.json') ?: []);
    return $nume ? min($nume) : null;
}

function suma_pe($masuratori, $loc)
{
    return array_sum(array_map(function ($n) use ($loc) { return (int) ($n[$loc] ?? 0); }, $masuratori['a'] ?? []));
}

// $capat: 'reset' = coperta (deschise), 'end' = „Sfârșit” (terminate)
function foi_la_capat($masuratori, $capat)
{
    return array_sum(array_map(function ($foi) use ($capat) { return (int) $capat($foi); }, $masuratori['p'] ?? []));
}

// Cele trei viteze dintr-un set de histograme; sub PUTINE măsurători nimic, sub SIGUR trec la „putine”.
function viteza_din($histograme)
{
    $rand = ['putine' => []];
    foreach (['lcp' => 'l', 'inp' => 'i', 'cls' => 'c'] as $nume => $fel) {
        $cate = array_sum($histograme[$fel] ?? []);
        $rand[$nume] = $cate >= PUTINE ? p75($fel, $histograme[$fel]) : null;
        if ($cate < SIGUR) {
            $rand['putine'][] = $nume;
        }
    }
    return $rand;
}

function toate_vitezele($m)
{
    $toate = [];
    foreach ($m['v'] ?? [] as $histograme) {
        $toate = aduna($toate, $histograme);
    }
    return viteza_din($toate);
}

// Toate cifrele unui șir de bucăți: [seria pentru grafic, vizitele, citirile, măsurătorile adunate].
function aduna_bucatile($bucati, $vizite, $citiri)
{
    $serie = $tot_v = $tot_c = $tot_m = [];
    foreach ($bucati as list($de_la, $pana_la)) {
        $v = total_istoric($vizite, $de_la, $pana_la);
        $c = total_istoric($citiri, $de_la, $pana_la);
        $m = total_masuratori($de_la, $pana_la);
        $serie[] = ['de_la' => $de_la, 'pana_la' => min($pana_la, date('Y-m-d')), 'vizitatori' => (int) ($v['vizitatori'] ?? 0),
            'afisari' => array_sum($v['afisari'] ?? []), 'povesti' => foi_la_capat($m, 'reset'), 'povesti_terminate' => foi_la_capat($m, 'end'),
            'incepute' => suma_pe($m, 0), 'terminate' => suma_pe($m, 1), 'citiri' => array_sum($c) + citiri_stranse($citiri, $de_la, $pana_la), 'lcp' => toate_vitezele($m)['lcp']];
        $tot_v = aduna($tot_v, $v);
        $tot_c = aduna($tot_c, $c);
        $tot_m = aduna($tot_m, $m);
    }
    return [$serie, $tot_v, $tot_c, $tot_m];
}

function cifre_perioada($zile)
{
    if (!in_array($zile, PERIOADE, true)) {
        send_json(400, ['error' => 'Perioadă necunoscută.']);
    }
    $vizite = read_json_file(data_path('vizite.json'));
    $citiri = read_json_file(data_path('citiri.json'));
    list($serie, $v, $c, $m) = aduna_bucatile(bucatile($zile), $vizite, $citiri);
    list($serie_i, $v_i, , $m_i) = aduna_bucatile(bucatile($zile, 1), $vizite, $citiri);
    // ziua săptămânii × ora: din fișierele pe zile (lunile strânse nu o mai știu)
    $ore = array_fill(0, 7, array_fill(0, 24, 0));
    for ($zi = $serie[0]['de_la']; $zi <= date('Y-m-d'); $zi = date('Y-m-d', strtotime($zi . ' 12:00 +1 day'))) {
        foreach (read_json_file(folder_masurare() . '/zi-' . $zi . '.json')['o'] ?? [] as $ora => $n) {
            $ore[(int) date('N', strtotime($zi)) - 1][(int) $ora] += (int) $n;
        }
    }
    $totaluri = function ($serie) {
        $out = [];
        foreach (NUMARATE as $cheie) {
            $out[$cheie] = array_sum(array_column($serie, $cheie));
        }
        return $out;
    };
    // „sub 5” peste tot: și la totaluri, și pe zile, ore, pagini sau dispozitive
    $ascunde = function ($cifre) { return array_map('numar_mic', $cifre); };
    $ascunde_seria = function ($serie) {
        return array_map(function ($s) { return array_map('numar_mic', array_intersect_key($s, array_flip(NUMARATE))) + $s; }, $serie);
    };
    $medie = []; // a zilelor întregi, fără azi
    foreach (NUMARATE as $cheie) {
        $suma = array_sum(array_column(array_slice($serie, 0, -1), $cheie));
        $medie[$cheie] = count($serie) < 2 ? null : (is_string(numar_mic($suma)) ? numar_mic($suma) : round($suma / (count($serie) - 1), 1));
    }
    $situri = $m['t'] ?? [];
    arsort($situri);
    return [
        'zile' => $zile,
        'de_la' => $serie[0]['de_la'],
        'pana_la' => date('Y-m-d'),
        'masurat_din' => prima_zi_masurata(),
        'serie' => $ascunde_seria($serie),
        'serie_inainte' => $ascunde_seria($serie_i),
        'medie' => $medie,
        'acum' => $ascunde($totaluri($serie)),
        // procentele compară doar zile (sau luni) întregi: perioada aleasă fără azi, cu tot atâtea din cea dinainte
        'intregi' => $ascunde($totaluri(array_slice($serie, 0, -1))),
        'intregi_inainte' => $ascunde($totaluri(array_slice($serie_i, 0, -1))),
        'pagini' => (object) $ascunde($v['afisari'] ?? []),
        'pagini_inainte' => (object) $ascunde($v_i['afisari'] ?? []),
        'surse' => (object) array_map('numar_mic', $m['i'] ?? []),
        'surse_inainte' => (object) array_map('numar_mic', $m_i['i'] ?? []),
        'situri' => array_map(function ($sit, $n) { return [(string) $sit, numar_mic($n)]; }, array_keys($situri), $situri),
        'dispozitive' => (object) $ascunde($m['d'] ?? []),
        'ore' => array_map($ascunde, $ore),
        'povesti' => (object) povestile($c, $m),
        'activitati' => (object) activitatile($m),
        'viteza' => vitezele($m),
        'viteza_totala' => toate_vitezele($m),
        'nume' => NUME,
    ];
}

// id → citiri (contorul public), deschise (prima foaie), terminate (ultima), foaia după care se opresc cei mai mulți și cât la sută se opresc acolo
function povestile($citiri, $m)
{
    $out = [];
    foreach ($citiri as $id => $n) {
        $out[$id] = ['citiri' => numar_mic($n), 'deschise' => 0, 'terminate' => 0, 'procent' => null, 'oprire' => null, 'foi' => []];
    }
    foreach ($m['p'] ?? [] as $id => $foi) {
        $foi = array_values($foi);
        $citite = (int) $foi[0];
        $rand = ['citiri' => numar_mic($citiri[$id] ?? 0), 'deschise' => numar_mic($citite), 'terminate' => numar_mic((int) end($foi)), 'procent' => null, 'oprire' => null, 'foi' => []];
        if ($citite >= PUTINE) {
            $foi = array_map('numar_ascuns', $foi);
            $rand['procent'] = min(100, (int) round(100 * end($foi) / $citite));
            $rand['foi'] = array_map(function ($n) use ($citite) { return min(100, (int) round(100 * $n / $citite)); }, $foi);
            $pierduti = [0];
            for ($i = 0; $i < count($foi) - 1; $i++) {
                $pierduti[$i] = $foi[$i] - $foi[$i + 1];
            }
            if (max($pierduti) > 0) {
                $foaia = array_search(max($pierduti), $pierduti, true);
                $rand['oprire'] = ['foaia' => $foaia, 'procent' => (int) round(100 * $pierduti[$foaia] / $citite)];
            }
        }
        $out[$id] = $rand;
    }
    return $out;
}

// id → începute, terminate, câți renunță (%), greșeli în medie, minute în medie
function activitatile($m)
{
    $out = [];
    foreach ($m['a'] ?? [] as $id => $n) {
        list($incepute, $terminate, $greseli, $cu_durata, $secunde) = $n;
        $out[$id] = ['incepute' => numar_mic($incepute), 'terminate' => numar_mic($terminate),
            'renunta' => $incepute >= PUTINE ? max(0, (int) round(100 * ($incepute - numar_ascuns($terminate)) / $incepute)) : null,
            'greseli' => $terminate >= PUTINE ? round($greseli / $terminate, 1) : null,
            'minute' => $cu_durata >= PUTINE ? round($secunde / $cu_durata / 60, 1) : null];
    }
    return $out;
}

function vitezele($m)
{
    $randuri = [];
    foreach ($m['v'] ?? [] as $unde => $h) {
        list($pagina, $dispozitiv) = explode('|', $unde) + [1 => ''];
        $randuri[] = ['pagina' => $pagina, 'dispozitiv' => $dispozitiv, 'masuratori' => numar_mic(max(array_map('array_sum', $h)))] + viteza_din($h);
    }
    return $randuri;
}

// Toate jocurile (pe niveluri), lecțiile și recapitulările, cu numele lor.
function nume_activitati()
{
    $lista = $unitati = [];
    $jocuri = read_json_file(__DIR__ . '/../assets/jocuri/index.json');
    $invata = read_json_file(__DIR__ . '/../assets/lectii/index.json');
    foreach ($jocuri['jocuri'] ?? [] as $joc) {
        for ($n = 1; $n <= (int) $joc['niveluri']; $n++) {
            $lista[] = ['id' => $joc['id'] . '-' . $n, 'fel' => 'Joc', 'titlu' => $joc['title'] . ' · nivelul ' . $n, 'varsta' => $joc['age']];
        }
    }
    foreach ($invata['unitati'] ?? [] as $u) {
        $unitati[$u['id']] = $u;
    }
    foreach ($invata['lectii'] ?? [] as $l) {
        $unitate = isset($unitati[$l['unit'] ?? '']) ? ' · ' . $unitati[$l['unit']]['name'] : '';
        $lista[] = ['id' => 'lectie-' . $l['id'], 'fel' => 'Lecție', 'titlu' => $l['title'] . $unitate, 'varsta' => $l['age']];
    }
    foreach ($unitati as $u) {
        if (!empty($u['rec'])) {
            $lista[] = ['id' => 'lectie-' . $u['rec'], 'fel' => 'Lecție', 'titlu' => 'Recapitulare · ' . $u['name'], 'varsta' => $u['age']];
        }
    }
    return $lista;
}

// ---------- CSV (se deschide direct în Excel) ----------

// Un text de la vizitatori care începe cu =, +, -, @ ar rula ca formulă în Excel: primește un apostrof în față.
function celula_csv($v)
{
    $numar = is_int($v) || is_float($v);
    $v = is_float($v) ? str_replace('.', ',', (string) $v) : preg_replace('/[\r\n\t]+/', ' ', (string) $v);
    if (!$numar && preg_match('/^\s*[=+\-@|%]/', $v)) {
        $v = "'" . $v;
    }
    return '"' . str_replace('"', '""', $v) . '"';
}

function trimite_csv($ce, $zile)
{
    $p = $ce === 'erori' ? [] : cifre_perioada($zile);
    $titluri = [];
    foreach (read_json_file(data_path('admin-info.json'))['stories'] ?? [] as $s) {
        $titluri[$s['id']] = $s['title'];
    }
    $randuri = [];
    switch ($ce) {
        case 'trafic':
            $randuri[] = ['De la', 'Până la', 'Vizitatori', 'Pagini deschise', 'Povești deschise', 'Povești terminate', 'Jocuri și lecții începute', 'Jocuri și lecții terminate', 'Contorul public al poveștilor'];
            foreach ($p['serie'] as $s) {
                $randuri[] = [$s['de_la'], $s['pana_la'], $s['vizitatori'], $s['afisari'], $s['povesti'], $s['povesti_terminate'], $s['incepute'], $s['terminate'], $s['citiri']];
            }
            break;
        case 'surse': // „Alte site-uri” apare doar pe site-uri, nu și ca total: coloana se poate aduna
            $randuri[] = ['De unde vin', 'Site-ul', 'Vizite'];
            foreach ((array) $p['surse'] as $fel => $n) {
                if ($fel !== 'alt-site' || !$p['situri']) {
                    $randuri[] = [NUME['surse'][$fel] ?? $fel, '', $n];
                }
            }
            foreach ($p['situri'] as list($sit, $n)) {
                $randuri[] = [NUME['surse']['alt-site'], $sit, $n];
            }
            break;
        case 'povesti':
            $randuri[] = ['Povestea', 'Deschisă', 'Terminată', 'Ajung la final (%)', 'Cei mai mulți se opresc la', 'Se opresc acolo (%)', 'Contorul public, în perioadă'];
            foreach ((array) $p['povesti'] as $id => $s) {
                $foaia = $s['oprire']['foaia'] ?? null;
                $randuri[] = [$titluri[$id] ?? $id, $s['deschise'], $s['terminate'], $s['procent'], $foaia === null ? '' : ($foaia ? 'pagina ' . $foaia : 'coperta'), $s['oprire']['procent'] ?? '', $s['citiri']];
            }
            break;
        case 'activitati':
            $randuri[] = ['Activitatea', 'Vârsta', 'Începută', 'Terminată', 'Renunță (%)', 'Greșeli', 'Minute'];
            $cifre = (array) $p['activitati'];
            foreach (nume_activitati() as $a) {
                if ($n = $cifre[$a['id']] ?? null) {
                    $randuri[] = [$a['titlu'], str_replace('-', '–', $a['varsta']) . ' ani', $n['incepute'], $n['terminate'], $n['renunta'], $n['greseli'], $n['minute']];
                }
            }
            break;
        case 'viteza':
            $randuri[] = ['Pagina', 'Dispozitivul', 'Măsurători', 'Apare conținutul (secunde)', 'Răspunde la atingere (milisecunde)', 'Nu sare pagina (scor)'];
            foreach ($p['viteza'] as $v) {
                $randuri[] = [NUME['pagini'][$v['pagina']] ?? $v['pagina'], NUME['dispozitive'][$v['dispozitiv']] ?? $v['dispozitiv'], $v['masuratori'],
                    $v['lcp'] === null ? '' : round($v['lcp'] / 1000, 1), $v['inp'], $v['cls'] === null ? '' : $v['cls'] / 1000];
            }
            break;
        case 'erori':
            $randuri[] = ['Mesajul', 'De unde', 'Felul', 'De câte ori', 'Prima dată', 'Ultima dată', 'Paginile'];
            foreach (read_json_file(data_path('erori.json'))['grupuri'] ?? [] as $e) {
                $randuri[] = [$e['mesaj'], $e['sursa'] . ($e['linie'] ? ':' . $e['linie'] : ''), ['js' => 'în browser', 'imagine' => 'imagine lipsă', 'audio' => 'voce lipsă', 'server' => 'pe server'][$e['tip']] ?? $e['tip'], $e['numar'], $e['prima'], $e['ultima'], implode(' ', $e['pagini'] ?? [])];
            }
            break;
        default:
            send_json(404, ['error' => 'Nu există așa ceva.']);
    }
    jurnal_panou('export', $ce);
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="iamlio-' . $ce . '-' . date('Y-m-d') . '.csv"');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    echo "\xEF\xBB\xBF";
    foreach ($randuri as $rand) {
        echo implode(';', array_map('celula_csv', $rand)), "\r\n";
    }
    exit;
}
