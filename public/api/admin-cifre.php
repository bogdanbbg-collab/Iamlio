<?php
// Cifrele panoului pentru o perioadă, comparate cu perioada dinainte, și exportul CSV. Inclus de admin.php, după ce administratorul a
// intrat; nu răspunde singur la nimic. 7, 8, 30 și 90 înseamnă zile (până azi inclusiv); 365, ultimele 12 luni calendaristice.
require_once __DIR__ . '/masuratori.php';

const PERIOADE = [7, 8, 30, 90, 365];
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
    $pas = $zile === 90 ? 7 : 1; // 13 săptămâni se citesc mai ușor decât 90 de bare
    $cate = $zile === 90 ? 13 : $zile;
    $azi = strtotime(date('Y-m-d') . ' 12:00');
    for ($i = $cate - 1; $i >= 0; $i--) {
        $sfarsit = strtotime('-' . ($i * $pas + $cate * $pas * $inapoi) . ' days', $azi);
        $bucati[] = [date('Y-m-d', strtotime('-' . ($pas - 1) . ' days', $sfarsit)), date('Y-m-d', $sfarsit)];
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

function terminate_povesti($masuratori)
{
    return array_sum(array_map(function ($foi) { return (int) end($foi); }, $masuratori['p'] ?? []));
}

// Toate cifrele unui șir de bucăți: [seria pentru grafic, vizitele, citirile, măsurătorile adunate].
function aduna_bucatile($bucati, $vizite, $citiri)
{
    $serie = $tot_v = $tot_c = $tot_m = [];
    foreach ($bucati as list($de_la, $pana_la)) {
        $v = total_istoric($vizite, $de_la, $pana_la);
        $c = total_istoric($citiri, $de_la, $pana_la);
        $m = total_masuratori($de_la, $pana_la);
        $viteza = [];
        foreach ($m['v'] ?? [] as $histograme) {
            $viteza = aduna($viteza, $histograme);
        }
        $serie[] = ['de_la' => $de_la, 'pana_la' => min($pana_la, date('Y-m-d')), 'vizitatori' => (int) ($v['vizitatori'] ?? 0),
            'afisari' => array_sum($v['afisari'] ?? []), 'povesti' => array_sum($c), 'povesti_terminate' => terminate_povesti($m),
            'incepute' => suma_pe($m, 0), 'terminate' => suma_pe($m, 1),
            'lcp' => p75('l', $viteza['l'] ?? []), 'inp' => p75('i', $viteza['i'] ?? []), 'cls' => p75('c', $viteza['c'] ?? [])];
        $tot_v = aduna($tot_v, $v);
        $tot_c = aduna($tot_c, $c);
        $tot_m = aduna($tot_m, $m);
    }
    return [$serie, $tot_v, $tot_c, $tot_m];
}

function cifre_perioada($zile)
{
    if (!in_array($zile, PERIOADE, true)) {
        send_json(400, ['error' => 'perioadă necunoscută']);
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
        foreach (['vizitatori', 'afisari', 'povesti', 'povesti_terminate', 'incepute', 'terminate'] as $cheie) {
            $out[$cheie] = array_sum(array_column($serie, $cheie));
        }
        return $out;
    };
    $situri = $m['t'] ?? [];
    arsort($situri);
    return [
        'zile' => $zile,
        'de_la' => $serie[0]['de_la'],
        'pana_la' => date('Y-m-d'),
        'masurat_din' => prima_zi_masurata(),
        'serie' => $serie,
        'serie_inainte' => $serie_i,
        'acum' => $totaluri($serie),
        'inainte' => $totaluri($serie_i),
        'pagini' => (object) ($v['afisari'] ?? []),
        'pagini_inainte' => (object) ($v_i['afisari'] ?? []),
        'surse' => (object) array_map('numar_mic', $m['i'] ?? []),
        'surse_inainte' => (object) array_map('numar_mic', $m_i['i'] ?? []),
        'situri' => array_map(function ($sit, $n) { return [(string) $sit, numar_mic($n)]; }, array_keys($situri), $situri),
        'dispozitive' => (object) ($m['d'] ?? []),
        'ore' => $ore,
        'povesti' => (object) povestile($c, $m),
        'activitati' => (object) activitatile($m),
        'viteza' => vitezele($m),
    ];
}

// id → deschise (contorul), citite (cu foile numărate), terminate, foaia după care se opresc cei mai mulți și cât la sută se opresc acolo
function povestile($citiri, $m)
{
    $out = [];
    foreach ($citiri as $id => $n) {
        $out[$id] = ['deschise' => $n, 'citite' => 0, 'terminate' => 0, 'procent' => null, 'oprire' => null, 'foi' => []];
    }
    foreach ($m['p'] ?? [] as $id => $foi) {
        $foi = array_values($foi);
        $citite = (int) $foi[0];
        $rand = ['deschise' => $citiri[$id] ?? 0, 'citite' => numar_mic($citite), 'terminate' => numar_mic((int) end($foi)), 'procent' => null, 'oprire' => null, 'foi' => []];
        if ($citite >= PUTINE) {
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
            'renunta' => $incepute >= PUTINE ? max(0, (int) round(100 * ($incepute - $terminate) / $incepute)) : null,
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
        $rand = ['pagina' => $pagina, 'dispozitiv' => $dispozitiv, 'masuratori' => numar_mic(max(array_map('array_sum', $h)))];
        foreach (['lcp' => 'l', 'inp' => 'i', 'cls' => 'c'] as $nume => $fel) {
            $rand[$nume] = array_sum($h[$fel] ?? []) >= PUTINE ? p75($fel, $h[$fel]) : null;
        }
        $randuri[] = $rand;
    }
    return $randuri;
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
            $randuri[] = ['De la', 'Până la', 'Vizitatori', 'Pagini afișate', 'Povești deschise', 'Povești terminate', 'Activități începute', 'Activități terminate'];
            foreach ($p['serie'] as $s) {
                $randuri[] = [$s['de_la'], $s['pana_la'], $s['vizitatori'], $s['afisari'], $s['povesti'], $s['povesti_terminate'], $s['incepute'], $s['terminate']];
            }
            break;
        case 'surse':
            $randuri[] = ['De unde vin', 'Vizite'];
            foreach ((array) $p['surse'] as $fel => $n) {
                $randuri[] = [$fel, $n];
            }
            $randuri = array_merge($randuri, $p['situri']);
            break;
        case 'povesti':
            $randuri[] = ['Povestea', 'Deschisă', 'Terminată', 'Ajung la final (%)', 'Se opresc la foaia', 'Se opresc acolo (%)'];
            foreach ((array) $p['povesti'] as $id => $s) {
                $randuri[] = [$titluri[$id] ?? $id, $s['deschise'], $s['terminate'], $s['procent'], $s['oprire']['foaia'] ?? '', $s['oprire']['procent'] ?? ''];
            }
            break;
        case 'activitati':
            $randuri[] = ['Activitatea', 'Începută', 'Terminată', 'Renunță (%)', 'Greșeli în medie', 'Minute în medie'];
            foreach ((array) $p['activitati'] as $id => $a) {
                $randuri[] = [$id, $a['incepute'], $a['terminate'], $a['renunta'], $a['greseli'], $a['minute']];
            }
            break;
        case 'viteza':
            $randuri[] = ['Pagina', 'Dispozitivul', 'Măsurători', 'LCP p75 (ms)', 'INP p75 (ms)', 'CLS p75'];
            foreach ($p['viteza'] as $v) {
                $randuri[] = [$v['pagina'], $v['dispozitiv'], $v['masuratori'], $v['lcp'], $v['inp'], $v['cls'] === null ? '' : $v['cls'] / 1000];
            }
            break;
        case 'erori':
            $randuri[] = ['Fel', 'Mesaj', 'Unde', 'De câte ori', 'Prima dată', 'Ultima dată', 'Pagini'];
            foreach (read_json_file(data_path('erori.json'))['grupuri'] ?? [] as $e) {
                $randuri[] = [$e['tip'], $e['mesaj'], $e['sursa'] . ($e['linie'] ? ':' . $e['linie'] : ''), $e['numar'], $e['prima'], $e['ultima'], implode(' ', $e['pagini'] ?? [])];
            }
            break;
        default:
            send_json(404, ['error' => 'nu există așa ceva']);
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
