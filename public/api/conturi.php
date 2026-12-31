<?php
// Comun pentru conturi și abonament: modul (oprit/proba/pornit), secretele, sesiunea, protecția cererilor, dreptul de acces.
// Contractul: planificare/conturi/SPEC.md. Fișierul nu răspunde singur la nimic; e inclus de cont.php, abonament.php etc.
require_once __DIR__ . '/baza.php';

const SESIUNE_SECUNDE = 2592000; // 30 de zile
const PROBA_COOKIE = 'iamlio_proba';
const PROBA_UI_COOKIE = 'iamlio_proba_ui';
const PROBA_COOKIE_SECUNDE = 2592000;
const RAGAZ_PLATA = 604800;      // o plată eșuată: 7 zile în care totul rămâne deschis
const RAGAZ_VESTI = 259200;      // abonament care se reînnoiește, dar Stripe încă nu ne-a spus: 3 zile
const RETRAGERE_ZILE = 14;
const PROBA_TINUTA = 63072000;   // 24 de luni

// ---------- modul și secretele (scrise la publicare de scripts/abonament.py) ----------

function configuratie()
{
    static $config = null;
    if ($config === null) {
        $config = read_json_file(DATA_DIR . '/abonament.json');
    }
    return $config;
}

function mod_abonament()
{
    $mod = configuratie()['mod'] ?? 'oprit';
    return is_file(DATA_DIR . '/abonament-pornit') && in_array($mod, ['proba', 'pornit'], true) ? $mod : 'oprit';
}

function secret($nume)
{
    static $secrete = null;
    if ($secrete === null) {
        $citite = is_file(DATA_DIR . '/secrete.php') ? include DATA_DIR . '/secrete.php' : [];
        $secrete = is_array($citite) ? $citite : [];
    }
    return isset($secrete[$nume]) && is_string($secrete[$nume]) ? $secrete[$nume] : '';
}

// Adresa site-ului vine din configurație, niciodată din cerere: altfel cineva ar putea pune adresa lui în mailul de resetare.
function adresa_site($cale = '')
{
    return rtrim((string) (configuratie()['site'] ?? 'https://iamlio.ro'), '/') . '/' . $cale;
}

function pe_https()
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function pune_cookie($nume, $valoare, $expira, $ascuns = true, $samesite = 'Lax')
{
    setcookie($nume, $valoare, ['expires' => $expira, 'path' => '/', 'secure' => pe_https(), 'httponly' => $ascuns, 'samesite' => $samesite]);
}

// ---------- proba: doar cine a apăsat „Intră în proba abonamentului” în panoul de administrare ----------

function semnatura_proba($expira)
{
    return hash_hmac('sha256', 'proba-abonament|' . $expira . '|' . admin_password_id(), cheie_conturi());
}

function in_proba()
{
    if (!preg_match('/^(\d{10})\.([a-f0-9]{64})$/', text_param($_COOKIE, PROBA_COOKIE), $m)) {
        return false;
    }
    return (int) $m[1] > time() && hash_equals(semnatura_proba($m[1]), $m[2]);
}

// Conturile și încuietorile există pentru cererea asta?
function conturi_active()
{
    $mod = mod_abonament();
    return $mod === 'pornit' || ($mod === 'proba' && in_proba());
}

// ---------- răspunsuri ----------

// $dupa: treaba care nu trebuie așteptată de vizitator (trimiterea mailurilor). Se face după ce răspunsul a plecat.
function raspunde($cod, $corp, $dupa = null)
{
    $text = json_encode($corp, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    http_response_code($cod);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: private, no-store');
    header('X-LiteSpeed-Cache-Control: no-cache');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    if ($dupa !== null) {
        ignore_user_abort(true);
    }
    echo $text;
    if ($dupa !== null) {
        trimite_acum();
        try {
            $dupa();
        } catch (Throwable $e) {
            noteaza_eroare($e);
        }
    }
    exit;
}

// Răspunsul pleacă la vizitator, iar scriptul merge mai departe.
function trimite_acum()
{
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
        return;
    }
    if (function_exists('litespeed_finish_request')) {
        litespeed_finish_request();
        return;
    }
    if (!headers_sent() && ob_get_level() > 0 && ob_get_length() !== false && !ini_get('zlib.output_compression')) {
        header('Content-Length: ' . ob_get_length());
        header('Connection: close');
    }
    while (ob_get_level() > 0) {
        ob_end_flush();
    }
    flush();
}

function eroare($cod, $eroare, $mesaj, $camp = '')
{
    raspunde($cod, ['eroare' => $eroare, 'mesaj' => $mesaj] + ($camp === '' ? [] : ['camp' => $camp]));
}

// În panoul de administrare ajung felul erorii și locul, nu textul ei: ar putea avea date despre server sau despre cineva.
function noteaza_eroare($e)
{
    if ($e instanceof EroareSeif) {
        $fel = 'Conturi: ' . $e->getMessage();
    } else {
        $fel = $e instanceof EroareStripe ? 'Stripe: ' . $e->cod : get_class($e) . ' ' . $e->getCode();
    }
    record_error('server', $fel, basename($e->getFile()), $e->getLine(), $_SERVER['SCRIPT_NAME'] ?? '');
}

class EroareStripe extends RuntimeException
{
    public $cod;
    public $http;

    public function __construct($cod, $http)
    {
        parent::__construct('Stripe: ' . $cod);
        $this->cod = $cod;
        $this->http = $http;
    }
}

// Începutul fiecărui fișier din API: erorile nu ajung la vizitator, iar în `oprit` nu există nimic aici.
// $cu_baza = false: merge și când serverului îi lipsește ceva pentru conturi (partea gratuită nu depinde de ele).
function porneste_api($cu_proba = true, $cu_baza = true)
{
    ini_set('display_errors', '0');
    ob_start();
    set_exception_handler(function ($e) {
        noteaza_eroare($e);
        if (!headers_sent()) {
            while (ob_get_level() > 0) {
                ob_end_clean();
            }
            ob_start();
            if ($e instanceof EroareStripe) {
                eroare(503, 'stripe', 'Plățile nu răspund acum. Mai încearcă peste câteva minute; nu s-a schimbat nimic.');
            }
            eroare(503, 'indisponibil', 'Serverul nu poate răspunde acum. Mai încearcă peste câteva minute.');
        }
    });
    if ($cu_proba ? !conturi_active() : mod_abonament() === 'oprit') {
        eroare(404, 'oprit', 'Conturile nu sunt pornite.');
    }
    $lipsa = $cu_baza ? lipsuri_server() : '';
    if ($lipsa !== '') {
        record_error('server', 'conturi: pe server lipsește ' . $lipsa, 'conturi.php', 0);
        eroare(503, 'indisponibil', 'Conturile nu sunt disponibile acum.');
    }
}

// Datele unei cereri care schimbă ceva. O altă pagină web nu poate trimite antetul X-Iamlio fără voia noastră, iar
// browserul spune singur, în Origin, de pe ce site vine cererea.
// De obicei în trei pași, ca o cerere respinsă să coste cât mai puțin: cerere_buna(), limita pe rețea, corp_json().
function cerere_buna()
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        header('Allow: POST');
        eroare(405, 'metoda', 'Metodă nepermisă.');
    }
    $origine = parse_url((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    $gazda = is_array($origine) && isset($origine['host']) ? $origine['host'] . (isset($origine['port']) ? ':' . $origine['port'] : '') : '';
    $tip = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if (($_SERVER['HTTP_X_IAMLIO'] ?? '') !== '1' || $tip !== 'application/json' || $gazda === ''
        || strcasecmp($gazda, (string) ($_SERVER['HTTP_HOST'] ?? '')) !== 0) {
        eroare(403, 'origine', 'Cererea nu vine de pe site.');
    }
}

function corp_json($maxim = 4000)
{
    if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $maxim) {
        eroare(413, 'prea-mare', 'Prea multe date.');
    }
    $corp = file_get_contents('php://input', false, null, 0, $maxim + 1);
    if (strlen((string) $corp) > $maxim) {
        eroare(413, 'prea-mare', 'Prea multe date.');
    }
    $date = json_decode((string) $corp, true, 12);
    if (!is_array($date)) {
        eroare(400, 'date-gresite', 'Cererea nu poate fi citită.');
    }
    return $date;
}

function cerere_json($maxim = 4000)
{
    cerere_buna();
    return corp_json($maxim);
}

function camp($date, $nume, $maxim = 500)
{
    $valoare = $date[$nume] ?? '';
    return is_string($valoare) && strlen($valoare) <= $maxim ? $valoare : '';
}

// Răspunsurile care ar putea trăda dacă un email are cont pleacă toate după același timp.
function asteapta_pana_la($inceput, $secunde)
{
    $ramas = $inceput + $secunde - microtime(true);
    if ($ramas > 0) {
        usleep((int) ($ramas * 1000000));
    }
}

function retea_curenta()
{
    return network_of((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
}

function limita_sau_429($nume, $cine, $maxim, $secunde)
{
    if (!sub_limita($nume, $cine, $maxim, $secunde)) {
        prea_multe($secunde);
    }
}

function prea_multe($secunde)
{
    header('Retry-After: ' . $secunde);
    eroare(429, 'prea-multe', 'Prea multe încercări. Mai încearcă ' . ($secunde > 3600 ? 'mâine.' : 'peste o oră.'));
}

// Limita pe rețea a unei cereri pe care o poate face oricine. La IPv6, cine are un /48 întreg are 65 536 de rețele /64: se numără și
// împreună.
function retea_sub_limita($nume, $maxim, $secunde)
{
    $adresa = @inet_pton((string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    return sub_limita($nume, retea_curenta(), $maxim, $secunde)
        && (strpos(retea_curenta(), '::/64') === false || sub_limita($nume, bin2hex(substr($adresa, 0, 6)) . '::/48', 3 * $maxim, $secunde));
}

function limita_retelei($nume, $maxim, $secunde)
{
    if (!retea_sub_limita($nume, $maxim, $secunde)) {
        prea_multe($secunde);
    }
}

// Cererile care pot trimite un mail la o adresă scrisă de oricine. Se numără toate, înainte de a căuta adresa (altfel limita ar
// spune cine are cont).
function limita_cererilor_de_mail($nume)
{
    limita_retelei($nume, 60, 3600);
    limita_retelei('mail-cereri', 100, 86400);
}

// Resetarea are contorul ei: înregistrările altora de pe aceeași rețea nu o opresc. O adresă IPv4 poate fi a unei școli întregi sau a
// mii de telefoane ale unui operator, deci acolo limita e de trei ori mai largă.
function limita_resetarilor()
{
    $ori = strpos(retea_curenta(), ':') === false ? 3 : 1;
    limita_retelei('parola-uitata', 60 * $ori, 3600);
    limita_retelei('mail-cereri-resetare', 100 * $ori, 86400);
}

// ---------- sesiunea ----------

function nume_cookie()
{
    return pe_https() ? '__Host-iamlio' : 'iamlio_sesiune'; // „__Host-” cere HTTPS; pe calculatorul de probă nu există
}

function cod_sesiune()
{
    $cod = text_param($_COOKIE, nume_cookie());
    return preg_match('/^[a-f0-9]{64}$/', $cod) ? $cod : '';
}

function sesiune_noua($utilizator)
{
    $cod = bin2hex(random_bytes(32));
    $acum = time();
    if (cod_sesiune() !== '') { // un cod vechi din același browser nu mai rămâne valabil
        interogare('DELETE FROM sesiuni WHERE amprenta = ?', [hash('sha256', cod_sesiune())]);
    }
    adauga('sesiuni', ['amprenta' => hash('sha256', $cod), 'utilizator' => $utilizator, 'creat' => $acum, 'vazut' => $acum,
        'expira' => $acum + SESIUNE_SECUNDE, 'dispozitiv' => browser_family()]);
    pune_cookie(nume_cookie(), $cod, $acum + SESIUNE_SECUNDE);
    tine_minte_dispozitivul($utilizator);
}

// ---------- dispozitivele cunoscute ----------
// Un browser din care s-a mai intrat în cont primește un semn (fără date despre om). Limitele de parole greșite ale altora, de
// pe aceeași rețea sau pe aceeași adresă, nu îl pot opri: are limita lui.

function semn_cont($utilizator)
{
    return substr(hash('sha256', 'cont|' . $utilizator), 0, 16);
}

function nume_cookie_dispozitiv()
{
    return pe_https() ? '__Host-iamlio-stiut' : 'iamlio_stiut';
}

// [semnul contului, semnul dispozitivului] sau null
function dispozitiv_stiut()
{
    if (!preg_match('/^([a-f0-9]{16})\.([a-f0-9]{32})\.([a-f0-9]{64})$/D', text_param($_COOKIE, nume_cookie_dispozitiv()), $m)) {
        return null;
    }
    return hash_equals(hash_hmac('sha256', 'dispozitiv|' . $m[1] . '|' . $m[2], cheie_conturi()), $m[3]) ? [$m[1], $m[2]] : null;
}

function tine_minte_dispozitivul($utilizator)
{
    $stiut = dispozitiv_stiut();
    $semn = semn_cont($utilizator);
    $dispozitiv = $stiut && $stiut[0] === $semn ? $stiut[1] : bin2hex(random_bytes(16));
    pune_cookie(nume_cookie_dispozitiv(), $semn . '.' . $dispozitiv . '.' . hash_hmac('sha256', 'dispozitiv|' . $semn . '|' . $dispozitiv, cheie_conturi()),
        time() + 31536000);
}

// Contul din sesiune sau null. Fără cookie nu se deschide nici baza de date.
function utilizator_curent()
{
    static $gasit = false;
    if ($gasit !== false) {
        return $gasit;
    }
    $cod = cod_sesiune();
    if ($cod === '') {
        return $gasit = null;
    }
    $amprenta = hash('sha256', $cod);
    $acum = time();
    $rand = un_rand('SELECT u.*, s.vazut AS sesiune_vazut FROM sesiuni s JOIN utilizatori u ON u.id = s.utilizator
        WHERE s.amprenta = ? AND s.expira > ? AND u.sters IS NULL', [$amprenta, $acum]);
    if ($rand && $acum - (int) $rand['sesiune_vazut'] > 86400) { // cine revine des rămâne în cont
        interogare('UPDATE sesiuni SET vazut = ?, expira = ? WHERE amprenta = ?', [$acum, $acum + SESIUNE_SECUNDE, $amprenta]);
        pune_cookie(nume_cookie(), $cod, $acum + SESIUNE_SECUNDE);
    }
    return $gasit = $rand;
}

function cere_cont()
{
    $utilizator = utilizator_curent();
    if (!$utilizator) {
        eroare(401, 'neautentificat', 'Intră în cont ca să continui.');
    }
    return $utilizator;
}

// ---------- abonamentul și dreptul de acces ----------

// Cheia Stripe e de test sau adevărată? În probă merge doar cea de test, iar un abonament de test nu deschide nimic după pornire.
function mod_live()
{
    return mod_abonament() === 'pornit' ? 1 : 0;
}

// Un rând din `abonamente` → ce vede omul: [stare, acces, până la, se reînnoiește].
function stare_abonament($a, $acum)
{
    $anulat = (int) $a['anulat_la_sfarsit'] === 1;
    $sfarsit = (int) ($a['perioada_sfarsit'] ?? 0);
    if ($a['stare'] === 'trialing' || $a['stare'] === 'active') {
        $proba = $a['stare'] === 'trialing';
        if ($proba && (int) $a['proba_sfarsit'] > 0 && !$anulat) {
            $sfarsit = (int) $a['proba_sfarsit'];
        }
        if ($acum < $sfarsit + ($anulat ? 0 : RAGAZ_VESTI)) {
            return [$anulat ? 'anulat' : ($proba ? 'proba' : 'activ'), true, $sfarsit, !$anulat];
        }
        return ['expirat', false, $sfarsit, false];
    }
    if ($a['stare'] === 'past_due') { // perioada neplătită a început la perioada_inceput
        $pana = (int) $a['perioada_inceput'] + RAGAZ_PLATA;
        return ['plata-esuata', $acum < $pana, $pana, !$anulat];
    }
    if ($a['stare'] === 'unpaid') {
        return ['plata-esuata', false, (int) $a['perioada_inceput'], false];
    }
    if (in_array($a['stare'], ['canceled', 'paused'], true)) {
        return ['expirat', false, $sfarsit, false];
    }
    return null; // incomplete: plata nici nu a pornit
}

// Versiunea termenilor arătată omului când și-a dat acordul (scrisă în termeni.html și trimisă de pagină).
function versiune_termeni($date)
{
    $versiune = $date['versiune_termeni'] ?? null;
    return is_string($versiune) && preg_match('/^[0-9A-Za-z.-]{1,20}$/D', $versiune) ? $versiune : '1';
}

function abonamente_utilizator($id)
{
    return randuri('SELECT * FROM abonamente WHERE utilizator = ? AND live = ? ORDER BY creat DESC', [$id, mod_live()]);
}

// Abonamentul care contează (cel care dă acces, altfel cel mai nou) + starea lui.
function abonament_curent($id)
{
    $ales = null;
    foreach (abonamente_utilizator($id) as $a) {
        $stare = stare_abonament($a, time());
        if ($stare && ($ales === null || ($stare[1] && !$ales['stare'][1]))) {
            $ales = ['rand' => $a, 'stare' => $stare];
        }
    }
    return $ales;
}

// Când a pornit prima dată accesul complet; null dacă niciodată (o primă plată neterminată nu e o pornire).
function prima_pornire($id)
{
    $porniri = array_map(function ($a) { return strpos($a['stare'], 'incomplete') === 0 ? null : (int) $a['creat']; }, abonamente_utilizator($id));
    $porniri = array_filter($porniri, function ($timp) { return $timp !== null; });
    return $porniri ? min($porniri) : null;
}

// Până când se poate retrage omul: 14 zile de la prima plată (sau de la început, dacă n-a fost probă), varianta mai bună pentru el.
function termen_retragere($a)
{
    return max((int) $a['creat'], (int) $a['proba_sfarsit']) + RETRAGERE_ZILE * 86400;
}

// Cel mai târziu termen al unui abonament care încă merge; null dacă nu mai e din ce se retrage.
function retragere_pana($id)
{
    $termene = [0];
    foreach (abonamente_utilizator($id) as $a) {
        if (in_array($a['stare'], ['trialing', 'active', 'past_due', 'unpaid', 'paused', 'incomplete'], true)) {
            $termene[] = termen_retragere($a);
        }
    }
    return max($termene) >= time() ? max($termene) : null;
}

function are_acces($utilizator)
{
    $abonament = $utilizator ? abonament_curent($utilizator['id']) : null;
    return $abonament !== null && $abonament['stare'][1];
}

function proba_disponibila($utilizator)
{
    if (!$utilizator) {
        return true;
    }
    // o probă făcută cu carduri de test nu se pune la socoteală după pornirea adevărată
    if ($utilizator['proba_folosita'] !== null && (int) $utilizator['stripe_live'] === mod_live()) {
        return false;
    }
    return valoare('SELECT timp FROM probe_folosite WHERE amprenta = ? AND timp > ?', [amprenta_proba($utilizator['email']), time() - PROBA_TINUTA]) === false;
}

// Proba e una de familie: după ștergerea contului rămâne, 24 de luni, o amprentă a adresei (nu adresa) și ziua probei.
// „nume+ceva@” și punctele de la Gmail duc la aceeași căsuță.
function amprenta_proba($email)
{
    list($nume, $domeniu) = array_pad(explode('@', strtolower($email), 2), 2, '');
    $nume = explode('+', $nume)[0];
    if (in_array($domeniu, ['gmail.com', 'googlemail.com'], true)) {
        $nume = str_replace('.', '', $nume);
        $domeniu = 'gmail.com';
    }
    return hash_hmac('sha256', 'proba|' . mod_live() . '|' . $nume . '@' . $domeniu, cheie_conturi());
}

// Cu ea, cineva care își spune adresa poate regăsi dovada acordului; din ea, adresa nu se poate afla.
function amprenta_acord($email)
{
    return hash_hmac('sha256', 'acord|' . strtolower($email), cheie_conturi());
}

function noteaza_proba($email, $timp)
{
    $amprenta = amprenta_proba($email);
    interogare('DELETE FROM probe_folosite WHERE amprenta = ?', [$amprenta]);
    adauga('probe_folosite', ['amprenta' => $amprenta, 'timp' => $timp]);
}

function data_iso($timp)
{
    return $timp ? gmdate('Y-m-d\TH:i:s\Z', (int) $timp) : null;
}

function stare_cont($utilizator)
{
    $abonament = $utilizator ? abonament_curent($utilizator['id']) : null;
    $stare = $abonament ? $abonament['stare'] : ['fara', false, null, false];
    $versiune = $utilizator ? valoare('SELECT versiune FROM profiluri WHERE utilizator = ?', [$utilizator['id']]) : 0;
    return [
        'autentificat' => (bool) $utilizator,
        'email' => $utilizator ? $utilizator['email'] : null,
        'confirmat' => $utilizator ? $utilizator['email_confirmat'] !== null : false,
        'acces' => $stare[1] ? 'tot' : 'gratuit',
        'abonament' => ['stare' => $stare[0], 'pana_la' => data_iso($stare[2]), 'se_reinnoieste' => $stare[3],
            'proba_disponibila' => proba_disponibila($utilizator),
            // există facturi și card de văzut în portal; s-a plătit perioada de acum; până când se poate retrage
            'facturi' => $utilizator && $utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live() && prima_pornire($utilizator['id']) !== null,
            'platit' => $abonament !== null && $abonament['rand']['stare'] === 'active',
            'retragere_pana' => $utilizator ? data_iso(retragere_pana($utilizator['id'])) : null],
        'progres_versiune' => (int) $versiune,
    ];
}

// ---------- parola ----------

function parola_pregatita($parola)
{
    return defined('PASSWORD_ARGON2ID') ? $parola : base64_encode(hash('sha384', $parola, true)); // bcrypt taie după 72 de octeți
}

function parola_hash($parola)
{
    return defined('PASSWORD_ARGON2ID')
        ? password_hash($parola, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1])
        : password_hash(parola_pregatita($parola), PASSWORD_BCRYPT, ['cost' => 12]);
}

function parola_buna($parola, $hash)
{
    $bcrypt = strpos($hash, '$2y$') === 0;
    return password_verify($bcrypt ? base64_encode(hash('sha384', $parola, true)) : $parola, $hash);
}

// Verificarea durează la fel și când emailul nu are cont.
function parola_falsa()
{
    $hash = setare('parola_falsa');
    if ($hash === '' || (defined('PASSWORD_ARGON2ID') !== (strpos($hash, '$argon2id$') === 0))) {
        $hash = parola_hash(bin2hex(random_bytes(16)));
        pune_setare('parola_falsa', $hash);
    }
    return $hash;
}

// De ce nu e bună o parolă ('' = e bună).
function problema_parola($parola, $email)
{
    if (strlen($parola) < 10) {
        return 'Parola are nevoie de cel puțin 10 caractere.';
    }
    if (strlen($parola) > 200) {
        return 'Parola e prea lungă (cel mult 200 de caractere).';
    }
    $mic = strtolower($parola);
    $litere = preg_replace('/[^a-z]/', '', strtr($mic, ['0' => 'o', '1' => 'i', '3' => 'e', '4' => 'a', '@' => 'a', '$' => 's']));
    $curat = preg_replace('/[^a-z]/', '', $mic);
    $des = ['parola', 'parolamea', 'parolaparola', 'password', 'passwordpassword', 'passw', 'qwerty', 'qwertyuiop', 'qwertz', 'qwertzuiop',
        'asdfgh', 'asdfghjkl', 'azerty', 'qazwsx', 'qazwsxedc', 'abc', 'abcd', 'abcdef', 'abcdefghij', 'admin', 'administrator', 'welcome',
        'letmein', 'iloveyou', 'teiubesc', 'iubire', 'iubirea', 'romania', 'bucuresti', 'steaua', 'dinamo', 'rapid', 'iamlio', 'lio',
        'monkey', 'dragon', 'football', 'fotbal', 'baseball', 'superman', 'princess', 'printesa', 'sunshine', 'master', 'alexandru',
        'alexandra', 'andreea', 'andrei', 'cristi', 'cristina', 'elena', 'gabriel', 'gabriela', 'ionut', 'maria', 'mihai', 'mihaela', 'stefan'];
    $nume = strtolower(explode('@', $email)[0]);
    $cifre = preg_replace('/\D/', '', $parola);
    if (in_array($curat, $des, true) || in_array($litere, $des, true) || count(array_unique(str_split($mic))) < 5
        || ($cifre === $parola && (strpos('01234567890123456789', $cifre) !== false || strpos('98765432109876543210', $cifre) !== false))
        || $mic === strtolower($email) || (strlen($nume) >= 5 && preg_replace('/\d/', '', $mic) === preg_replace('/\d/', '', $nume))) {
        return 'Parola asta se ghicește ușor. Încearcă trei-patru cuvinte la întâmplare.';
    }
    return '';
}

function email_curat($email)
{
    $email = strtolower(trim($email));
    return strlen($email) <= 190 && filter_var($email, FILTER_VALIDATE_EMAIL) !== false ? $email : '';
}
