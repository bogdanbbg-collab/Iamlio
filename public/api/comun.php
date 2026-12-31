<?php
// Funcții comune pentru scripturile din api/. Datele stau în api/data/, pe care serverul nu îl servește direct.

const DATA_DIR = __DIR__ . '/data';

header_remove('X-Powered-By'); // versiunea PHP nu interesează pe nimeni
date_default_timezone_set('Europe/Bucharest'); // „azi” pentru statistici înseamnă ziua din România

function data_path($name)
{
    if (!is_dir(DATA_DIR)) {
        mkdir(DATA_DIR, 0750, true);
    }
    return DATA_DIR . '/' . $name;
}

function send_json($code, $body)
{
    if ($code >= 500) {
        record_error('server', isset($body['error']) ? (string) $body['error'] : 'eroare ' . $code, '', 0);
    }
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

// Cheia secretă a serverului (creată la prima nevoie, nu e în repository și nu se urcă prin FTP).
// Se creează o singură dată, sub blocare (două cereri simultane nu pot crea două chei diferite) și prin fișier
// temporar + redenumire (nicio cerere nu poate citi o cheie scrisă pe jumătate).
function secret_key()
{
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }
    $file = data_path('cheie.txt');
    $read = function () use ($file) {
        return is_file($file) ? trim((string) file_get_contents($file)) : '';
    };
    $key = $read();
    if (strlen($key) < 64) {
        $lock = lock_resource('cheie');
        $key = $read();
        if (strlen($key) < 64) {
            $key = bin2hex(random_bytes(32));
            $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
            if (file_put_contents($tmp, $key) !== strlen($key) || !rename($tmp, $file)) {
                @unlink($tmp);
                send_json(500, ['error' => 'serverul nu poate salva cheia (folderul api/data nu se poate scrie)']);
            }
            @chmod($file, 0600);
        }
        flock($lock, LOCK_UN);
        fclose($lock);
    }
    return $cached = $key;
}

function read_json_file($file)
{
    $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : [];
    return is_array($data) ? $data : [];
}

// Un parametru din adresă sau din formular, doar dacă e text („?id[]=x” trimite o listă: contează ca lipsă).
function text_param($source, $name)
{
    return isset($source[$name]) && is_string($source[$name]) ? $source[$name] : '';
}

// ---------- datele care nu se pot reface (citiri, vizite, păreri): copii zilnice și recuperare ----------

const BACKUP_DAYS = 14;
const BACKUP_EVERY = 3600;
const DATA_MAX_BYTES = 8000000;
const DATA_RESCUE_BYTES = 32000000; // unul bun, dar crescut peste măsură, se mai citește o dată până aici, ca scrierea următoare să îl strângă

// Citește api/data/<nume>.json. Dacă fișierul e stricat, NU se pornește de la zero (următoarea scriere ar șterge tot):
// se folosește ultima copie bună, iar fișierul stricat se păstrează alături, pentru verificare.
function load_data($name)
{
    $file = data_path($name . '.json');
    if (!is_file($file)) {
        return [];
    }
    // unul umflat peste măsură nu se citește (ar umple memoria la fiecare cerere): contează ca stricat
    $size = filesize($file);
    $raw = $size <= DATA_MAX_BYTES || ($size <= DATA_RESCUE_BYTES && memory_for($size)) ? file_get_contents($file) : '';
    if ($raw === false) {
        send_json(500, ['error' => 'datele nu pot fi citite acum']);
    }
    $data = json_decode($raw, true);
    if (is_array($data)) {
        return $data;
    }
    $broken = data_path($name . '-stricat-' . gmdate('Y-m-d') . '.json');
    if (!is_file($broken)) {
        @rename($file, $broken);
        record_error('server', $name . '.json era stricat; s-a folosit ultima copie', '', 0);
    }
    $copies = glob(data_path('copii') . '/' . $name . '-*.json') ?: [];
    rsort($copies);
    foreach ($copies as $copy) {
        if (filesize($copy) > DATA_MAX_BYTES) {
            continue; // pusă la loc, ar fi din nou prea mare la cererea următoare, la nesfârșit
        }
        $data = json_decode((string) file_get_contents($copy), true);
        if (is_array($data)) {
            write_json_atomic($file, $data);
            return $data;
        }
    }
    return [];
}

// Încape în memorie un JSON atât de mare, desfăcut? (de vreo 12 ori mai mult decât pe disc)
function memory_for($bytes)
{
    @ini_set('memory_limit', '512M');
    $limit = (string) ini_get('memory_limit');
    $limit = (int) $limit * (['k' => 1024, 'm' => 1048576, 'g' => 1073741824][strtolower(substr($limit, -1))] ?? 1);
    return $limit <= 0 || $limit > 12 * $bytes + 32000000;
}

// Copia zilei (doar totalurile, fără amprente), reîmprospătată cel mult o dată pe oră, păstrată BACKUP_DAYS zile.
function backup_data($name, $data)
{
    $folder = data_path('copii');
    if (!is_dir($folder)) {
        mkdir($folder, 0750, true);
    }
    $now = time();
    $file = $folder . '/' . $name . '-' . gmdate('Y-m-d') . '.json';
    if (is_file($file) && filemtime($file) >= $now - BACKUP_EVERY) {
        return;
    }
    write_json_atomic($file, $data);
    foreach (glob($folder . '/' . $name . '-*.json') ?: [] as $old) {
        if (filemtime($old) < $now - BACKUP_DAYS * 86400) {
            @unlink($old);
        }
    }
}

// Scriere atomică: fișier temporar + rename, ca o eroare să nu lase niciodată un fișier pe jumătate scris.
function write_json_atomic($file, $data)
{
    $json = json_encode($data, JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        return false;
    }
    $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (file_put_contents($tmp, $json, LOCK_EX) !== strlen($json)) {
        @unlink($tmp);
        return false;
    }
    if (!rename($tmp, $file)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

// Blochează (exclusiv) o resursă pe durata unei operații citește-modifică-scrie.
// Cu $wait = false nu așteaptă: întoarce null dacă altă cerere scrie chiar acum (o citire poate merge mai departe,
// fișierele se scriu atomic, deci se citesc mereu întregi).
function lock_resource($name, $wait = true)
{
    $handle = fopen(data_path($name . '.lock'), 'c');
    if ($handle !== false && !$wait) {
        if (flock($handle, LOCK_EX | LOCK_NB)) {
            return $handle;
        }
        fclose($handle);
        return null;
    }
    if ($handle === false || !flock($handle, LOCK_EX)) {
        send_json(500, ['error' => 'serverul este ocupat, încearcă din nou']);
    }
    return $handle;
}

// Amprentă a vizitatorului: HMAC cu cheia secretă, schimbată zilnic. Adresa IP nu se salvează.
function visitor_mark($purpose)
{
    $key = secret_key() . '|' . gmdate('Y-m-d');
    return substr(hash_hmac('sha256', $purpose . '|' . network_of((string) ($_SERVER['REMOTE_ADDR'] ?? '')), $key), 0, 24);
}

// Câte cereri de felul acesta a făcut azi aceeași rețea, cu cea de acum cu tot; 0 = prea multe rețele azi, nu se mai ține minte.
// Un fișier pe zi, mărginit: fără limită, cine schimbă adresa la fiecare cerere l-ar umfla până când serverul nu l-ar mai putea citi.
const MARKS_MAX = 20000;
const MARKS_MAX_BYTES = 5000000;

function count_mark($name, $limit)
{
    $lock = lock_resource('amprente-' . $name);
    $file = data_path('amprente-' . $name . '-' . date('Y-m-d') . '.json');
    if (!is_file($file)) { // zi nouă: amprentele de ieri dispar
        array_map('unlink', glob(data_path('amprente-' . $name . '-') . '*.json') ?: []);
    }
    $marks = is_file($file) && filesize($file) > MARKS_MAX_BYTES ? [] : read_json_file($file);
    $who = visitor_mark($name);
    $count = (int) ($marks[$who] ?? 0) + 1;
    if ($count === 1 && count($marks) >= MARKS_MAX) {
        $count = 0;
    } elseif ($count <= $limit) {
        $marks[$who] = $count;
        write_json_atomic($file, $marks);
    }
    fclose($lock);
    return $count;
}

// Din $wanted (cheie → câte) cât mai poate număra azi rețeaua aceasta, cu cel mult $limit la fiecare cheie. Când lista zilei e plină,
// rețelele noi trec fără să mai fie ținute minte.
function take_quota($name, $wanted, $limit)
{
    if (!$wanted) {
        return [];
    }
    $lock = lock_resource('amprente-' . $name);
    $file = data_path('amprente-' . $name . '-' . date('Y-m-d') . '.json');
    $marks = is_file($file) && filesize($file) > MARKS_MAX_BYTES ? [] : read_json_file($file);
    foreach ($wanted as $key => $n) {
        $who = visitor_mark($name . '|' . $key);
        if (!isset($marks[$who]) && count($marks) >= MARKS_MAX) {
            continue;
        }
        $wanted[$key] = max(0, min($n, $limit - (int) ($marks[$who] ?? 0)));
        $marks[$who] = (int) ($marks[$who] ?? 0) + $wanted[$key];
    }
    write_json_atomic($file, $marks);
    fclose($lock);
    return $wanted;
}

// O pagină de pe alt site nu poate număra, raporta sau vota prin browserele vizitatorilor ei.
function refuse_other_sites()
{
    if (strtolower((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')) === 'cross-site' || (($_SERVER['HTTP_ORIGIN'] ?? '') !== '' && !origine_buna())) {
        send_json(403, ['error' => 'cererea nu vine de pe site']);
    }
}

// Doar familia browserului și tipul dispozitivului (ex. „Safari · telefon”), niciodată textul complet al browserului.
function browser_family()
{
    $agent = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
    $name = 'alt browser';
    foreach (['Edg/' => 'Edge', 'SamsungBrowser' => 'Samsung', 'Firefox/' => 'Firefox', 'FxiOS' => 'Firefox',
              'CriOS' => 'Chrome', 'Chrome/' => 'Chrome', 'Safari/' => 'Safari'] as $needle => $label) {
        if (strpos($agent, $needle) !== false) {
            $name = $label;
            break;
        }
    }
    $device = preg_match('/iPad|Tablet/i', $agent) ? 'tabletă' : (preg_match('/Mobi|iPhone|Android/i', $agent) ? 'telefon' : 'calculator');
    return $name . ' · ' . $device;
}

// ---------- erorile (din browsere și de pe server), pentru panoul de administrare ----------

const ERROR_KEEP_DAYS = 14;
const ERROR_MAX_GROUPS = 200; // separat pentru browsere și pentru server
const ERROR_NETWORKS = 20; // atâtea amprente de rețele ține minte azi o eroare
const ERROR_MAX_PER_DAY = 1000; // la fel: rapoartele trimise din afară nu pot ascunde o eroare a serverului

function clip($text, $length)
{
    $text = trim((string) preg_replace('/\s+/u', ' ', (string) $text));
    if (!function_exists('mb_strlen')) { // extensia mbstring lipsește pe unele servere
        return strlen($text) > $length ? substr($text, 0, $length) . '…' : $text;
    }
    return mb_strlen($text) > $length ? mb_substr($text, 0, $length) . '…' : $text;
}

function recent_error_groups($groups)
{
    $limit = strtotime('-' . ERROR_KEEP_DAYS . ' days');
    return array_filter($groups, function ($g) use ($limit) {
        return is_array($g) && isset($g['ultima']) && strtotime($g['ultima']) >= $limit;
    });
}

// O dată pe zi (la prima vizită): șterge erorile vechi și amprentele de ieri, chiar dacă nu mai apar altele noi.
function clean_old_data()
{
    if ($lock = lock_resource('erori', false)) {
        $data = read_json_file(data_path('erori.json'));
        if (isset($data['grupuri']) && is_array($data['grupuri'])) {
            $data['grupuri'] = (object) array_map(function ($g) { // amprentele țin o zi; rămâne doar câte rețele au fost
                unset($g['amprente']);
                return $g;
            }, recent_error_groups($data['grupuri']));
            write_json_atomic(data_path('erori.json'), $data);
        }
        fclose($lock);
    }
    foreach (glob(data_path('amprente-') . '*.json') ?: [] as $file) {
        if (substr($file, -15, 10) !== date('Y-m-d')) {
            @unlink($file);
        }
    }
    if ($lock = lock_resource('admin-incercari', false)) { // amprentele rețelelor cu intrări greșite în panou
        $file = data_path('admin-incercari.json');
        $data = read_json_file($file);
        if (!empty($data['locuri'])) {
            $data['locuri'] = (object) array_filter($data['locuri'], function ($l) { return is_array($l) && time() - (int) $l[0] < 3600; });
            write_json_atomic($file, $data);
        }
        fclose($lock);
    }
    foreach (glob(data_path('') . '*-stricat-*.json') ?: [] as $file) {
        if (filemtime($file) < time() - BACKUP_DAYS * 86400) {
            @unlink($file);
        }
    }
    // rămase de la versiunile dinainte (panoul cu intrare doar cu parolă, amprentele fără limită): nu mai sunt citite de nimeni
    foreach (['sesiuni', 'autentificare-incercari', 'previzualizare-incercari', 'erori-vizitatori'] as $old) {
        @unlink(data_path($old . '.json'));
    }
    if ($lock = lock_resource('pareri', false)) {
        $data = load_data('pareri');
        if (!empty($data['recente']) && is_array($data['recente'])) {
            $data['recente'] = (object) array_filter($data['recente'], function ($time) {
                return is_int($time) && time() - $time < 86400;
            });
            $data['totaluri'] = (object) ($data['totaluri'] ?? []);
            write_json_atomic(data_path('pareri.json'), $data);
        }
        fclose($lock);
    }
}

// Scoate din textul unei erori adresele poveștilor care nu sunt în bibliotecă: cele personalizate au link secret, cu
// prenumele copilului. Din adresa paginii rămâne doar povestea, fără alți parametri.
function without_private_stories($text)
{
    $public = public_story_ids();
    return preg_replace_callback('#(stories/|\bp/|\bid=|\bprevizualizare[=/])([\w%-]+)#', function ($m) use ($public) {
        return $m[1] . (isset($public[$m[2]]) || $m[2] === 'index' ? $m[2] : 'privata');
    }, (string) $text);
}

// Notează o eroare, grupată după tip, mesaj și loc. Nu așteaptă niciodată după alt proces și nu aruncă erori.
// $sure: raportul e printre primele ale rețelei lui azi, deci se notează și după ERROR_MAX_PER_DAY.
function record_error($type, $message, $source, $line, $page = '', $sure = false)
{
    static $busy = false;
    if ($busy) {
        return false;
    }
    $busy = true;
    $saved = false;
    $handle = @fopen(DATA_DIR . '/erori.lock', 'c');
    if ($handle && flock($handle, LOCK_EX | LOCK_NB)) {
        $file = DATA_DIR . '/erori.json';
        $data = read_json_file($file);
        $today = date('Y-m-d');
        $groups = isset($data['grupuri']) && is_array($data['grupuri']) ? $data['grupuri'] : [];
        $sameDay = isset($data['zi']) && $data['zi'] === $today;
        $daily = ['azi' => $sameDay ? (int) ($data['azi'] ?? 0) : 0, 'azi_server' => $sameDay ? (int) ($data['azi_server'] ?? 0) : 0];
        $counter = $type === 'server' ? 'azi_server' : 'azi';
        if ($sure || $daily[$counter] < ERROR_MAX_PER_DAY) {
            $daily[$counter]++;
            $message = clip($message, 300);
            $source = clip(preg_replace('#^https?://[^/]+/#', '', (string) $source), 160);
            $page = clip(preg_replace('#^https?://[^/]+/#', '', (string) $page), 160);
            $key = substr(sha1($type . '|' . $message . '|' . $source . '|' . (int) $line), 0, 12);
            $now = date('c');
            $group = isset($groups[$key]) && is_array($groups[$key]) ? $groups[$key] : [
                'tip' => $type, 'mesaj' => $message, 'sursa' => $source, 'linie' => (int) $line,
                'numar' => 0, 'retele' => 0, 'prima' => $now, 'pagini' => [], 'browsere' => [],
            ];
            $group['numar']++;
            $group['ultima'] = $now;
            if ($page !== '' && !in_array($page, $group['pagini'], true) && count($group['pagini']) < 5) {
                $group['pagini'][] = $page;
            }
            $family = $type === 'server' ? 'server' : browser_family();
            $group['browsere'][$family] = (isset($group['browsere'][$family]) ? (int) $group['browsere'][$family] : 0) + 1;
            if ($type !== 'server') { // câte rețele au dat de ea în aceeași zi: una singură nu poate părea mai multe
                $marks = isset($group['amprente'][$today]) ? $group['amprente'][$today] : [];
                $mark = visitor_mark('eroare');
                if (!in_array($mark, $marks, true) && count($marks) < ERROR_NETWORKS) {
                    $marks[] = $mark;
                }
                $group['amprente'] = [$today => $marks];
                $group['retele'] = max((int) ($group['retele'] ?? 0), count($marks));
            }
            $groups[$key] = $group;
            $groups = recent_error_groups($groups);
            // când lista e plină ies cele vechi văzute de o singură rețea; cele văzute de mai multe nu pot fi scoase cu rapoarte false
            uasort($groups, function ($a, $b) {
                $many = function ($g) { return ($g['retele'] ?? 0) > 1 ? $g['retele'] : 0; };
                return $many($b) - $many($a) ?: strcmp($b['ultima'], $a['ultima']);
            });
            $left = ['azi' => ERROR_MAX_GROUPS, 'azi_server' => ERROR_MAX_GROUPS];
            $groups = array_filter($groups, function ($g) use (&$left) {
                return $left[($g['tip'] ?? '') === 'server' ? 'azi_server' : 'azi']-- > 0;
            });
            $saved = write_json_atomic($file, ['grupuri' => (object) $groups, 'zi' => $today] + $daily);
        }
        flock($handle, LOCK_UN);
    }
    if ($handle) {
        fclose($handle);
    }
    $busy = false;
    return $saved;
}

// Erorile PHP (avertismente și erori fatale) ajung și ele în panoul de administrare.
set_error_handler(function ($severity, $message, $file, $line) {
    if (error_reporting() & $severity) {
        record_error('server', $message, basename((string) $file), $line, $_SERVER['SCRIPT_NAME'] ?? '');
    }
    return false; // PHP le tratează mai departe, ca de obicei
});
register_shutdown_function(function () {
    $error = error_get_last();
    if ($error && in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR], true)) {
        record_error('server', $error['message'], basename((string) $error['file']), $error['line'], $_SERVER['SCRIPT_NAME'] ?? '');
    }
});

// Se schimbă odată cu parola de administrare (nu și la o publicare obișnuită). Restul despre administrator: paza.php.
function admin_password_id()
{
    $config = read_json_file(data_path('parola.json'));
    return (string) ($config['id'] ?? $config['hash'] ?? '');
}

function pe_https()
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

// Antetul Origin, pus de browser, e chiar al site-ului acestuia?
function origine_buna()
{
    $origine = parse_url((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    $gazda = is_array($origine) && isset($origine['host']) ? $origine['host'] . (isset($origine['port']) ? ':' . $origine['port'] : '') : '';
    return $gazda !== '' && strcasecmp($gazda, (string) ($_SERVER['HTTP_HOST'] ?? '')) === 0;
}

// Rețeaua unei adrese: IPv4 întreagă, IPv6 primele 64 de biți (o singură conexiune primește tot blocul /64).
function network_of($address)
{
    $packed = @inet_pton($address);
    if ($packed !== false && strlen($packed) === 16) {
        if (strpos($packed, str_repeat("\0", 10) . "\xff\xff") === 0) {
            return inet_ntop(substr($packed, 12)); // o adresă IPv4 scrisă ca IPv6 (::ffff:1.2.3.4): altfel toate ar fi o singură rețea
        }
        return bin2hex(substr($packed, 0, 8)) . '::/64';
    }
    return $address;
}

// Poveștile din bibliotecă (stories/index.json). Doar ele se numără și primesc păreri: cele personalizate au
// link secret, care nu trebuie să apară în răspunsurile publice.
function public_story_ids()
{
    $index = read_json_file(__DIR__ . '/../stories/index.json');
    $ids = [];
    foreach (isset($index['stories']) && is_array($index['stories']) ? $index['stories'] : [] as $story) {
        if (is_array($story) && isset($story['id']) && is_string($story['id'])) {
            $ids[$story['id']] = true;
        }
    }
    return $ids;
}
