<?php
// Paza panoului de administrare: intrarea în doi pași, sesiunile, dispozitivele cunoscute, limitele de încercări, semnul
// anti-CSRF și jurnalul. Contractul: planificare/admin/SPEC.md. Fișierul nu răspunde singur la nimic.
//
// Din secretele GitHub ajung aici, la publicare (scripts/stories.py), în api/data/parola.json: amprentele parolei (ADMIN_PASSWORD) și
// ale codului de activare (ADMIN_ACTIVARE), plus adresa pentru avertizări (ADMIN_EMAIL). Codul de activare se cere o singură
// dată, când se leagă telefonul. Un ADMIN_ACTIVARE nou dezleagă telefonul: așa se intră din nou dacă s-au pierdut și telefonul, și
// codurile de rezervă.
//
// În api/data/: admin-sesiuni.json (amprente, nu coduri) · admin-pas2.php (cheia telefonului; începe cu „exit”, deci cerut din
// browser nu arată nimic) · admin-incercari.json · admin-jurnal.log (doar se adaugă) · admin-greseli.json (câte intrări greșite, pe ore).
require_once __DIR__ . '/comun.php';

const PANOU_NEFOLOSIT = 1800;      // 30 de minute fără nicio cerere
const PANOU_MAXIM = 43200;         // 12 ore, orice ar fi
const PANOU_LEGARE = 900;          // cât are omul să-și lege telefonul după parolă și codul de activare
const DISPOZITIV_ZILE = 180;
const DISPOZITIVE_MAXIM = 20;
const GRESELI_RETEA = 10;          // pe oră
const GRESELI_DISPOZITIV = 10;     // pe oră, pentru un dispozitiv cunoscut: greșelile altora nu îl opresc
const GRESELI_TOTAL = 40;          // pe oră, de pe toate rețelele necunoscute la un loc
const GRESELI_TOTAL_NELEGAT = 400; // până se leagă telefonul nu există încă dispozitiv cunoscut sau cod de rezervă: străinii nu pot ține ușa închisă
const GRESELI_ORE = 336;           // atâtea rânduri „intrări greșite”, unul pe oră
const GRESELI_MAIL = 10;           // de la atâtea pe oră se trimite un mail
const JURNAL_OCTETI = 1000000;

// ---------- cine e administratorul (loc pentru roluri: azi unul singur, cu toate drepturile) ----------

const ROLURI = ['proprietar' => ['*']];

function are_voie($sesiune, $ce)
{
    $drepturi = ROLURI[$sesiune['rol'] ?? ''] ?? [];
    return in_array('*', $drepturi, true) || in_array($ce, $drepturi, true);
}

function paza_config()
{
    static $config = null;
    if ($config === null) {
        $config = read_json_file(data_path('parola.json'));
    }
    return $config;
}

// Ce secrete lipsesc; cât timp lipsește ceva, panoul nu arată și nu primește nimic.
function lipsuri_panou()
{
    $config = paza_config();
    $lipsa = [];
    if (empty($config['hash']) || empty($config['salt'])) {
        $lipsa[] = 'ADMIN_PASSWORD';
    }
    if (empty($config['activare']['hash']) || empty($config['activare']['salt']) || empty($config['activare']['id'])) {
        $lipsa[] = 'ADMIN_ACTIVARE';
    }
    return $lipsa;
}

function amprenta_buna($valoare, $amprenta)
{
    $repetari = max(100000, min((int) ($amprenta['iter'] ?? 0), 2000000));
    $hash = hash_pbkdf2('sha256', (string) $valoare, (string) ($amprenta['salt'] ?? ''), $repetari, 64);
    return !empty($amprenta['hash']) && $valoare !== '' && hash_equals((string) $amprenta['hash'], $hash);
}

// Codul de activare se poate scrie cu spații sau liniuțe, cu litere mari sau mici.
function activare_buna($cod)
{
    return amprenta_buna(preg_replace('/[\s-]+/', '', strtolower($cod)), paza_config()['activare'] ?? []);
}

// ---------- sesiunile ----------

function nume_cookie_panou($stiut = false)
{
    return (pe_https() ? '__Host-' : '') . ($stiut ? 'iamlio-panou-stiut' : 'iamlio-panou');
}

function pune_cookie_panou($nume, $valoare, $expira)
{
    setcookie($nume, $valoare, ['expires' => $expira, 'path' => '/', 'secure' => pe_https(), 'httponly' => true, 'samesite' => 'Strict']);
}

function cod_din_cookie($nume)
{
    $cod = text_param($_COOKIE, $nume);
    return preg_match('/^[a-f0-9]{64}$/D', $cod) ? $cod : '';
}

function sesiuni_panou()
{
    return read_json_file(data_path('admin-sesiuni.json')) + ['sesiuni' => [], 'dispozitive' => []];
}

// Valabilă acum? Parola sau codul de activare schimbate o închid; la fel, 30 de minute de nefolosire sau 12 ore de la intrare.
function sesiune_valabila($s, $acum)
{
    return is_array($s) && (int) ($s['expira'] ?? 0) > $acum && (int) ($s['vazut'] ?? 0) > $acum - PANOU_NEFOLOSIT
        && ($s['cheie'] ?? null) === cheia_secretelor();
}

function cheia_secretelor()
{
    return hash('sha256', admin_password_id() . '|' . (paza_config()['activare']['id'] ?? ''));
}

function schimba_sesiunile($schimba)
{
    $lacat = lock_resource('admin-sesiuni');
    $acum = time();
    $date = sesiuni_panou();
    $date['sesiuni'] = array_filter($date['sesiuni'], function ($s) use ($acum) { return sesiune_valabila($s, $acum); });
    $date['dispozitive'] = array_filter($date['dispozitive'], function ($d) use ($acum) {
        return is_array($d) && (int) ($d['vazut'] ?? 0) > $acum - DISPOZITIV_ZILE * 86400;
    });
    $date = $schimba($date);
    $fisier = data_path('admin-sesiuni.json');
    $scris = write_json_atomic($fisier, ['sesiuni' => (object) $date['sesiuni'], 'dispozitive' => (object) $date['dispozitive']]);
    @chmod($fisier, 0600);
    fclose($lacat);
    if (!$scris) {
        send_json(500, ['error' => 'Sesiunea nu a putut fi salvată.']);
    }
}

// Sesiunea cererii: rândul ei + „amprenta”, sau null. $fel: „complet” (panoul) sau „legare” (doar legarea telefonului).
function sesiune_panou($fel = 'complet')
{
    $cod = cod_din_cookie(nume_cookie_panou());
    if ($cod === '' || lipsuri_panou()) {
        return null;
    }
    $amprenta = hash('sha256', $cod);
    $s = sesiuni_panou()['sesiuni'][$amprenta] ?? null;
    if (!sesiune_valabila($s, time()) || $s['fel'] !== $fel || ($fel === 'complet' && !telefon_legat())) {
        return null;
    }
    return ['amprenta' => $amprenta] + $s;
}

// Panoul (nu o vizită pe site) e folosit chiar acum. Se scrie cel mult o dată pe minut.
function sesiune_folosita($s)
{
    if (time() - (int) $s['vazut'] < 60) {
        return;
    }
    schimba_sesiunile(function ($date) use ($s) {
        if (isset($date['sesiuni'][$s['amprenta']])) {
            $date['sesiuni'][$s['amprenta']]['vazut'] = time();
        }
        return $date;
    });
}

function cere_panou()
{
    $s = sesiune_panou();
    if (!$s) {
        send_json(401, ['error' => 'Autentificare necesară.']);
    }
    sesiune_folosita($s);
    return $s;
}

// Cod nou la fiecare pas: cel de dinainte nu mai deschide nimic, chiar dacă l-a văzut cineva.
function deschide_sesiunea($fel, $dispozitiv = null)
{
    $cod = bin2hex(random_bytes(32));
    $vechi = cod_din_cookie(nume_cookie_panou());
    $acum = time();
    $expira = $acum + ($fel === 'complet' ? PANOU_MAXIM : PANOU_LEGARE);
    schimba_sesiunile(function ($date) use ($cod, $vechi, $fel, $acum, $expira, $dispozitiv) {
        unset($date['sesiuni'][hash('sha256', $vechi)]);
        $date['sesiuni'][hash('sha256', $cod)] = ['id' => bin2hex(random_bytes(6)), 'fel' => $fel, 'rol' => 'proprietar', 'creat' => $acum, 'vazut' => $acum,
            'expira' => $expira, 'cheie' => cheia_secretelor(), 'semn' => bin2hex(random_bytes(24)), 'browser' => browser_family()];
        if ($dispozitiv !== null) {
            $date['dispozitive'][$dispozitiv] = ['vazut' => $acum];
            uasort($date['dispozitive'], function ($a, $b) { return $b['vazut'] - $a['vazut']; });
            $date['dispozitive'] = array_slice($date['dispozitive'], 0, DISPOZITIVE_MAXIM, true);
        }
        return $date;
    });
    pune_cookie_panou(nume_cookie_panou(), $cod, $expira);
    $_COOKIE[nume_cookie_panou()] = $cod;
    return sesiune_panou($fel);
}

function inchide_sesiunea()
{
    $cod = cod_din_cookie(nume_cookie_panou());
    if ($cod !== '') {
        schimba_sesiunile(function ($date) use ($cod) {
            unset($date['sesiuni'][hash('sha256', $cod)]);
            return $date;
        });
    }
    pune_cookie_panou(nume_cookie_panou(), '', time() - 3600);
}

// Amprenta unui dispozitiv de pe care s-a mai intrat până la capăt; '' = necunoscut. Nu deschide nimic singur.
function dispozitiv_panou()
{
    $cod = cod_din_cookie(nume_cookie_panou(true));
    $amprenta = $cod === '' ? '' : hash('sha256', $cod);
    $stiut = $amprenta === '' ? null : (sesiuni_panou()['dispozitive'][$amprenta] ?? null);
    return $stiut && (int) $stiut['vazut'] > time() - DISPOZITIV_ZILE * 86400 ? $amprenta : '';
}

// Browserul administratorului: vizitele lui pe site nu se numără, nici după ce sesiunea a expirat.
function e_administrator()
{
    if (cod_din_cookie(nume_cookie_panou()) === '' && cod_din_cookie(nume_cookie_panou(true)) === '') {
        return false;
    }
    return dispozitiv_panou() !== '' || sesiune_panou() !== null;
}

// ---------- telefonul (TOTP, RFC 6238: SHA-1, 6 cifre, 30 de secunde) ----------

const PAS2_INCEPUT = "<?php exit; ?>\n";

function pas2()
{
    $text = (string) @file_get_contents(data_path('admin-pas2.php'));
    $date = strpos($text, PAS2_INCEPUT) === 0 ? json_decode(substr($text, strlen(PAS2_INCEPUT)), true) : null;
    return is_array($date) ? $date : [];
}

function scrie_pas2($date)
{
    $fisier = data_path('admin-pas2.php');
    $temporar = $fisier . '.' . bin2hex(random_bytes(4)) . '.tmp';
    $text = PAS2_INCEPUT . json_encode($date);
    if (file_put_contents($temporar, $text) !== strlen($text) || !chmod($temporar, 0600) || !rename($temporar, $fisier)) {
        @unlink($temporar);
        send_json(500, ['error' => 'Legătura cu telefonul nu a putut fi salvată.']);
    }
}

// Legat pentru codul de activare de acum: un ADMIN_ACTIVARE nou cere din nou legarea.
function telefon_legat()
{
    $p = pas2();
    return !empty($p['secret']) && ($p['activare'] ?? null) === (paza_config()['activare']['id'] ?? '');
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function secret_totp()
{
    $secret = '';
    for ($i = 0; $i < 32; $i++) { // 160 de biți
        $secret .= BASE32[random_int(0, 31)];
    }
    return $secret;
}

function din_base32($text)
{
    $biti = '';
    foreach (str_split($text) as $litera) {
        $biti .= str_pad(decbin((int) strpos(BASE32, $litera)), 5, '0', STR_PAD_LEFT);
    }
    $octeti = '';
    foreach (str_split($biti, 8) as $octet) {
        $octeti .= strlen($octet) === 8 ? chr(bindec($octet)) : '';
    }
    return $octeti;
}

function cod_totp($secret, $pas)
{
    $h = hash_hmac('sha1', pack('N2', intdiv($pas, 4294967296), $pas % 4294967296), din_base32($secret), true);
    $de_la = ord($h[19]) & 15;
    $numar = unpack('N', substr($h, $de_la, 4))[1] & 0x7fffffff;
    return str_pad((string) ($numar % 1000000), 6, '0', STR_PAD_LEFT);
}

// Pasul de timp al codului (acum, cel dinainte sau cel de după: ceasurile nu sunt la fel); 0 = greșit sau deja folosit.
function pas_totp($secret, $cod, $ultimul)
{
    $acum = intdiv(time(), 30);
    $gasit = 0;
    foreach ([$acum - 1, $acum, $acum + 1] as $pas) {
        if (hash_equals(cod_totp($secret, $pas), $cod) && $pas > $ultimul) {
            $gasit = $pas;
        }
    }
    return $gasit;
}

function e_cod_de_rezerva($cod)
{
    return (bool) preg_match('/^[A-Z2-7]{12}$/D', cod_curat($cod));
}

function cod_curat($cod)
{
    return strtoupper(preg_replace('/[\s-]+/', '', $cod));
}

function amprenta_rezerva($cod)
{
    return hash_hmac('sha256', 'cod-de-rezerva|' . cod_curat($cod), secret_key());
}

// Un cod de rezervă adevărat, nefolosit. Nu îl consumă.
function rezerva_stiuta($cod)
{
    return e_cod_de_rezerva($cod) && in_array(amprenta_rezerva($cod), pas2()['coduri'] ?? [], true);
}

function coduri_noi()
{
    $coduri = [];
    for ($i = 0; $i < 10; $i++) {
        $coduri[] = rtrim(chunk_split(substr(secret_totp(), 0, 12), 4, '-'), '-');
    }
    return $coduri;
}

// Codul de pe telefon sau unul de rezervă, o singură dată fiecare. $consuma = false: parola era greșită, deci codul rămâne bun.
function pas2_bun($cod, $consuma)
{
    $lacat = lock_resource('admin-pas2');
    $p = pas2();
    $curat = cod_curat($cod);
    $bun = '';
    if (!empty($p['secret'])) {
        $pas = preg_match('/^\d{6}$/D', $curat) ? pas_totp($p['secret'], $curat, (int) ($p['ultimul'] ?? 0)) : 0;
        $rezerva = array_search(amprenta_rezerva($curat), $p['coduri'] ?? [], true);
        if ($pas) {
            $p['ultimul'] = $pas;
            $bun = 'telefon';
        } elseif ($rezerva !== false) {
            array_splice($p['coduri'], $rezerva, 1);
            $bun = 'rezerva';
        }
        if ($bun !== '' && $consuma) {
            scrie_pas2($p);
        }
    }
    fclose($lacat);
    return $consuma ? $bun : '';
}

// ---------- limitele de încercări ----------

// Numără încercarea dinainte de a o verifica (o sută deodată nu trec împreună). Întoarce o funcție care o șterge, dacă a fost bună.
// Un dispozitiv cunoscut are doar limita lui, iar un cod de rezervă adevărat (60 de biți) nu intră la limita totală: nimeni nu îl
// poate ține pe proprietar pe dinafară umplând limitele de pe alte rețele. Unul doar scris ca un cod de rezervă intră la total.
function numara_incercarea($cu_rezerva = false, $in_panou = false)
{
    $lacat = lock_resource('admin-incercari');
    $fisier = data_path('admin-incercari.json');
    $acum = time();
    $date = read_json_file($fisier);
    if (($date['cheie'] ?? '') !== cheia_secretelor()) {
        $date = ['cheie' => cheia_secretelor()]; // altă parolă: încercările vechi nu mai contează
    }
    $locuri = array_filter($date['locuri'] ?? [], function ($l) use ($acum) { return is_array($l) && $acum - (int) $l[0] < 3600; });
    $dispozitiv = $in_panou ? hash('sha256', cod_din_cookie(nume_cookie_panou())) : dispozitiv_panou();
    $limite = $dispozitiv !== '' ? ['d' . substr($dispozitiv, 0, 24) => GRESELI_DISPOZITIV]
        : ['r' . substr(hash_hmac('sha256', 'panou|' . network_of((string) ($_SERVER['REMOTE_ADDR'] ?? '')), secret_key()), 0, 24) => GRESELI_RETEA]
            + ($cu_rezerva ? [] : ['total' => telefon_legat() ? GRESELI_TOTAL : GRESELI_TOTAL_NELEGAT]);
    foreach ($limite as $loc => $maxim) {
        if ((int) ($locuri[$loc][1] ?? 0) >= $maxim) {
            header('Retry-After: 3600');
            send_json(429, ['error' => 'Prea multe încercări; mai încearcă peste o oră.']);
        }
    }
    foreach (array_keys($limite) as $loc) {
        $locuri[$loc] = [$locuri[$loc][0] ?? $acum, (int) ($locuri[$loc][1] ?? 0) + 1];
    }
    if (count($locuri) > 2000) {
        uasort($locuri, function ($a, $b) { return $b[1] - $a[1]; });
        $locuri = array_slice($locuri, 0, 2000, true);
    }
    write_json_atomic($fisier, ['locuri' => $locuri] + $date);
    fclose($lacat);
    return function ($buna) use ($fisier, $limite) {
        if (!$buna) {
            dupa_o_greseala($fisier);
            return;
        }
        $lacat = lock_resource('admin-incercari');
        $date = read_json_file($fisier);
        foreach (array_keys($limite) as $loc) {
            if ($loc === 'total') {
                $date['locuri'][$loc][1] = max(0, (int) ($date['locuri'][$loc][1] ?? 0) - 1);
            } else {
                unset($date['locuri'][$loc]);
            }
        }
        write_json_atomic($fisier, $date);
        fclose($lacat);
    };
}

// La legarea telefonului, limita totală coboară: greșelile strânse sub limita largă de dinainte nu se mai socotesc.
function uita_totalul()
{
    $lacat = lock_resource('admin-incercari');
    $fisier = data_path('admin-incercari.json');
    $date = read_json_file($fisier);
    unset($date['locuri']['total']);
    write_json_atomic($fisier, $date);
    fclose($lacat);
}

// Întârzierea crește cu greșelile, iar de la GRESELI_MAIL pe oră pleacă un mail (cel mult unul la șase ore).
function dupa_o_greseala($fisier)
{
    $lacat = lock_resource('admin-incercari');
    $date = read_json_file($fisier);
    $cate = array_sum(array_map(function ($loc, $l) { return $loc === 'total' ? 0 : (int) $l[1]; }, array_keys($date['locuri'] ?? []), $date['locuri'] ?? []));
    $mail = $cate >= GRESELI_MAIL && time() - (int) ($date['mail'] ?? 0) > 21600;
    if ($mail) {
        $date['mail'] = time();
        write_json_atomic($fisier, $date);
    }
    fclose($lacat); // așteptarea nu ține pe loc alte cereri
    if ($mail) {
        dupa_raspuns(function () use ($cate) { avertizeaza('incercari', (string) $cate); });
    }
    usleep(1000000 + min(1500000, 150000 * $cate));
}

// Ce e de făcut după ce răspunsul a plecat (mailurile): vizitatorul nu așteaptă, iar durata nu spune nimic.
function dupa_raspuns($treaba = null)
{
    static $treburi = [];
    if ($treaba !== null) {
        $treburi[] = $treaba;
    }
    return $treburi;
}

function avertizeaza($ce, $detaliu)
{
    $catre = (string) (paza_config()['email'] ?? '');
    if ($catre === '') {
        return;
    }
    require_once __DIR__ . '/mailuri.php';
    try {
        livreaza($catre, mail_scris('panou-' . $ce, ['detaliu' => $detaliu, 'timp' => time()], ''));
    } catch (Throwable $e) {
        record_error('server', 'Mail: avertizarea panoului nu a plecat', 'paza.php', 0);
    }
}

// ---------- cererile care schimbă ceva ----------

function camp_panou($date, $nume, $maxim = 300)
{
    return isset($date[$nume]) && is_string($date[$nume]) && strlen($date[$nume]) <= $maxim ? $date[$nume] : '';
}

// POST cu JSON, antetul X-Iamlio și Origin de pe site: o altă pagină nu poate face o astfel de cerere fără voia noastră.
function corp_panou()
{
    $tip = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if (($_SERVER['HTTP_X_IAMLIO'] ?? '') !== '1' || $tip !== 'application/json' || !origine_buna()) {
        send_json(403, ['error' => 'Cererea nu vine din panou.']);
    }
    $corp = (string) file_get_contents('php://input', false, null, 0, 4001);
    $date = strlen($corp) > 4000 ? null : json_decode($corp, true, 4);
    if (!is_array($date)) {
        send_json(400, ['error' => 'Cererea nu poate fi citită.']);
    }
    return $date;
}

// Semnul sesiunii, cerut la fiecare acțiune.
function cere_semn($s)
{
    if (!hash_equals((string) $s['semn'], (string) ($_SERVER['HTTP_X_SEMN'] ?? ''))) {
        send_json(403, ['error' => 'Panoul s-a schimbat între timp; reîncarcă pagina.']);
    }
}

// Acțiunile grave cer din nou parola și un cod nou: cine găsește calculatorul deschis nu poate face nimic ireversibil.
function cere_din_nou($date)
{
    $gata = numara_incercarea(false, true);
    $parola = amprenta_buna(camp_panou($date, 'parola'), paza_config());
    $buna = pas2_bun(camp_panou($date, 'cod', 40), $parola) !== '' && $parola;
    $gata($buna);
    if (!$buna) {
        fapta_panou(null, 'parola sau codul nu s-au potrivit');
        send_json(403, ['error' => 'Parola sau codul nu se potrivesc. Un cod merge o singură dată: așteaptă-l pe următorul.', 'din_nou' => true]);
    }
}

// ---------- jurnalul: doar se adaugă; nicio adresă întreagă, nicio parolă, niciun cod ----------

// Aici ajung doar faptele cuiva care a intrat. Greșelile străinilor stau separat (noteaza_greseala): nu îl pot umple.
function jurnal_panou($fapt, $detaliu = '', $reusit = true)
{
    $fisier = data_path('admin-jurnal.log');
    if (is_file($fisier) && filesize($fisier) > JURNAL_OCTETI) {
        @rename($fisier, data_path('admin-jurnal-vechi.log')); // două fișiere: cel puțin 1 MB de istoric, cel mult 2
    }
    $rand = json_encode(['t' => time(), 'fapt' => $fapt, 'detaliu' => clip($detaliu, 160), 'de_pe' => browser_family(), 'reusit' => $reusit],
        JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    @file_put_contents($fisier, $rand . "\n", FILE_APPEND | LOCK_EX);
    @chmod($fisier, 0600);
}

// O acțiune se scrie în jurnal odată cu răspunsul ei, deci cu rezultatul adevărat: reușită sau refuzată. Primul apel o anunță;
// următoarele (cu null) îi pot adăuga detaliul.
function fapta_panou($fapt, $detaliu = null)
{
    static $fapta = null;
    if ($fapt !== null && $fapta === null) {
        $scrie = function () use (&$fapta) {
            if ($fapta) {
                $cod = http_response_code();
                jurnal_panou($fapta[0], $fapta[1], $cod === false || $cod < 400);
                $fapta = false;
            }
        };
        header_register_callback($scrie); // când pleacă răspunsul, înainte de ce se face după el
        register_shutdown_function($scrie);
        $fapta = [$fapt, ''];
    }
    if ($detaliu !== null && $fapta) {
        $fapta[1] = $detaliu;
    }
}

// Intrările greșite: un singur rând pe oră, cu numărul lor.
function noteaza_greseala()
{
    $lacat = lock_resource('admin-greseli');
    $fisier = data_path('admin-greseli.json');
    $ore = read_json_file($fisier);
    $ora = date('Y-m-d H');
    $ore[$ora] = ['t' => time(), 'n' => (int) ($ore[$ora]['n'] ?? 0) + 1];
    ksort($ore);
    write_json_atomic($fisier, array_slice($ore, -GRESELI_ORE, null, true));
    fclose($lacat);
}

function citeste_jurnalul($cate = 200)
{
    $randuri = [];
    foreach (['admin-jurnal.log', 'admin-jurnal-vechi.log'] as $nume) {
        $linii = is_file(data_path($nume)) ? file(data_path($nume), FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) : [];
        foreach (array_reverse($linii) as $linie) {
            $rand = json_decode($linie, true);
            if (is_array($rand) && count($randuri) < $cate) {
                $randuri[] = $rand;
            }
        }
    }
    return $randuri;
}

function citeste_greselile()
{
    return array_map(function ($g) { return ['t' => (int) $g['t'], 'n' => (int) $g['n']]; }, array_reverse(array_values(read_json_file(data_path('admin-greseli.json')))));
}
