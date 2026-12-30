<?php
// Treaba care nu poate aștepta un webhook: coada de mailuri, abonamentele despre care Stripe n-a mai spus nimic, curățenia și
// copia zilnică a bazei SQLite. Hostul nu are nevoie de „cron”: o pornesc cererile obișnuite, după ce și-au primit răspunsul,
// cel mult o dată pe minut (restul o dată pe oră sau pe zi). Fișierul nu răspunde singur la nimic.
require_once __DIR__ . '/stripe-client.php';

const COPII_BAZA_ZILE = 14;

// Ieftin când nu e nimic de făcut: o singură privire la un fișier.
function intretinere()
{
    $semn = data_path('intretinere.json');
    clearstatcache(true, $semn);
    if (mod_abonament() === 'oprit' || (is_file($semn) && time() - filemtime($semn) < 60)) {
        return;
    }
    $lacat = lock_resource('intretinere', false);
    if (!$lacat) {
        return;
    }
    $facut = read_json_file($semn) + ['ora' => 0, 'ziua' => ''];
    $acum = time();
    $deOra = $acum - (int) $facut['ora'] >= 3600;
    $deZi = $facut['ziua'] !== gmdate('Y-m-d', $acum);
    // se notează întâi: o treabă care pică nu se reia la fiecare cerere, ci la rândul ei
    write_json_atomic($semn, ['ora' => $deOra ? $acum : (int) $facut['ora'], 'ziua' => gmdate('Y-m-d', $acum)]);
    try {
        if (lipsuri_server() === '') {
            $pasi = array_merge(['trimite_mailurile'], $deOra ? ['curata_baza', 'verifica_abonamentele'] : [], $deZi ? ['copiaza_baza'] : []);
            foreach ($pasi as $pas) {
                try {
                    $pas();
                } catch (Throwable $e) {
                    noteaza_eroare($e);
                }
            }
        }
    } finally {
        fclose($lacat);
    }
}

function curata_baza()
{
    $acum = time();
    interogare('DELETE FROM sesiuni WHERE expira < ?', [$acum]);
    interogare('DELETE FROM coduri WHERE expira < ? OR folosit < ?', [$acum - 86400, $acum - 86400]);
    interogare('DELETE FROM limite WHERE expira < ?', [$acum]);
    interogare('DELETE FROM jurnal WHERE creat < ?', [$acum - 90 * 86400]);
    interogare("DELETE FROM mailuri WHERE stare <> 'asteapta' AND creat < ?", [$acum - 7 * 86400]);
    interogare('DELETE FROM evenimente_stripe WHERE primit < ?', [$acum - 60 * 86400]);
    // conturile neconfirmate în 7 zile (cineva a greșit adresa sau s-a răzgândit)
    foreach (randuri('SELECT id FROM utilizatori WHERE email_confirmat IS NULL AND stripe_client IS NULL AND creat < ? LIMIT 200', [$acum - 7 * 86400]) as $u) {
        sterge_datele($u['id']);
    }
}

// Tot ce ține de un cont, din toate tabelele. Cererile de retragere rămân (sunt dovada că au fost primite), fără legătură cu contul.
function sterge_datele($id)
{
    tranzactie(function () use ($id) {
        foreach (['sesiuni', 'coduri', 'abonamente', 'profiluri', 'mailuri', 'jurnal'] as $tabela) {
            interogare("DELETE FROM $tabela WHERE utilizator = ?", [$id]);
        }
        interogare('UPDATE retrageri SET utilizator = NULL WHERE utilizator = ?', [$id]);
        interogare('DELETE FROM utilizatori WHERE id = ?', [$id]);
    });
}

// Un abonament a cărui perioadă s-a încheiat, dar despre care n-a venit nicio veste (webhook pierdut): se întreabă Stripe.
function verifica_abonamentele()
{
    if (problema_stripe() !== '') {
        return;
    }
    $acum = time();
    $clienti = randuri("SELECT DISTINCT u.id FROM abonamente a JOIN utilizatori u ON u.id = a.utilizator
        WHERE a.live = ? AND a.stare IN ('trialing', 'active', 'past_due') AND a.perioada_sfarsit < ? AND u.stripe_citit < ? LIMIT 5",
        [mod_live(), $acum - 3600, $acum - 21600]);
    foreach ($clienti as $c) {
        interogare('UPDATE utilizatori SET stripe_citit = ? WHERE id = ?', [$acum, $c['id']]); // unul care dă eroare nu le ține pe loc pe celelalte
        try {
            sincronizeaza_sigur($c['id']);
        } catch (Throwable $e) {
            noteaza_eroare($e);
        }
    }
}

// Baza MySQL o copiază hostul; cea SQLite se copiază aici, întreagă și coerentă, în api/data/copii/.
function copiaza_baza()
{
    if (pe_mysql()) {
        return;
    }
    $folder = data_path('copii');
    if (!is_dir($folder)) {
        mkdir($folder, 0750, true);
    }
    $copie = $folder . '/conturi-' . gmdate('Y-m-d') . '.sqlite';
    $temporar = $copie . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (version_compare((string) baza()->getAttribute(PDO::ATTR_SERVER_VERSION), '3.27', '>=')) {
        interogare('VACUUM INTO ?', [$temporar]);
    } else {
        baza()->exec('PRAGMA wal_checkpoint(TRUNCATE)');
        tranzactie(function () use ($temporar) { // nimeni nu scrie cât se copiază
            copy(DATA_DIR . '/' . SQLITE_FILE, $temporar);
        });
    }
    chmod($temporar, 0600);
    rename($temporar, $copie);
    foreach (glob($folder . '/conturi-*.sqlite') ?: [] as $veche) {
        if (filemtime($veche) < time() - COPII_BAZA_ZILE * 86400) {
            unlink($veche);
        }
    }
}
