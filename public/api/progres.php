<?php
// Unirea progresului de pe două dispozitive, aceeași regulă ca în iamlio.js (mergeProgress) și cont.js (merge): nu poate pierde
// o stea și dă același rezultat în orice ordine și de oricâte ori. Ce vine din browser nu e de încredere: ce nu arată
// cum trebuie se lasă deoparte, iar mărimea are o limită. Fișierul nu răspunde singur la nimic.
//
// { v, progres: { v, a: { id: { s: stele 0–3, n: nivel, p: prima zi, u: ultima zi } } }, unitati: [id],
//   favorite: { id: [0|1, timp] }, pagini: { id: [pagina, timp] } }

const PROGRES_MAXIM = 100000; // octeți primiți (tot conținutul de azi, terminat, are sub 40 000)
const PROGRES_ACTIVITATI = 3000;
const PROGRES_LISTE = 1500;

function id_activitate($id)
{
    return is_string($id) || is_int($id) ? (bool) preg_match('/^[a-z0-9][a-z0-9-]{0,79}$/D', (string) $id) : false;
}

function numar_intre($valoare, $minim, $maxim)
{
    return is_int($valoare) || is_float($valoare) ? (int) max($minim, min($maxim, floor((float) $valoare))) : $minim;
}

function zi_buna($zi)
{
    return is_string($zi) && preg_match('/^(20\d\d)-(\d\d)-(\d\d)$/D', $zi, $m) && checkdate((int) $m[2], (int) $m[3], (int) $m[1])
        && $zi <= gmdate('Y-m-d', time() + 86400); // un ceas dat înainte n-are voie să rămână „ultima zi” pentru totdeauna
}

function lista_din($date, $cheie)
{
    return is_array($date) && isset($date[$cheie]) && is_array($date[$cheie]) ? $date[$cheie] : [];
}

// Din ce trimite browserul rămân doar activitățile care există pe site (lista o scrie publicarea): altfel contul ar fi un loc
// gratuit de ținut orice. Ce e deja în cont nu se atinge, chiar dacă o activitate a dispărut între timp de pe site.
function doar_de_pe_site($date)
{
    $iduri = configuratie()['iduri'] ?? [];
    $cunoscute = function ($fel) use ($iduri) { return array_flip(is_array($iduri[$fel] ?? null) ? $iduri[$fel] : []); };
    $povesti = $cunoscute('povesti');
    return ['progres' => ['a' => array_intersect_key(lista_din(lista_din($date, 'progres'), 'a'), $cunoscute('activitati'))],
        'unitati' => array_values(array_intersect(array_filter(lista_din($date, 'unitati'), 'is_string'), $iduri['unitati'] ?? [])),
        'favorite' => array_intersect_key(lista_din($date, 'favorite'), $povesti),
        'pagini' => array_intersect_key(lista_din($date, 'pagini'), $povesti)];
}

function curata_progres($date)
{
    $activitati = [];
    foreach (lista_din(lista_din($date, 'progres'), 'a') as $id => $x) {
        if (!id_activitate($id) || !is_array($x) || count($activitati) >= PROGRES_ACTIVITATI) {
            continue;
        }
        $curat = ['s' => numar_intre($x['s'] ?? 0, 0, 3)];
        $nivel = numar_intre($x['n'] ?? 0, 0, 99);
        if ($nivel > 0) {
            $curat['n'] = $nivel;
        }
        foreach (['p', 'u'] as $k) {
            if (zi_buna($x[$k] ?? null)) {
                $curat[$k] = $x[$k];
            }
        }
        $activitati[(string) $id] = $curat;
    }
    $unitati = [];
    foreach (lista_din($date, 'unitati') as $id) {
        if (is_string($id) && id_activitate($id) && count($unitati) < PROGRES_LISTE) {
            $unitati[$id] = true;
        }
    }
    $curat = ['a' => $activitati, 'unitati' => $unitati];
    foreach (['favorite' => 1, 'pagini' => 999] as $fel => $maxim) {
        $curat[$fel] = [];
        foreach (lista_din($date, $fel) as $id => $x) {
            if (id_activitate($id) && is_array($x) && isset($x[0], $x[1]) && count($curat[$fel]) < PROGRES_LISTE) {
                $curat[$fel][(string) $id] = [numar_intre($x[0], 0, $maxim), numar_intre($x[1], 0, time() + 86400)];
            }
        }
    }
    return $curat;
}

function uneste_progres($unu, $doi)
{
    $x = curata_progres($unu);
    $y = curata_progres($doi);
    $activitati = $x['a'];
    foreach ($y['a'] as $id => $b) {
        $a = $activitati[$id] ?? ['s' => 0];
        $unit = ['s' => max($a['s'], $b['s'])];
        if (isset($a['n']) || isset($b['n'])) {
            $unit['n'] = max($a['n'] ?? 0, $b['n'] ?? 0);
        }
        $prima = array_filter([$a['p'] ?? '', $b['p'] ?? '']);
        $ultima = array_filter([$a['u'] ?? '', $b['u'] ?? '']);
        $activitati[$id] = $unit + ($prima ? ['p' => min($prima)] : []) + ($ultima ? ['u' => max($ultima)] : []);
    }
    $unitati = array_map('strval', array_keys($x['unitati'] + $y['unitati']));
    ksort($activitati, SORT_STRING);
    sort($unitati, SORT_STRING);
    $rezultat = ['v' => 1, 'progres' => ['v' => 1, 'a' => (object) array_slice($activitati, 0, PROGRES_ACTIVITATI, true)],
        'unitati' => array_slice($unitati, 0, PROGRES_LISTE)];
    foreach (['favorite', 'pagini'] as $fel) {
        $amandoua = $x[$fel];
        foreach ($y[$fel] as $id => $b) {
            $a = $amandoua[$id] ?? null;
            if (!$a || $b[1] > $a[1] || ($b[1] === $a[1] && $b[0] > $a[0])) {
                $amandoua[$id] = $b;
            }
        }
        ksort($amandoua, SORT_STRING);
        $rezultat[$fel] = (object) array_slice($amandoua, 0, PROGRES_LISTE, true);
    }
    return $rezultat;
}
