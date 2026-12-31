<?php
// Baza de date a conturilor (PDO): MySQL/MariaDB când secretele au DB_DSN, altfel SQLite în seif (seif.php).
// SQL-ul e scris ca să meargă la fel pe amândouă. Numai interogări pregătite. Timpul: secunde UTC.
require_once __DIR__ . '/seif.php';

const SQLITE_FILE = 'conturi.sqlite';

// Migrările, în ordine; una publicată nu se mai modifică, se adaugă alta. „IF NOT EXISTS”: o migrare întreruptă la
// jumătate (MySQL nu poate anula CREATE TABLE) se poate relua.
function migrari()
{
    return [
        1 => [
            'CREATE TABLE IF NOT EXISTS setari (cheie VARCHAR(64) NOT NULL PRIMARY KEY, valoare TEXT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS utilizatori (
                id VARCHAR(32) NOT NULL PRIMARY KEY, email VARCHAR(190) NOT NULL, parola VARCHAR(255) NOT NULL,
                email_confirmat BIGINT NULL, creat BIGINT NOT NULL, acord_versiune VARCHAR(20) NOT NULL, acord_timp BIGINT NOT NULL,
                stripe_client VARCHAR(80) NULL, stripe_live INT NOT NULL DEFAULT 0, plata_creata BIGINT NULL,
                stripe_citit BIGINT NOT NULL DEFAULT 0, proba_folosita BIGINT NULL, stare VARCHAR(20) NOT NULL, sters BIGINT NULL,
                generatie INT NOT NULL DEFAULT 0, cereri_email INT NOT NULL DEFAULT 0, email_de_trimis INT NOT NULL DEFAULT 0,
                CONSTRAINT u_email UNIQUE (email), CONSTRAINT u_client UNIQUE (stripe_client))',
            'CREATE TABLE IF NOT EXISTS sesiuni (
                amprenta VARCHAR(64) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NOT NULL, creat BIGINT NOT NULL,
                vazut BIGINT NOT NULL, expira BIGINT NOT NULL, dispozitiv VARCHAR(80) NOT NULL)',
            'CREATE TABLE IF NOT EXISTS coduri (
                amprenta VARCHAR(64) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NOT NULL, fel VARCHAR(20) NOT NULL,
                date TEXT NULL, expira BIGINT NOT NULL, folosit BIGINT NULL)',
            'CREATE TABLE IF NOT EXISTS abonamente (
                stripe_abonament VARCHAR(80) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NOT NULL, live INT NOT NULL,
                stare VARCHAR(30) NOT NULL, creat BIGINT NOT NULL, perioada_inceput BIGINT NULL, perioada_sfarsit BIGINT NULL,
                proba_sfarsit BIGINT NULL, anulat_la_sfarsit INT NOT NULL DEFAULT 0, avertizat INT NOT NULL DEFAULT 0,
                actualizat BIGINT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS profiluri (
                id VARCHAR(32) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NOT NULL, porecla VARCHAR(40) NOT NULL,
                progres MEDIUMTEXT NOT NULL, versiune BIGINT NOT NULL, actualizat BIGINT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS evenimente_stripe (
                id VARCHAR(80) NOT NULL PRIMARY KEY, fel VARCHAR(80) NOT NULL, primit BIGINT NOT NULL, tratat BIGINT NULL)',
            'CREATE TABLE IF NOT EXISTS mailuri (
                id VARCHAR(32) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NULL, catre VARCHAR(190) NOT NULL, sablon VARCHAR(40) NOT NULL,
                date TEXT NOT NULL, stare VARCHAR(12) NOT NULL, incercari INT NOT NULL DEFAULT 0, urmatoarea BIGINT NOT NULL,
                creat BIGINT NOT NULL, generatie INT NOT NULL DEFAULT 0)',
            'CREATE TABLE IF NOT EXISTS limite (cheie VARCHAR(80) NOT NULL PRIMARY KEY, numar INT NOT NULL, expira BIGINT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS jurnal (
                id VARCHAR(32) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NULL, fapt VARCHAR(40) NOT NULL,
                retea VARCHAR(16) NOT NULL, creat BIGINT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS retrageri (
                id VARCHAR(12) NOT NULL PRIMARY KEY, utilizator VARCHAR(32) NULL, nume VARCHAR(120) NOT NULL, email VARCHAR(190) NOT NULL,
                live INT NOT NULL, abonamente TEXT NULL, din_cont INT NOT NULL, creat BIGINT NOT NULL,
                stare VARCHAR(20) NOT NULL, suma INT NULL, rezolvat BIGINT NULL)',
            'CREATE TABLE IF NOT EXISTS contestatii (
                id VARCHAR(80) NOT NULL PRIMARY KEY, live INT NOT NULL, client VARCHAR(80) NULL, creat BIGINT NOT NULL,
                verificat BIGINT NOT NULL, rezolvat BIGINT NULL)',
            // dovada acordului, după ștergerea unui cont care a avut acces complet: fără adresă, doar cu o amprentă a ei
            'CREATE TABLE IF NOT EXISTS acorduri (
                id VARCHAR(32) NOT NULL PRIMARY KEY, amprenta VARCHAR(64) NOT NULL, versiune VARCHAR(20) NOT NULL, timp BIGINT NOT NULL,
                pornit BIGINT NOT NULL, sters BIGINT NOT NULL)',
            'CREATE TABLE IF NOT EXISTS probe_folosite (amprenta VARCHAR(64) NOT NULL PRIMARY KEY, timp BIGINT NOT NULL)',
        ],
        2 => [
            'INDEX sesiuni utilizator', 'INDEX coduri utilizator', 'INDEX abonamente utilizator', 'INDEX profiluri utilizator',
            'INDEX mailuri urmatoarea', 'INDEX jurnal creat', 'INDEX utilizatori email_confirmat', 'INDEX utilizatori plata_creata', 'INDEX retrageri stare',
            'INDEX utilizatori email_de_trimis',
        ],
    ];
}

// Ce lipsește de pe server ca să meargă conturile ('' = nimic).
function lipsuri_server()
{
    $lipsa = [];
    foreach (['pdo' => 'PDO', 'curl' => 'cURL', 'openssl' => 'OpenSSL', 'json' => 'JSON'] as $extensie => $nume) {
        if (!extension_loaded($extensie)) {
            $lipsa[] = $nume;
        }
    }
    $driver = strpos((string) secret('DB_DSN'), 'mysql:') === 0 ? 'mysql' : 'sqlite';
    if (extension_loaded('pdo') && !in_array($driver, PDO::getAvailableDrivers(), true)) {
        $lipsa[] = 'pdo_' . $driver;
    }
    return implode(', ', $lipsa);
}

function pe_mysql()
{
    return baza()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
}

function baza()
{
    static $db = null;
    if ($db !== null) {
        return $db;
    }
    cere_date_inchise(); // înainte de orice scriere
    $dsn = (string) secret('DB_DSN');
    $optiuni = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false, PDO::ATTR_TIMEOUT => 5];
    if ($dsn !== '') {
        if (strpos($dsn, 'charset=') === false) {
            $dsn .= ';charset=utf8mb4';
        }
        $optiuni[PDO::MYSQL_ATTR_FOUND_ROWS] = true; // rowCount() = rândurile găsite, ca la SQLite
        $nou = new PDO($dsn, (string) secret('DB_USER'), (string) secret('DB_PASSWORD'), $optiuni);
        $nou->exec("SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION', innodb_lock_wait_timeout = 10");
    } else {
        $fisier = seif(SQLITE_FILE);
        $nou = new PDO('sqlite:' . $fisier, null, null, $optiuni);
        $nou->exec('PRAGMA busy_timeout = 5000');
        $nou->exec('PRAGMA journal_mode = WAL');
        $nou->exec('PRAGMA synchronous = NORMAL');
        $nou->exec('PRAGMA secure_delete = ON'); // ce se șterge chiar dispare din fișier
        @chmod($fisier, 0600);
    }
    $db = $nou;
    migreaza($db);
    return $db;
}

function schema_versiune($db)
{
    try {
        return (int) $db->query("SELECT valoare FROM setari WHERE cheie = 'schema'")->fetchColumn();
    } catch (PDOException $e) {
        return 0; // tabela nu există încă
    }
}

function migreaza($db)
{
    $toate = migrari();
    $ultima = max(array_keys($toate));
    if (schema_versiune($db) >= $ultima) {
        return;
    }
    $lacat = lock_resource('migrare');
    $facuta = schema_versiune($db); // între timp poate a terminat-o altă cerere
    $mysql = $db->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql';
    foreach ($toate as $versiune => $pasi) {
        if ($versiune <= $facuta) {
            continue;
        }
        foreach ($pasi as $sql) {
            if (strpos($sql, 'INDEX ') === 0) {
                list(, $tabela, $coloana) = explode(' ', $sql);
                try {
                    $db->exec("CREATE INDEX i_{$tabela}_$coloana ON $tabela ($coloana)");
                } catch (PDOException $e) {
                    // există deja (o migrare reluată); MySQL nu știe „CREATE INDEX IF NOT EXISTS”
                }
                continue;
            }
            $db->exec($sql . ($mysql && strpos($sql, 'CREATE TABLE') === 0 ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin' : ''));
        }
        $db->exec("DELETE FROM setari WHERE cheie = 'schema'");
        $db->exec("INSERT INTO setari (cheie, valoare) VALUES ('schema', '" . (int) $versiune . "')");
    }
    fclose($lacat);
}

function interogare($sql, $valori = [])
{
    $cerere = baza()->prepare($sql);
    // numerele merg ca numere: SQLite pune orice text după orice număr, deci COALESCE(a, b) < '5' ar fi mereu adevărat
    foreach (array_values($valori) as $nr => $v) {
        $cerere->bindValue($nr + 1, $v, is_int($v) ? PDO::PARAM_INT : ($v === null ? PDO::PARAM_NULL : PDO::PARAM_STR));
    }
    $cerere->execute();
    return $cerere;
}

function un_rand($sql, $valori = [])
{
    return rand_citit(interogare($sql, $valori));
}

// Rândul următor, cu numerele ca numere: înainte de PHP 8.1, SQLite le întoarce ca text ('1' în loc de 1).
function rand_citit($cerere)
{
    $rand = $cerere->fetch();
    if ($rand === false) {
        return null;
    }
    if (PHP_VERSION_ID < 80100 && !pe_mysql()) {
        foreach (array_keys($rand) as $nr => $coloana) {
            if ($rand[$coloana] !== null && ($cerere->getColumnMeta($nr)['native_type'] ?? '') === 'integer') {
                $rand[$coloana] = (int) $rand[$coloana];
            }
        }
    }
    return $rand;
}

function randuri($sql, $valori = [])
{
    $cerere = interogare($sql, $valori);
    $toate = [];
    while (($rand = rand_citit($cerere)) !== null) {
        $toate[] = $rand;
    }
    return $toate;
}

function valoare($sql, $valori = [])
{
    $rand = un_rand($sql, $valori);
    return $rand === null ? false : reset($rand);
}

function adauga($tabela, $rand)
{
    $coloane = array_keys($rand);
    interogare("INSERT INTO $tabela (" . implode(', ', $coloane) . ') VALUES (' . implode(', ', array_fill(0, count($rand), '?')) . ')',
        array_values($rand));
}

function e_dublura($eroare)
{
    return $eroare instanceof PDOException && strpos((string) $eroare->getCode(), '23') === 0;
}

// Totul sau nimic. La SQLite, „IMMEDIATE” cere dreptul de scriere de la început (altfel două cereri s-ar bloca una pe alta).
function tranzactie($pasi)
{
    $db = baza();
    $mysql = pe_mysql();
    for ($incercare = 1; ; $incercare++) {
        $db->exec($mysql ? 'START TRANSACTION' : 'BEGIN IMMEDIATE');
        try {
            $rezultat = $pasi();
            $db->exec('COMMIT');
            return $rezultat;
        } catch (Throwable $e) {
            try {
                $db->exec('ROLLBACK');
            } catch (PDOException $ignorat) {
                // baza a anulat-o deja singură
            }
            $blocaj = $e instanceof PDOException && in_array((int) ($e->errorInfo[1] ?? 0), [1213, 1205], true);
            if (!$mysql || !$blocaj || $incercare >= 3) {
                throw $e;
            }
        }
    }
}

// Citește contul și îl ține blocat până la capăt: o parolă schimbată și un cod folosit în aceeași clipă nu se pot încăleca.
// Întoarce null dacă nu mai există.
function cu_contul($id, $pasi)
{
    return tranzactie(function () use ($id, $pasi) {
        $utilizator = un_rand('SELECT * FROM utilizatori WHERE id = ? AND sters IS NULL' . (pe_mysql() ? ' FOR UPDATE' : ''), [$id]);
        return $utilizator ? $pasi($utilizator) : null;
    });
}

function setare($cheie)
{
    $valoare = valoare('SELECT valoare FROM setari WHERE cheie = ?', [$cheie]);
    return $valoare === false ? '' : (string) $valoare;
}

function pune_setare($cheie, $valoare)
{
    if (interogare('UPDATE setari SET valoare = ? WHERE cheie = ?', [$valoare, $cheie])->rowCount() === 0) {
        try {
            adauga('setari', ['cheie' => $cheie, 'valoare' => $valoare]);
        } catch (PDOException $e) {
            interogare('UPDATE setari SET valoare = ? WHERE cheie = ?', [$valoare, $cheie]);
        }
    }
}

function id_nou()
{
    return bin2hex(random_bytes(16));
}

function cheie_limita($nume, $cine, $secunde)
{
    return hash_hmac('sha256', "limita|$nume|$cine", cheie_conturi()) . '-' . base_convert((string) intdiv(time(), $secunde), 10, 36);
}

// Încercarea a fost bună: nu se mai numără.
function da_inapoi($nume, $cine, $secunde)
{
    interogare('UPDATE limite SET numar = numar - 1 WHERE cheie = ? AND numar > 0', [cheie_limita($nume, $cine, $secunde)]);
}

// S-a atins deja? Nu numără nimic.
function limita_atinsa($nume, $cine, $maxim, $secunde)
{
    return (int) valoare('SELECT numar FROM limite WHERE cheie = ?', [cheie_limita($nume, $cine, $secunde)]) >= $maxim;
}

// Numără o încercare în fereastra de timp și spune dacă mai e voie. În bază stă doar amprenta (IP sau email), nu valoarea.
function sub_limita($nume, $cine, $maxim, $secunde)
{
    $acum = time();
    $cheie = cheie_limita($nume, $cine, $secunde);
    $creste = function () use ($cheie) {
        return interogare('UPDATE limite SET numar = numar + 1 WHERE cheie = ?', [$cheie])->rowCount() > 0;
    };
    if (!$creste()) {
        try {
            adauga('limite', ['cheie' => $cheie, 'numar' => 1, 'expira' => $acum + $secunde]);
        } catch (PDOException $e) {
            $creste(); // altă cerere a făcut rândul chiar acum
        }
    }
    return (int) valoare('SELECT numar FROM limite WHERE cheie = ?', [$cheie]) <= $maxim;
}

function amprenta_retea()
{
    return hash_hmac('sha256', 'retea|' . network_of((string) ($_SERVER['REMOTE_ADDR'] ?? '')), cheie_conturi());
}

// Fapte de securitate (intrări, parole schimbate), păstrate 90 de zile; din adresă rămâne doar o amprentă scurtă.
function jurnal($utilizator, $fapt)
{
    adauga('jurnal', ['id' => id_nou(), 'utilizator' => $utilizator, 'fapt' => $fapt,
        'retea' => substr(amprenta_retea(), 0, 12), 'creat' => time()]);
}
