<?php
// Funcții comune pentru scripturile din api/. Datele stau în api/data/, pe care serverul nu îl servește direct.

const DATA_DIR = __DIR__ . '/data';
const ADMIN_COOKIE = 'iamlio_admin';
const ADMIN_SESSION_SECONDS = 43200; // 12 ore
const ADMIN_MAX_FAILED_PER_HOUR = 10;
const ADMIN_KNOWN_DAYS = 60; // o rețea de pe care administratorul a intrat nu e blocată de încercările altora
const ADMIN_MAX_FAILED_TOTAL_PER_HOUR = 100; // de la toate adresele la un loc (o încercare din multe locuri deodată)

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

// Citește api/data/<nume>.json. Dacă fișierul e stricat, NU se pornește de la zero (următoarea scriere ar șterge tot):
// se folosește ultima copie bună, iar fișierul stricat se păstrează alături, pentru verificare.
function load_data($name)
{
    $file = data_path($name . '.json');
    if (!is_file($file)) {
        return [];
    }
    $raw = file_get_contents($file);
    if ($raw === false) {
        send_json(500, ['error' => 'datele nu pot fi citite acum']);
    }
    $data = json_decode($raw, true);
    if (is_array($data)) {
        return $data;
    }
    $broken = data_path($name . '-stricat-' . gmdate('Y-m-d') . '.json');
    if (!is_file($broken)) {
        @copy($file, $broken);
        record_error('server', $name . '.json era stricat; s-a folosit ultima copie', '', 0);
    }
    $copies = glob(data_path('copii') . '/' . $name . '-*.json') ?: [];
    rsort($copies);
    foreach ($copies as $copy) {
        $data = json_decode((string) file_get_contents($copy), true);
        if (is_array($data)) {
            write_json_atomic($file, $data);
            return $data;
        }
    }
    return [];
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
    return hash_hmac('sha256', $purpose . '|' . ($_SERVER['REMOTE_ADDR'] ?? ''), $key);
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
            $data['grupuri'] = (object) recent_error_groups($data['grupuri']);
            write_json_atomic(data_path('erori.json'), $data);
        }
        fclose($lock);
    }
    if ($lock = lock_resource('erori-vizitatori', false)) {
        $data = read_json_file(data_path('erori-vizitatori.json'));
        if (isset($data['azi']) && $data['azi'] !== date('Y-m-d')) {
            @unlink(data_path('erori-vizitatori.json'));
        }
        fclose($lock);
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
function record_error($type, $message, $source, $line, $page = '')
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
        if ($daily[$counter] < ERROR_MAX_PER_DAY) {
            $daily[$counter]++;
            $message = clip($message, 300);
            $source = clip(preg_replace('#^https?://[^/]+/#', '', (string) $source), 160);
            $page = clip(preg_replace('#^https?://[^/]+/#', '', (string) $page), 160);
            $key = substr(sha1($type . '|' . $message . '|' . $source . '|' . (int) $line), 0, 12);
            $now = date('c');
            $group = isset($groups[$key]) && is_array($groups[$key]) ? $groups[$key] : [
                'tip' => $type, 'mesaj' => $message, 'sursa' => $source, 'linie' => (int) $line,
                'numar' => 0, 'prima' => $now, 'pagini' => [], 'browsere' => [],
            ];
            $group['numar']++;
            $group['ultima'] = $now;
            if ($page !== '' && !in_array($page, $group['pagini'], true) && count($group['pagini']) < 5) {
                $group['pagini'][] = $page;
            }
            $family = $type === 'server' ? 'server' : browser_family();
            $group['browsere'][$family] = (isset($group['browsere'][$family]) ? (int) $group['browsere'][$family] : 0) + 1;
            $groups[$key] = $group;
            $groups = recent_error_groups($groups);
            uasort($groups, function ($a, $b) { return strcmp($b['ultima'], $a['ultima']); });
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

// ---------- administratorul: o singură parolă (secretul ADMIN_PASSWORD din GitHub) ----------
// Pe server stă doar o amprentă cu sare a parolei, în api/data/parola.json. Aceeași sesiune deschide
// panoul de administrare și previzualizarea poveștilor personalizate neaprobate.

function admin_session_valid()
{
    $token = text_param($_COOKIE, ADMIN_COOKIE);
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        return false;
    }
    $sessions = read_json_file(data_path('sesiuni.json'))['sesiuni'] ?? [];
    $session = $sessions[hash('sha256', $token)] ?? null;
    return is_array($session) && (int) ($session[0] ?? 0) > time() && ($session[1] ?? null) === admin_password_id();
}

// Se schimbă odată cu parola (nu și la o publicare obișnuită): o parolă nouă închide toate sesiunile vechi.
function admin_password_id()
{
    $config = read_json_file(data_path('parola.json'));
    return (string) ($config['id'] ?? $config['hash'] ?? '');
}

// Sesiunile stau pe server (doar amprenta codului din cookie), ca „Ieșire” să le închidă cu adevărat.
// $change primește ['sesiuni' => [amprentă => [expiră, parola]], 'retele' => [amprentă => ultima intrare]].
function update_sessions($change)
{
    $lock = lock_resource('sesiuni');
    $file = data_path('sesiuni.json');
    $data = read_json_file($file) + ['sesiuni' => [], 'retele' => []];
    $now = time();
    $data['sesiuni'] = array_filter($data['sesiuni'], function ($s) use ($now) { return is_array($s) && $s[0] > $now; });
    $data['retele'] = array_filter($data['retele'], function ($t) use ($now) { return $t > $now - ADMIN_KNOWN_DAYS * 86400; });
    $data = $change($data);
    $saved = write_json_atomic($file, ['sesiuni' => (object) $data['sesiuni'], 'retele' => (object) $data['retele']]);
    @chmod($file, 0600);
    fclose($lock);
    if (!$saved) {
        send_json(500, ['error' => 'sesiunea nu a putut fi salvată']);
    }
}

function admin_password_ok($password)
{
    $config = read_json_file(data_path('parola.json'));
    if (empty($config['salt']) || empty($config['hash']) || $password === '') {
        return false;
    }
    if (($config['alg'] ?? '') === 'pbkdf2-sha256') {
        $iterations = max(1, min((int) ($config['iter'] ?? 0), 2000000));
        $hash = hash_pbkdf2('sha256', $password, (string) $config['salt'], $iterations, 64);
        return hash_equals((string) $config['hash'], $hash);
    }
    // formatul vechi (o singură amprentă SHA-256), până la următoarea publicare
    return hash_equals((string) $config['hash'], hash('sha256', $config['salt'] . $password));
}

function admin_cookie($value, $expires)
{
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
    setcookie(ADMIN_COOKIE, $value, [
        'expires' => $expires, 'path' => '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Strict',
    ]);
}

// POST parola=… → sesiune de 12 ore. Limită de încercări greșite pe adresă, ca parola să nu poată fi ghicită.
function admin_login()
{
    $lock = lock_resource('autentificare');
    $file = data_path('autentificare-incercari.json');
    $now = time();
    $attempts = array_filter(read_json_file($file), function ($entry) use ($now) {
        return is_array($entry) && isset($entry[0], $entry[1]) && $now - $entry[0] < 3600;
    });
    // amprenta nu se schimbă la miezul nopții (ca limita să nu se reseteze), iar o adresă IPv6 contează după
    // rețeaua ei (/64), nu după fiecare adresă din ea
    $who = hash_hmac('sha256', 'autentificare|' . network_of((string) ($_SERVER['REMOTE_ADDR'] ?? '')), secret_key());
    $failed = isset($attempts[$who]) ? (int) $attempts[$who][1] : 0;
    $failedEverywhere = array_sum(array_map(function ($entry) { return (int) $entry[1]; }, $attempts));
    $known = isset(read_json_file(data_path('sesiuni.json'))['retele'][$who]);
    if ($failed >= ADMIN_MAX_FAILED_PER_HOUR || (!$known && $failedEverywhere >= ADMIN_MAX_FAILED_TOTAL_PER_HOUR)) {
        send_json(429, ['error' => 'prea multe încercări; mai încearcă peste o oră']);
    }
    if (!admin_password_ok(text_param($_POST, 'parola'))) {
        $attempts[$who] = [isset($attempts[$who]) ? $attempts[$who][0] : $now, $failed + 1];
        write_json_atomic($file, (object) $attempts);
        flock($lock, LOCK_UN); // așteptarea de mai jos nu ține pe loc alte cereri (de ex. administratorul real)
        sleep(1);
        send_json(401, ['error' => 'parolă greșită']);
    }
    $expires = $now + ADMIN_SESSION_SECONDS;
    $token = bin2hex(random_bytes(32));
    update_sessions(function ($data) use ($token, $expires, $who, $now) {
        $data['sesiuni'][hash('sha256', $token)] = [$expires, admin_password_id()];
        $data['retele'][$who] = $now;
        return $data;
    });
    admin_cookie($token, $expires);
    send_json(200, ['autentificat' => true]);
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

function admin_logout()
{
    if (admin_session_valid()) {
        update_sessions(function ($data) {
            unset($data['sesiuni'][hash('sha256', text_param($_COOKIE, ADMIN_COOKIE))]);
            return $data;
        });
    }
    admin_cookie('', time() - 3600);
    send_json(200, ['autentificat' => false]);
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
