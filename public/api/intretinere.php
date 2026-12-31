<?php
// Treaba care nu poate aștepta un webhook: coada de mailuri, abonamentele despre care Stripe n-a mai spus nimic, curățenia și
// copia zilnică a bazei SQLite. Hostul nu are nevoie de „cron”: o pornesc cererile obișnuite, după ce și-au primit răspunsul,
// cel mult o dată pe minut (restul o dată pe oră sau pe zi). Fișierul nu răspunde singur la nimic.
require_once __DIR__ . '/stripe-client.php';

const COPII_BAZA_ZILE = 14;
const RETRAGERI_TINUTE = 94608000; // 3 ani: dovada că au fost primite
const ACORDURI_TINUTE = 94608000;  // 3 ani de la ștergerea contului: dovada contractului
const CONTESTATII_TINUTE = 34214400; // 13 luni de la rezolvare
const NECONFIRMATE_MAXIM = 3000;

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
    $facut = read_json_file($semn) + ['ora' => 0, 'ziua' => '', 'abonamente' => 0];
    $acum = time();
    $deOra = $acum - (int) $facut['ora'] >= 3600;
    $deAbonamente = $acum - (int) $facut['abonamente'] >= 600;
    $deZi = $facut['ziua'] !== gmdate('Y-m-d', $acum);
    // se notează întâi: o treabă care pică nu se reia la fiecare cerere, ci la rândul ei
    write_json_atomic($semn, ['ora' => $deOra ? $acum : (int) $facut['ora'], 'ziua' => gmdate('Y-m-d', $acum),
        'abonamente' => $deAbonamente ? $acum : (int) $facut['abonamente']]);
    try {
        if (lipsuri_server() === '') {
            $pasi = array_merge(['trimite_mailurile'], $deAbonamente ? ['verifica_abonamentele', 'trimite_adresele'] : [],
                $deOra ? ['verifica_contestatiile', 'curata_baza'] : [], $deZi ? ['verifica_seiful', 'copiaza_baza'] : []);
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

function verifica_seiful()
{
    if (date_inchise(true) === 'public') {
        cere_date_inchise();
    }
}

// Adresa nouă a contului ajunge și la Stripe (acolo se trimit facturile). Dacă nu merge acum, o reia întreținerea.
function email_in_stripe($id)
{
    $u = un_rand('SELECT * FROM utilizatori WHERE id = ? AND email_de_trimis = 1 AND stripe_client IS NOT NULL AND stripe_live = ?', [$id, mod_live()]);
    if (!$u || problema_stripe() !== '') {
        return;
    }
    try {
        stripe('POST', 'customers/' . $u['stripe_client'], ['email' => $u['email']]);
    } catch (EroareStripe $e) {
        noteaza_eroare($e);
        if ($e->http < 400 || $e->http >= 500 || in_array($e->http, [401, 403, 409, 429], true)) {
            return; // trecător: rămâne de trimis
        }
    }
    interogare('UPDATE utilizatori SET email_de_trimis = 0 WHERE id = ? AND email = ?', [$u['id'], $u['email']]); // poate s-a schimbat iar
}

function trimite_adresele()
{
    foreach (randuri('SELECT id FROM utilizatori WHERE email_de_trimis = 1 AND stripe_client IS NOT NULL AND stripe_live = ? LIMIT 10', [mod_live()]) as $u) {
        if (stripe_in_pauza()) {
            return;
        }
        email_in_stripe($u['id']);
    }
}

// Contestațiile încă deschise, o dată pe săptămână: vestea că s-au încheiat se poate pierde, iar termenul de ștergere pornește de la ea.
function verifica_contestatiile()
{
    if (problema_stripe() !== '' || stripe_in_pauza()) {
        return;
    }
    foreach (randuri('SELECT id FROM contestatii WHERE live = ? AND rezolvat IS NULL AND verificat < ? LIMIT 5', [mod_live(), time() - 7 * 86400]) as $c) {
        interogare('UPDATE contestatii SET verificat = ? WHERE id = ?', [time(), $c['id']]);
        try {
            $stare = stripe('GET', 'disputes/' . $c['id'])['status'] ?? '';
        } catch (EroareStripe $e) {
            if ($e->http !== 404) {
                noteaza_eroare($e);
                return;
            }
            $stare = 'lost'; // nu mai există la Stripe
        }
        if (in_array($stare, ['won', 'lost', 'warning_closed', 'prevented'], true)) {
            interogare('UPDATE contestatii SET rezolvat = ? WHERE id = ?', [time(), $c['id']]);
        }
    }
}

// Clientul Stripe al unei contestații încheiate nu mai folosește la nimic după ce contul s-a șters.
function uita_clientii_contestatiilor()
{
    interogare('UPDATE contestatii SET client = NULL WHERE client IS NOT NULL AND rezolvat IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM utilizatori u WHERE u.stripe_client = contestatii.client)');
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
    interogare('DELETE FROM retrageri WHERE COALESCE(rezolvat, creat) < ?', [$acum - RETRAGERI_TINUTE]);
    interogare('DELETE FROM contestatii WHERE rezolvat < ?', [$acum - CONTESTATII_TINUTE]);
    uita_clientii_contestatiilor();
    interogare('DELETE FROM probe_folosite WHERE timp < ?', [$acum - PROBA_TINUTA]);
    interogare('DELETE FROM acorduri WHERE sters < ?', [$acum - ACORDURI_TINUTE]);
    // conturile neconfirmate în 7 zile (cineva a greșit adresa sau s-a răzgândit)
    foreach (randuri('SELECT id FROM utilizatori WHERE email_confirmat IS NULL AND stripe_client IS NULL AND creat < ? LIMIT 200', [$acum - 7 * 86400]) as $u) {
        sterge_datele($u['id']);
    }
}

// Tot ce ține de un cont, din toate tabelele. Cererile de retragere rămân (sunt dovada că au fost primite), fără legătură cu contul.
// Dacă a avut acces complet, rămâne și dovada acordului: versiunea termenilor și datele, cu o amprentă a adresei.
function sterge_datele($id)
{
    tranzactie(function () use ($id) {
        $cont = un_rand('SELECT email, proba_folosita, stripe_live, acord_versiune, acord_timp FROM utilizatori WHERE id = ?', [$id]);
        if ($cont && $cont['proba_folosita'] !== null && (int) $cont['stripe_live'] === mod_live()) {
            noteaza_proba($cont['email'], (int) $cont['proba_folosita']); // și adresa de acum, dacă s-a schimbat de la probă
        }
        $pornit = $cont ? prima_pornire($id) : null;
        if ($pornit !== null) {
            adauga('acorduri', ['id' => id_nou(), 'amprenta' => amprenta_acord($cont['email']), 'versiune' => $cont['acord_versiune'],
                'timp' => (int) $cont['acord_timp'], 'pornit' => $pornit, 'sters' => time()]);
        }
        foreach (['sesiuni', 'coduri', 'abonamente', 'profiluri', 'mailuri', 'jurnal'] as $tabela) {
            interogare("DELETE FROM $tabela WHERE utilizator = ?", [$id]);
        }
        interogare('UPDATE retrageri SET utilizator = NULL WHERE utilizator = ?', [$id]);
        interogare('DELETE FROM utilizatori WHERE id = ?', [$id]);
        uita_clientii_contestatiilor();
    });
}

// Mailurile puse de cererea de acum, apoi restul treburilor: după ce răspunsul a plecat.
function dupa_cerere()
{
    trimite_mailurile();
    intretinere();
}

function iesi_peste_tot($id)
{
    cu_contul($id, function ($u) {
        interogare('DELETE FROM sesiuni WHERE utilizator = ?', [$u['id']]);
        anuleaza_coduri($u['id']);
        jurnal($u['id'], 'iesire-peste-tot');
    });
}

// Ștergerea unui cont, cerută de om din cont sau de administrator la cererea lui: întâi se opresc plățile, apoi dispar datele, apoi
// pleacă mailul. $nume: declarația de retragere, în același pas. Întoarce cererea de retragere sau null.
function sterge_contul($id, $nume = null)
{
    // blocat de la început: o plată pornită în aceeași clipă din altă filă așteaptă și apoi nu mai găsește contul
    $lacat = lacat_stripe($id);
    $utilizator = utilizator_dupa_id($id);
    if (!$utilizator) {
        eroare(401, 'neautentificat', 'Contul a fost deja șters.');
    }
    $deStripe = $utilizator['stripe_client'] !== null && (int) $utilizator['stripe_live'] === mod_live();
    if ($deStripe) {
        cere_stripe_bun();
    }
    $cerere = null;
    if ($nume !== null) { // una scrisă la o încercare de dinainte (Stripe n-a răspuns) nu se scrie a doua oară
        $cerere = un_rand("SELECT * FROM retrageri WHERE utilizator = ? AND din_cont = 1 AND live = ? AND stare = 'noua' ORDER BY creat DESC", [$utilizator['id'], mod_live()]);
        if (!$cerere && retragere_pana($utilizator['id']) === null) {
            eroare(409, 'termen-depasit', 'Nu mai ești în cele 14 zile de retragere. Poți șterge contul fără ea.');
        }
        $deInainte = (bool) $cerere;
        $cerere = $cerere ?: scrie_retragerea($utilizator, $nume, $utilizator['email'], abonamente_vii($utilizator['id']), true);
    }
    // întâi plățile: dacă Stripe nu răspunde, contul rămâne (altfel cineva ar plăti pentru un cont care nu mai există)
    $ramas = [];
    try {
        if ($deStripe && $cerere) {
            opreste_pentru_retragere($utilizator, $cerere['id']);
        } elseif ($deStripe) {
            inchide_platile($utilizator);
            sincronizeaza($utilizator);
            $stare = stare_cont($utilizator)['abonament'];
            if ($stare['platit'] && $stare['retragere_pana'] !== null) { // a plătit de curând: mailul îi spune cum își ia banii înapoi
                $ramas = ['retragere_pana' => retragere_pana($utilizator['id'])];
            }
            foreach (abonamente_vii($utilizator['id']) as $a) {
                opreste_acum($a['stripe_abonament']);
            }
        }
    } catch (EroareStripe $e) {
        if (!$cerere) {
            throw $e;
        }
        noteaza_eroare($e);
        if (!$deInainte) { // confirmarea pleacă o singură dată, oricâte încercări ar mai fi
            pune_mail($utilizator['email'], 'retragere', ['timp' => (int) $cerere['creat'], 'numar' => $cerere['id'], 'oprit' => false]);
        }
        raspunde(503, ['eroare' => 'stripe', 'mesaj' => 'Am înregistrat retragerea (numărul ' . $cerere['id'] . '), dar plățile nu răspund acum, așa că '
            . 'încă nu am șters contul. Mai încearcă peste câteva minute.'], 'dupa_cerere');
    }
    sterge_datele($utilizator['id']);
    fclose($lacat);
    if ($cerere) {
        pune_mail($utilizator['email'], 'retragere', ['timp' => (int) $cerere['creat'], 'numar' => $cerere['id'], 'oprit' => true]);
    }
    pune_mail($utilizator['email'], 'cont-sters', $ramas + ['numar' => $cerere ? $cerere['id'] : '']);
    return $cerere;
}

// Mai e loc pentru o înregistrare neconfirmată? Când e plin, întâi se șterg cele al căror cod a expirat oricum.
function loc_pentru_inregistrare()
{
    $cate = function () { return (int) valoare('SELECT COUNT(*) FROM utilizatori WHERE email_confirmat IS NULL'); };
    if ($cate() < NECONFIRMATE_MAXIM) {
        return true;
    }
    foreach (randuri('SELECT id FROM utilizatori WHERE email_confirmat IS NULL AND stripe_client IS NULL AND creat < ? LIMIT 200', [time() - 86400]) as $u) {
        sterge_datele($u['id']);
    }
    if ($cate() < NECONFIRMATE_MAXIM) {
        return true;
    }
    record_error('server', 'Conturi: prea multe înregistrări neconfirmate; cele noi așteaptă', 'intretinere.php', 0);
    return false;
}

// Un abonament a cărui perioadă s-a încheiat, dar despre care n-a venit nicio veste (webhook pierdut), sau o plată începută în
// ultimele două zile despre care nu știm cum s-a terminat: se întreabă Stripe.
function verifica_abonamentele()
{
    if (problema_stripe() !== '' || stripe_in_pauza()) {
        return;
    }
    $acum = time();
    $clienti = randuri("SELECT DISTINCT u.id FROM abonamente a JOIN utilizatori u ON u.id = a.utilizator
        WHERE a.live = ? AND a.stare IN ('trialing', 'active', 'past_due') AND a.perioada_sfarsit < ? AND u.stripe_citit < ? LIMIT 5",
        [mod_live(), $acum - 3600, $acum - 21600]);
    $platite = randuri("SELECT u.id FROM utilizatori u WHERE u.plata_creata > ? AND u.stripe_live = ? AND u.stripe_client IS NOT NULL AND u.stripe_citit < ?
        AND NOT EXISTS (SELECT 1 FROM abonamente a WHERE a.utilizator = u.id AND a.live = u.stripe_live AND a.creat >= u.plata_creata - 60)
        ORDER BY u.stripe_citit LIMIT 10", [$acum - 2 * 86400, mod_live(), $acum - 540]);
    foreach (array_merge($clienti, $platite) as $c) {
        if (stripe_in_pauza()) {
            return;
        }
        interogare('UPDATE utilizatori SET stripe_citit = ? WHERE id = ?', [$acum, $c['id']]); // unul care dă eroare nu le ține pe loc pe celelalte
        try {
            sincronizeaza_sigur($c['id']);
        } catch (Throwable $e) {
            noteaza_eroare($e);
        }
    }
}

// Baza MySQL o copiază hostul; cea SQLite se copiază aici, întreagă și coerentă, în seif, la „copii”.
function copiaza_baza()
{
    if (pe_mysql()) {
        return;
    }
    $folder = seif('copii');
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
            copy(seif(SQLITE_FILE), $temporar);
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
