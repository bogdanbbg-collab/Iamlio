<?php
// Partea din panoul de administrare despre conturi și abonament: starea, proba, pregătirea Stripe, mailul de probă și
// retragerile. Inclus de admin.php, după ce administratorul e autentificat; nu răspunde singur la nimic.
require_once __DIR__ . '/intretinere.php';

// Un email rămâne de recunoscut pentru cine îl știe deja, dar nu e scris întreg: m•••@gmail.com
function email_ascuns($email)
{
    $parti = explode('@', $email);
    return substr($parti[0], 0, 1) . '•••@' . ($parti[1] ?? '');
}

function stare_conturi()
{
    $mod = mod_abonament();
    if ($mod === 'oprit') {
        return ['mod' => 'oprit'];
    }
    try {
        $in_proba = in_proba();
    } catch (Throwable $e) {
        $in_proba = false; // seiful nu merge: motivul apare mai jos, la „problema”
    }
    $stare = ['mod' => $mod, 'in_proba' => $in_proba, 'lipsa' => lipsuri_server(), 'pret' => configuratie()['pret']['text'] ?? '',
        'mail' => secret('SMTP_HOST') !== '' ? 'serverul de mail din secrete (SMTP)' : 'serverul firmei de hosting',
        'stripe' => ['fel' => strpos(secret('STRIPE_SECRET_KEY'), '_live_') ? 'live' : (secret('STRIPE_SECRET_KEY') !== '' ? 'test' : 'lipsește'),
            'problema' => problema_stripe()]];
    if ($stare['lipsa'] !== '') {
        return $stare;
    }
    try {
        $live = mod_live();
        $stare['baza'] = pe_mysql() ? 'pe serverul de baze de date al hostului (MySQL)' : 'într-un fișier de pe host (SQLite)';
        $stare['stripe'] += ['pregatit' => (int) setare('stripe_pregatit_' . $live) ?: null, 'webhook' => setare('stripe_webhook_' . $live) !== '',
            'webhook_ultim' => (int) setare('stripe_webhook_ultim_' . $live) ?: null];
        $total = ['conturi' => (int) valoare('SELECT COUNT(*) FROM utilizatori WHERE email_confirmat IS NOT NULL'),
            'neconfirmate' => (int) valoare('SELECT COUNT(*) FROM utilizatori WHERE email_confirmat IS NULL'),
            'proba' => 0, 'activ' => 0, 'anulat' => 0, 'plata-esuata' => 0, 'expirat' => 0];
        // numărate din datele abonamentelor, în trepte, ca panoul să meargă și cu multe mii
        $acum = time();
        foreach (randuri('SELECT stare, anulat_la_sfarsit, proba_sfarsit, perioada_inceput, perioada_sfarsit, utilizator FROM abonamente WHERE live = ?', [$live]) as $a) {
            $s = stare_abonament($a, $acum);
            if ($s) {
                $total[$s[0]]++;
            }
        }
        $stare['totaluri'] = $total;
        $stare['mailuri'] = ['asteapta' => (int) valoare("SELECT COUNT(*) FROM mailuri WHERE stare = 'asteapta'"),
            'esuate' => (int) valoare("SELECT COUNT(*) FROM mailuri WHERE stare = 'esuat'"),
            'limita' => array_values(array_filter(array_keys(MAILURI_LIMITE), function ($fel) use ($acum) {
                return $acum - (int) setare('mail_limita_' . $fel) < 86400;
            }))];
        $stare['stripe']['dispute'] = array_map(function ($c) { // cele încă deschise
            return ['timp' => (int) $c['creat'], 'client' => $c['client'] ?? 'client necunoscut'];
        }, randuri('SELECT creat, client FROM contestatii WHERE live = ? AND rezolvat IS NULL ORDER BY creat DESC LIMIT 20', [$live]));
        $stare['retrageri'] = array_map(function ($r) {
            return ['id' => $r['id'], 'email' => email_ascuns($r['email']), 'din_cont' => (bool) $r['din_cont'], 'creat' => (int) $r['creat'],
                'termen' => (int) $r['creat'] + RETRAGERE_ZILE * 86400, 'stare' => $r['stare'], 'abonament' => $r['abonamente'] !== null, 'suma' => $r['suma'] === null ? null : (int) $r['suma']];
        }, array_merge( // toate cele nerezolvate, întâi cele sigure: multe cereri false nu pot ascunde una adevărată
            randuri("SELECT * FROM retrageri WHERE live = ? AND stare = 'noua' ORDER BY din_cont DESC, CASE WHEN abonamente IS NULL THEN 1 ELSE 0 END, creat", [$live]),
            randuri("SELECT * FROM retrageri WHERE live = ? AND stare <> 'noua' ORDER BY rezolvat DESC LIMIT 30", [$live])));
    } catch (Throwable $e) {
        noteaza_eroare($e);
        $stare['problema'] = $e instanceof EroareSeif ? 'Conturile sunt oprite: ' . $e->getMessage() . '.' : 'Baza de date nu răspunde (' . get_class($e) . ' ' . $e->getCode() . ').';
    }
    return $stare;
}

function admin_conturi($actiune, $date)
{
    if (!in_array($actiune, ['proba-intra', 'proba-iesi', 'stripe-pregateste', 'mail-proba', 'retragere-returneaza', 'retragere-inchide', 'retragere-arata'], true)) {
        return;
    }
    fapta_panou(null, $actiune === 'mail-proba' ? email_ascuns(camp_panou($date, 'catre', 190)) : camp_panou($date, 'id', 12));
    if ($actiune === 'proba-iesi') {
        pune_cookie(PROBA_COOKIE, '', time() - 3600);
        pune_cookie(PROBA_UI_COOKIE, '', time() - 3600, false);
        send_json(200, ['mesaj' => 'Ai ieșit din probă: vezi site-ul ca toată lumea.']);
    }
    if (mod_abonament() === 'oprit') {
        send_json(409, ['error' => 'Abonamentul e oprit: pune variabila ABONAMENT pe „proba” și publică site-ul.']);
    }
    if ($actiune === 'proba-intra' && date_inchise(true) === 'public') {
        send_json(409, ['error' => 'Folderul api/data se vede pe internet: serverul nu respectă .htaccess. Conturile nu pornesc până nu e închis.']);
    }
    if ($actiune === 'proba-intra') {
        if (mod_abonament() !== 'proba') {
            send_json(409, ['error' => 'Site-ul e deja pornit pentru toată lumea.']);
        }
        $expira = time() + PROBA_COOKIE_SECUNDE;
        pune_cookie(PROBA_COOKIE, $expira . '.' . semnatura_proba((string) $expira), $expira);
        pune_cookie(PROBA_UI_COOKIE, '1', $expira, false);
        send_json(200, ['mesaj' => 'Ești în probă, pe acest browser. Deschide site-ul: vezi conturile și încuietorile.']);
    }
    ini_set('display_errors', '0');
    try {
        if ($actiune === 'stripe-pregateste') {
            if (problema_stripe() !== '') {
                send_json(409, ['error' => problema_stripe()]);
            }
            $lacat = lock_resource('stripe-pregatire');
            $facut = pregateste_stripe();
            fclose($lacat);
            send_json(200, ['mesaj' => 'Stripe e pregătit: ' . implode('; ', $facut) . '.']);
        }
        if ($actiune === 'mail-proba') {
            $catre = email_curat(camp_panou($date, 'catre', 190));
            if ($catre === '') {
                send_json(400, ['error' => 'Adresa de mail nu pare scrisă corect.']);
            }
            livreaza($catre, mail_scris('proba-mail', [], ''));
            send_json(200, ['mesaj' => 'Mailul a plecat. Verifică și dosarul Spam.']);
        }
        if ($actiune === 'retragere-arata') {
            send_json(200, arata_retragerea(camp_panou($date, 'id', 12)));
        }
        rezolva_retragerea($actiune, camp_panou($date, 'id', 12));
    } catch (EroareMail $e) {
        send_json(409, ['error' => 'Mailul nu a plecat: ' . $e->getMessage() . '.']);
    } catch (EroareStripe $e) {
        noteaza_eroare($e);
        send_json(409, ['error' => 'Stripe a refuzat (' . $e->cod . '). Poți apăsa din nou: nimic nu se face de două ori.']);
    } catch (Throwable $e) {
        noteaza_eroare($e);
        send_json(409, ['error' => 'Nu a mers (' . get_class($e) . ' ' . $e->getCode() . ').']);
    }
}

// Cine cere și cât s-ar întoarce, arătate doar la cerere (rămâne în jurnal), înainte de a hotărî.
function arata_retragerea($id)
{
    $r = un_rand('SELECT * FROM retrageri WHERE id = ? AND live = ?', [$id, mod_live()]);
    if (!$r) {
        send_json(404, ['error' => 'Cererea nu mai există.']);
    }
    $out = ['nume' => $r['nume'], 'email' => $r['email'], 'plati' => null, 'deja' => false];
    if ($r['abonamente'] !== null && $r['stare'] === 'noua' && problema_stripe() === '') {
        $out['plati'] = [];
        foreach (explode(',', $r['abonamente']) as $abonament) {
            if ($plata = ultima_plata($abonament)) {
                $out['plati'][] = ['suma' => $plata['suma'], 'timp' => $plata['timp']];
            }
        }
        $out['deja'] = (int) valoare("SELECT COUNT(*) FROM retrageri WHERE abonamente = ? AND live = ? AND stare = 'returnata'", [$r['abonamente'], $r['live']]) > 0;
    }
    return $out;
}

function rezolva_retragerea($actiune, $id)
{
    $lacat = lock_resource('retrageri'); // două apăsări nu returnează de două ori
    $r = un_rand('SELECT * FROM retrageri WHERE id = ? AND live = ?', [$id, mod_live()]);
    if (!$r || $r['stare'] !== 'noua') {
        send_json(409, ['error' => 'Cererea a fost deja rezolvată.']);
    }
    $suma = null;
    if ($actiune === 'retragere-returneaza') {
        if (problema_stripe() !== '') {
            send_json(409, ['error' => problema_stripe()]);
        }
        if ($r['abonamente'] === null) {
            send_json(409, ['error' => 'Cererea nu are un abonament găsit după adresă. Caută clientul în panoul Stripe, apoi închide cererea.']);
        }
        $suma = 0;
        $deja = false;
        foreach (explode(',', $r['abonamente']) as $abonament) {
            opreste_retras($abonament);
            $plata = returneaza_plata($abonament, 'retragere-' . $r['id']);
            $suma += $plata['deja'] ? 0 : $plata['suma'];
            $deja = $deja || $plata['deja'];
        }
        if ($suma === 0 && $deja) { // altă cerere sau panoul Stripe i-a întors deja: aici nu s-a mai întors nimic
            interogare("UPDATE retrageri SET stare = 'deja-returnata', suma = NULL, rezolvat = ? WHERE id = ?", [time(), $r['id']]);
            fclose($lacat);
            send_json(200, ['mesaj' => 'Plata abonamentului era deja returnată. Acum nu s-a mai întors nimic, iar cererea e rezolvată.']);
        }
    }
    interogare('UPDATE retrageri SET stare = ?, suma = ?, rezolvat = ? WHERE id = ?',
        [$suma === null ? 'inchisa' : ($suma > 0 ? 'returnata' : 'fara-plata'), $suma, time(), $r['id']]);
    fclose($lacat);
    send_json(200, ['mesaj' => $suma === null ? 'Cererea e închisă.' : ($suma > 0
        ? 'Abonamentul e oprit, iar ' . number_format($suma / 100, 2, ',', '.') . ' lei se întorc pe card.'
        : 'Abonamentul e oprit. Nu se plătise nimic, deci nu e nimic de returnat.')]);
}
