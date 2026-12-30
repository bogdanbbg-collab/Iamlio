<?php
// Mailurile de serviciu (confirmare, parolă, abonament). Trec printr-o coadă în baza de date: o cădere a serverului de mail
// nu strică înregistrarea, iar mailul pleacă la următoarea încercare. Fișierul nu răspunde singur la nimic.
require_once __DIR__ . '/conturi.php';

const MAIL_REINCERCARI = [60, 300, 1800, 7200, 21600, 43200]; // după atâtea secunde; apoi se renunță
const MAIL_PE_RUNDA = 10;
const COD_CONFIRMARE = 86400;
const COD_RESETARE = 3600;
const COD_OPRIRE = 259200; // „nu eu am cerut”, pe adresa veche: 3 zile

// Mailurile pe care le poate cere oricine: [pe oră pentru o adresă, de pe aceeași rețea; pe oră pentru o adresă, de oriunde;
// pe zi, în total]. Fiecare fel are limitele lui: cine cere multe înregistrări pe adresa cuiva nu îi blochează resetarea parolei.
const MAILURI_LIMITE = ['confirmare' => [3, 12, 500], 'ai-deja-cont' => [3, 6, 300], 'resetare' => [3, 12, 300],
    'email-nou' => [3, 12, 200], 'retragere' => [3, 12, 300]];

// Se cheamă doar când mailul chiar ar pleca. Limita largă crește doar după cea îngustă: o singură rețea nu o poate umple.
function voie_mail($fel, $email)
{
    list($retea, $adresa, $zi) = MAILURI_LIMITE[$fel];
    if (!sub_limita('mail-' . $fel, $email . '|' . retea_curenta(), $retea, 3600) || !sub_limita('mail-' . $fel . '-total', $email, $adresa, 3600)) {
        return false;
    }
    if (!sub_limita('mail-zi', $fel, $zi, 86400)) {
        pune_setare('mail_limita_' . $fel, (string) time()); // semnalul din panou
        record_error('server', 'Mail: s-a atins limita pe zi pentru „' . $fel . '” (' . $zi . '); poate cere cineva mailuri în serie', 'mailuri.php', 0);
        return false;
    }
    return true;
}

// Codurile trimise până acum, și cele din mailurile care încă așteaptă, nu mai merg. Rămâne doar „nu eu am cerut” de pe adresa
// veche: altfel un intrus l-ar șterge schimbând parola.
function anuleaza_coduri($utilizator)
{
    interogare("DELETE FROM mailuri WHERE utilizator = ? AND stare = 'asteapta' AND sablon IN ('confirmare', 'resetare', 'email-nou')", [$utilizator]);
    interogare("DELETE FROM coduri WHERE utilizator = ? AND fel <> 'oprire-email'", [$utilizator]);
}

// Codul din link nu se scrie în coadă: se face abia când pleacă mailul, iar în bază rămâne doar amprenta lui.
function pune_mail($catre, $sablon, $date = [], $utilizator = null)
{
    $acum = time();
    adauga('mailuri', ['id' => id_nou(), 'utilizator' => $utilizator, 'catre' => $catre, 'sablon' => $sablon,
        'date' => json_encode($date, JSON_UNESCAPED_UNICODE), 'stare' => 'asteapta', 'urmatoarea' => $acum, 'creat' => $acum]);
}

function cod_nou($utilizator, $fel, $valabil, $date = null)
{
    $cod = bin2hex(random_bytes(32));
    adauga('coduri', ['amprenta' => hash('sha256', $cod), 'utilizator' => $utilizator, 'fel' => $fel, 'date' => $date, 'expira' => time() + $valabil]);
    return $cod;
}

// Trimite ce așteaptă, sub blocare (două cereri nu trimit același mail de două ori).
function trimite_mailurile()
{
    $lacat = lock_resource('mailuri', false);
    if (!$lacat) {
        return;
    }
    $acum = time();
    foreach (randuri('SELECT * FROM mailuri WHERE stare = ? AND urmatoarea <= ? ORDER BY urmatoarea LIMIT ' . MAIL_PE_RUNDA, ['asteapta', $acum]) as $m) {
        $incercari = (int) $m['incercari'] + 1;
        // încercarea se notează înainte: dacă serverul se oprește la mijloc, mailul se reia mai târziu, nu la nesfârșit
        interogare('UPDATE mailuri SET incercari = ?, urmatoarea = ? WHERE id = ?',
            [$incercari, $acum + MAIL_REINCERCARI[min($incercari, count(MAIL_REINCERCARI)) - 1], $m['id']]);
        try {
            $date = json_decode($m['date'], true) ?: [];
            if ($m['utilizator'] !== null && !in_array($m['sablon'], ['cont-sters', 'retragere'], true)
                && !un_rand('SELECT id FROM utilizatori WHERE id = ?', [$m['utilizator']])) {
                interogare('DELETE FROM mailuri WHERE id = ?', [$m['id']]); // contul s-a șters între timp
                continue;
            }
            // codul se face doar dacă mailul nu a fost anulat între timp (parolă schimbată, cont confirmat)
            $scris = tranzactie(function () use ($m, $date) {
                return un_rand('SELECT id FROM mailuri WHERE id = ?' . (pe_mysql() ? ' FOR UPDATE' : ''), [$m['id']])
                    ? mail_scris($m['sablon'], $date, (string) $m['utilizator']) : null;
            });
            if (!$scris) {
                continue;
            }
            livreaza($m['catre'], $scris);
            interogare("UPDATE mailuri SET stare = 'trimis', date = '{}' WHERE id = ?", [$m['id']]);
        } catch (Throwable $e) {
            if ($incercari >= count(MAIL_REINCERCARI)) {
                interogare("UPDATE mailuri SET stare = 'esuat', date = '{}' WHERE id = ?", [$m['id']]);
            }
            // mesajele noastre nu conțin adrese; ale serverului de mail ar putea, deci nu se notează
            record_error('server', 'mailul „' . $m['sablon'] . '” nu a plecat: ' . ($e instanceof EroareMail ? $e->getMessage() : get_class($e)), 'mailuri.php', 0);
        }
    }
    fclose($lacat);
}

class EroareMail extends RuntimeException
{
}

// ---------- textele ----------

function data_ro($timp)
{
    if (!$timp) {
        return '';
    }
    $luni = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
    return date('j', $timp) . ' ' . $luni[(int) date('n', $timp) - 1] . ' ' . date('Y', $timp);
}

// „o zi”, „7 zile”, „20 de zile”
function zile_text($cate)
{
    return $cate === 1 ? 'o zi' : $cate . ($cate >= 20 && ($cate % 100 === 0 || $cate % 100 >= 20) ? ' de' : '') . ' zile';
}

function lei($bani)
{
    return number_format($bani / 100, 2, ',', '.') . ' lei';
}

// Confirmarea contractului, pe suport durabil: esențialul condițiilor stă chiar în mail, nu doar pe site (OUG 34/2014, art. 8 alin. 7).
function contractul($d, $pret, $activ)
{
    $cine = (configuratie()['operator'] ?? []) + ['identitate' => 'creatorul Iamlio', 'adresa' => '', 'email' => 'contact@iamlio.ro', 'telefon' => ''];
    $luni = $activ || !empty($d['card']);
    return ['Contractul, pe scurt. Păstrează acest mail', array_values(array_filter([
        'Cine îți oferă accesul: ' . implode(', ', array_filter([$cine['identitate'], $cine['adresa'], $cine['email'], $cine['telefon']])) . '.',
        'Ce primești: acces complet la poveștile, jocurile și lecțiile de pe ' . adresa_site() . ', în browser, pentru familia ta.',
        'Cât costă: ' . $pret . ' pe lună, preț final. ' . ($luni ? 'Se reînnoiește automat și se plătește în fiecare lună, până anulezi. Nu există o durată minimă.'
            : 'Nu ai pus un card, deci nu se ia nimic până nu adaugi unul.'),
        'Cum anulezi: din pagina contului, ' . adresa_site('cont/') . ', cu butonul „Anulează accesul complet”, sau printr-un mail.',
        'Dreptul de retragere: în 14 zile de la prima plată, adică până pe ' . data_ro($d['retragere_pana'] ?? 0) . ', te poți retrage din contract fără să spui de ce și '
            . 'primești înapoi tot ce ai plătit, în cel mult 14 zile. O faci aici: ' . adresa_site('retragere.html') . ' sau îmi scrii: „Mă retrag din contractul privind '
            . 'accesul complet la Iamlio”, cu numele tău și emailul contului.',
        'Accesul a început imediat, la cererea ta. Dreptul de retragere rămâne întreg.',
        'Dacă ceva nu merge: scrie-mi și repar fără costuri; dacă nu reușesc, ai dreptul la un preț mai mic sau la bani înapoi. Te poți adresa oricând ANPC (https://anpc.ro).',
        'Termenii întregi' . (($d['versiune'] ?? '') !== '' ? ', versiunea ' . $d['versiune'] : '') . ': ' . adresa_site('termeni.html'),
    ]))];
}

// Un mail: subiect, titlu, paragrafe, buton (text, adresă), o notă mică și, la contract, o listă [titlu, rânduri].
function mail_scris($sablon, $d, $utilizator)
{
    $pret = !empty($d['suma']) ? lei($d['suma']) : (string) (configuratie()['pret']['text'] ?? '');
    $zile = zile_text((int) (configuratie()['proba_zile'] ?? 7));
    $cont = adresa_site('cont/');
    $ajutor = 'Ai o întrebare? Răspunde la acest mail sau scrie-mi la contact@iamlio.ro.';
    $nuEu = 'Dacă nu ai cerut tu asta, nu trebuie să faci nimic: ignoră mailul.';
    $cumAnulezi = 'Poți anula oricând, din pagina contului, cu un singur buton. Nu trebuie să îmi scrii și nu costă nimic.';
    switch ($sablon) {
        case 'confirmare':
            return ['Confirmă adresa ta de mail', 'Încă un pas și contul e gata',
                ['Ai cerut un cont pe Iamlio. Apasă butonul și alege parola: așa confirmi că adresa e a ta.', 'Linkul merge 24 de ore.'],
                ['Confirmă și alege parola', $cont . '#confirmare=' . cod_nou($utilizator, 'confirmare', COD_CONFIRMARE)],
                'Dacă nu ai cerut tu un cont, nu apăsa butonul: fără confirmare, contul se șterge singur.'];
        case 'ai-deja-cont':
            return ['Ai deja un cont pe Iamlio', 'Ai deja un cont',
                ['Cineva (probabil chiar tu) a cerut un cont nou sau un mail de confirmare pentru această adresă, dar contul ei e deja gata.',
                    'Intră cu parola pe care o știi. Dacă ai uitat-o, îți poți pune alta din pagina de intrare, cu „Am uitat parola”.'],
                ['Intră în cont', $cont . '#intrare'], $nuEu];
        case 'bun-venit':
            return ['Bine ai venit pe Iamlio!', 'Contul tău e gata',
                ['De acum, stelele, abțibildurile și poveștile preferate ale copilului se păstrează în cont și se văd pe orice dispozitiv.',
                    'Începeți cu partea gratuită: e a voastră oricând. Dacă vreți toate poveștile, jocurile și lecțiile, accesul complet '
                        . (!empty($d['proba']) ? 'are ' . $zile . ' gratuite, apoi costă ' . $pret . ' pe lună.' : 'costă ' . $pret . ' pe lună.')],
                ['Deschide contul', $cont], $ajutor];
        case 'resetare':
            return ['Parolă nouă pentru contul tău', 'Alege o parolă nouă',
                ['Ai cerut o parolă nouă. Apasă butonul și scrie-o. Linkul merge o singură dată, timp de o oră.'],
                ['Alege parola nouă', $cont . '#parola-noua=' . cod_nou($utilizator, 'resetare', COD_RESETARE)],
                $nuEu . ' Parola ta rămâne neschimbată.'];
        case 'parola-schimbata':
            return ['Parola contului tău s-a schimbat', 'Parola s-a schimbat',
                ['Parola contului tău Iamlio tocmai a fost schimbată, iar celelalte dispozitive au fost scoase din cont.'],
                ['Deschide contul', $cont], 'Nu ai schimbat-o tu? Cere imediat o parolă nouă din pagina de intrare și scrie-mi la contact@iamlio.ro.'];
        case 'email-nou':
            return ['Confirmă noua adresă de mail', 'Confirmă noua adresă',
                ['Ai cerut ca această adresă să fie cea a contului tău Iamlio. Apasă butonul ca să confirmi. Linkul merge 24 de ore.'],
                ['Confirmă adresa nouă', $cont . '#email-nou=' . cod_nou($utilizator, 'email-nou', COD_CONFIRMARE, (string) ($d['email'] ?? ''))], $nuEu];
        case 'email-cerut':
            return ['Cineva vrea să schimbe adresa contului tău', 'S-a cerut altă adresă pentru cont',
                ['Din contul tău Iamlio s-a cerut mutarea pe altă adresă de mail. Dacă ai cerut-o tu, nu trebuie să faci nimic.',
                    'Dacă nu, apasă butonul: adresa rămâne aceasta (sau revine la ea), toate dispozitivele ies din cont și îți trimit un link pentru o '
                        . 'parolă nouă. Butonul merge 3 zile.'],
                ['Nu eu am cerut asta', $cont . '#opreste-email=' . cod_nou($utilizator, 'oprire-email', COD_OPRIRE, json_encode($d))],
                'Ai o întrebare? Scrie-mi la contact@iamlio.ro.'];
        case 'email-schimbat':
            return ['Adresa contului tău s-a schimbat', 'Contul are altă adresă',
                ['Contul tău Iamlio folosește de acum altă adresă de mail. La aceasta nu mai primești mesaje despre cont.'],
                null, 'Nu ai schimbat-o tu? Apasă „Nu eu am cerut asta” din mailul de dinainte sau scrie-mi imediat la contact@iamlio.ro.'];
        case 'proba-a-inceput':
            $plata = !empty($d['card'])
                ? 'Azi nu plătești nimic. Prima plată, de ' . $pret . ', se face pe ' . data_ro($d['prima_plata'] ?? 0) . ', apoi în fiecare lună, până anulezi. '
                    . 'Dacă anulezi înainte de această dată, nu plătești nimic.'
                : 'Zilele gratuite se încheie pe ' . data_ro($d['prima_plata'] ?? 0) . '. Nu ai pus un card, deci nu se ia nimic singur; ca să continui (' . $pret
                    . ' pe lună), adaugă un card din pagina contului.';
            return ['Au început cele ' . $zile . ' gratuite', 'Totul e deschis, ' . $zile . ' gratuit',
                ['Toate poveștile, jocurile și lecțiile sunt deschise. Distracție plăcută!', $plata, $cumAnulezi], ['Contul meu', $cont], $ajutor, contractul($d, $pret, false)];
        case 'proba-se-termina':
            return ['Zilele gratuite se termină pe ' . data_ro($d['prima_plata'] ?? 0), 'Mai sunt câteva zile gratuite',
                ['Zilele gratuite se termină pe ' . data_ro($d['prima_plata'] ?? 0) . '. De atunci, accesul complet costă ' . $pret . ' pe lună și se reînnoiește singur.',
                    'Dacă vrei să continui, nu trebuie să faci nimic. Dacă nu, anulează înainte de această dată și nu plătești nimic.', $cumAnulezi],
                ['Contul meu', $cont], $ajutor];
        case 'abonament-activ':
            return ['Accesul complet e activ', 'Mulțumesc că ești alături de Lio!',
                ['Prima plată: ' . $pret . ', pe ' . data_ro($d['plata'] ?? time()) . '. Următoarea: ' . $pret . ', pe ' . data_ro($d['pana_la'] ?? 0) . ', apoi în fiecare lună.',
                    'Facturile și cardul le găsești în pagina contului. ' . $cumAnulezi], ['Contul meu', $cont], $ajutor, contractul($d, $pret, true)];
        case 'plata-esuata':
            return ['Plata pentru accesul complet nu a reușit', 'Plata nu a reușit',
                ['Banca nu a aprobat plata de ' . $pret . '. Se întâmplă des: un card expirat sau prea puțini bani pe el.',
                    'Totul rămâne deschis până pe ' . data_ro($d['pana_la'] ?? 0) . '. Verifică sau schimbă cardul din pagina contului; plata se încearcă din nou singură.'],
                ['Schimbă cardul', $cont], 'Dacă nu mai vrei accesul complet, îl poți anula din aceeași pagină. ' . $ajutor];
        case 'anulare':
            $pana = (int) ($d['pana_la'] ?? 0);
            return ['Accesul complet a fost anulat', 'Ai anulat accesul complet',
                [$pana > time() ? 'Nu mai plătești nimic. Totul rămâne deschis până pe ' . data_ro($pana) . '.' : 'Nu mai plătești nimic. Accesul complet s-a încheiat.',
                    'După aceea, contul și progresul copilului rămân, cu partea gratuită. Te poți răzgândi oricând, din pagina contului.'],
                ['Contul meu', $cont], $ajutor];
        case 'retragere':
            return ['Am primit cererea ta de retragere', 'Cererea de retragere a fost primită',
                ['Am înregistrat retragerea din contract pe ' . data_ro($d['timp'] ?? 0) . ', la ora ' . date('H:i', (int) ($d['timp'] ?? 0))
                    . '. Numărul cererii: ' . ($d['numar'] ?? '') . '.',
                    !empty($d['oprit']) ? 'Accesul complet s-a oprit și nu se mai ia nicio plată.' : 'Verific cererea și îți răspund la această adresă.',
                    'Dacă ai plătit, banii se întorc pe același card, în cel mult 14 zile de la cerere.'],
                null, 'Păstrează acest mail ca dovadă. Dacă nu ai trimis tu cererea, scrie-mi la contact@iamlio.ro.'];
        case 'cont-sters':
            $bani = '';
            if (($d['numar'] ?? '') !== '') {
                $bani = 'Te-ai retras și din contract (cererea ' . $d['numar'] . '). Banii plătiți se întorc pe același card, în cel mult 14 zile.';
            } elseif (!empty($d['retragere_pana'])) {
                $bani = 'Ai plătit de curând. Până pe ' . data_ro($d['retragere_pana']) . ' te mai poți retrage din contract și primești toți banii înapoi, chiar dacă nu mai ai '
                    . 'cont: ' . adresa_site('retragere.html') . ' sau răspunde la acest mail.';
            }
            return ['Contul tău a fost șters', 'Contul a fost șters',
                array_values(array_filter(['Contul tău Iamlio și progresul din el au fost șterse. Dacă aveai acces complet, s-a oprit și nu se mai ia nicio plată.', $bani,
                    'Facturile rămân la procesatorul de plăți, cât cere legea.', 'Mulțumesc că ați stat cu Lio!'])), null, $ajutor];
        case 'proba-mail':
            return ['Mail de probă de la Iamlio', 'Mailurile merg!', ['Dacă citești asta, site-ul poate trimite mailuri.'], null, 'Trimis din panoul de administrare.'];
    }
    throw new EroareMail('șablon necunoscut');
}

function mail_text($m)
{
    list(, $titlu, $paragrafe, $buton, $nota, $lista) = array_pad($m, 6, null);
    return $titlu . "\n\n" . implode("\n\n", $paragrafe) . ($buton ? "\n\n" . $buton[0] . ":\n" . $buton[1] : '')
        . ($lista ? "\n\n" . $lista[0] . "\n\n- " . implode("\n- ", $lista[1]) : '') . "\n\n" . $nota
        . "\n\n--\nIamlio · " . adresa_site() . "\n";
}

function mail_html($m)
{
    list($subiect, $titlu, $paragrafe, $buton, $nota, $lista) = array_pad($m, 6, null);
    $h = function ($text) { return htmlspecialchars($text, ENT_QUOTES, 'UTF-8'); };
    $legat = function ($text) use ($h) { // adresele din text se pot apăsa
        return preg_replace('~https?://[^\s<&]*[^\s<&.,;)]~', '<a href="$0" style="color:#8A3A05">$0</a>', $h($text));
    };
    $corp = '';
    foreach ($paragrafe as $p) {
        $corp .= '<p style="margin:0 0 16px;font-size:17px;line-height:1.5">' . $legat($p) . '</p>';
    }
    if ($buton) {
        $corp .= '<p style="margin:24px 0"><a href="' . $h($buton[1]) . '" style="display:inline-block;background:#A8480A;color:#ffffff;'
            . 'text-decoration:none;font-weight:bold;font-size:18px;padding:14px 28px;border-radius:28px">' . $h($buton[0]) . '</a></p>'
            . '<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#6B5344">Dacă butonul nu merge, copiază adresa în browser:<br>'
            . '<span style="word-break:break-all">' . $h($buton[1]) . '</span></p>';
    }
    if ($lista) {
        $corp .= '<h2 style="margin:24px 0 8px;font-size:17px;line-height:1.3">' . $h($lista[0]) . '</h2><ul style="margin:0;padding-left:20px;font-size:14px;line-height:1.5">';
        foreach ($lista[1] as $rand) {
            $corp .= '<li style="margin:0 0 8px">' . $legat($rand) . '</li>';
        }
        $corp .= '</ul>';
    }
    return '<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'
        . $h($subiect) . '</title></head><body style="margin:0;padding:24px 12px;background:#FFF4E0;color:#3B2A20;font-family:Arial,Helvetica,sans-serif">'
        . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">'
        . '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px"><tr><td style="padding:28px">'
        . '<img src="' . $h(adresa_site('assets/img/icon-192.png')) . '" alt="Lio, puiul de leu" width="72" height="72" style="display:block;border-radius:18px;margin:0 0 16px">'
        . '<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">' . $h($titlu) . '</h1>' . $corp
        . '<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #F0DFC8;font-size:14px;line-height:1.5;color:#6B5344">' . $h($nota) . '</p>'
        . '</td></tr></table><p style="font-size:13px;color:#6B5344">Iamlio · povești, jocuri și lecții pentru copii · <a href="' . $h(adresa_site()) . '" style="color:#6B5344">'
        . $h(preg_replace('#^https?://|/$#', '', adresa_site())) . '</a></p></td></tr></table></body></html>';
}

// ---------- livrarea ----------

function adresa_expeditor()
{
    $adresa = email_curat(secret('SMTP_FROM'));
    return $adresa !== '' ? $adresa : 'contact@iamlio.ro';
}

function livreaza($catre, $scris)
{
    $catre = email_curat($catre); // nimic care să poată adăuga antete
    if ($catre === '') {
        throw new EroareMail('adresă greșită');
    }
    $de = adresa_expeditor();
    $granita = 'iamlio-' . bin2hex(random_bytes(12));
    $antete = ['From: Lio <' . $de . '>', 'Reply-To: contact@iamlio.ro', 'Date: ' . date('r'),
        'Message-ID: <' . bin2hex(random_bytes(16)) . '@' . explode('@', $de)[1] . '>', 'MIME-Version: 1.0', 'Auto-Submitted: auto-generated',
        'Content-Type: multipart/alternative; boundary="' . $granita . '"'];
    $corp = '';
    foreach (['plain' => mail_text($scris), 'html' => mail_html($scris)] as $fel => $text) {
        $corp .= "--$granita\r\nContent-Type: text/$fel; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text), 76, "\r\n");
    }
    $corp .= "--$granita--\r\n";
    $subiect = '=?UTF-8?B?' . base64_encode($scris[0]) . '?=';
    if (secret('SMTP_HOST') !== '') {
        prin_smtp($de, $catre, implode("\r\n", array_merge(['To: <' . $catre . '>', 'Subject: ' . $subiect], $antete)) . "\r\n\r\n" . $corp);
        return;
    }
    if (!function_exists('mail') || !@mail($catre, $subiect, $corp, implode("\r\n", $antete))) {
        throw new EroareMail('funcția mail() a serverului a refuzat; pune secretele SMTP_*');
    }
}

// SMTP autentificat, mereu criptat, cu certificatul verificat. Fără criptare merge doar un server de pe aceeași mașină (testele).
function prin_smtp($de, $catre, $mesaj)
{
    $gazda = secret('SMTP_HOST');
    $port = (int) (secret('SMTP_PORT') ?: 465);
    $local = in_array($gazda, ['127.0.0.1', 'localhost'], true) && secret('SMTP_CRIPTARE') === 'fara';
    $context = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'peer_name' => $gazda, 'SNI_enabled' => true]]);
    $legatura = @stream_socket_client(($port === 465 && !$local ? 'ssl://' : 'tcp://') . $gazda . ':' . $port, $nr, $text, 10, STREAM_CLIENT_CONNECT, $context);
    if (!$legatura) {
        throw new EroareMail('nu mă pot conecta la serverul de mail');
    }
    stream_set_timeout($legatura, 15);
    $spune = function ($comanda, $asteptat, $pas) use ($legatura) {
        if ($comanda !== null && fwrite($legatura, $comanda . "\r\n") === false) {
            throw new EroareMail("legătura s-a întrerupt la pasul $pas");
        }
        $raspuns = '';
        do {
            $rand = fgets($legatura, 2048);
            if ($rand === false) {
                throw new EroareMail("serverul de mail nu răspunde la pasul $pas");
            }
            $raspuns .= $rand;
        } while (isset($rand[3]) && $rand[3] === '-');
        if (!in_array((int) substr($rand, 0, 3), $asteptat, true)) {
            throw new EroareMail("serverul de mail a refuzat pasul $pas (cod " . (int) substr($rand, 0, 3) . ')');
        }
        return $raspuns;
    };
    try {
        $eu = (string) parse_url(adresa_site(), PHP_URL_HOST);
        $spune(null, [220], 'salut');
        $spune('EHLO ' . $eu, [250], 'EHLO');
        if ($port !== 465 && !$local) {
            $spune('STARTTLS', [220], 'STARTTLS');
            if (!@stream_socket_enable_crypto($legatura, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT)) {
                throw new EroareMail('certificatul serverului de mail nu e valabil');
            }
            $spune('EHLO ' . $eu, [250], 'EHLO');
        }
        if (secret('SMTP_USER') !== '') {
            $spune('AUTH LOGIN', [334], 'autentificare');
            $spune(base64_encode(secret('SMTP_USER')), [334], 'autentificare');
            $spune(base64_encode(secret('SMTP_PASSWORD')), [235], 'autentificare');
        }
        $spune('MAIL FROM:<' . $de . '>', [250], 'expeditor');
        $spune('RCPT TO:<' . $catre . '>', [250, 251], 'destinatar');
        $spune('DATA', [354], 'mesaj');
        $spune(preg_replace('/^\./m', '..', rtrim($mesaj, "\r\n")) . "\r\n.", [250], 'mesaj');
        @fwrite($legatura, "QUIT\r\n");
    } finally {
        fclose($legatura);
    }
}
