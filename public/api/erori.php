<?php
// Erorile din browserele vizitatorilor (JavaScript, imagini sau fișiere audio care nu se încarcă), pentru panoul
// de administrare. POST cu JSON {tip, mesaj, sursa, linie, pagina}. Nu conține date personale: doar mesajul
// erorii, fișierul, pagina și familia browserului (ex. „Safari · telefon”). Se păstrează 14 zile.
require __DIR__ . '/comun.php';

const TYPES = ['js', 'promisiune', 'imagine', 'audio', 'alta'];
const MAX_PER_NETWORK_DAY = 30;
const ALWAYS_NOTED = 3; // primele ale fiecărei rețele se notează oricâte rapoarte false ar fi venit azi din altă parte

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    send_json(405, ['error' => 'metodă nepermisă']);
}
refuse_other_sites();
$raw = (string) file_get_contents('php://input', false, null, 0, 4096);
$report = json_decode($raw, true);
if (!is_array($report) || text_param($report, 'mesaj') === '') {
    send_json(400, ['error' => 'raport invalid']);
}

$sent = count_mark('erori', MAX_PER_NETWORK_DAY); // amprente HMAC, păstrate o zi
if ($sent > MAX_PER_NETWORK_DAY) {
    send_json(429, ['error' => 'prea multe rapoarte']);
}

$type = in_array(text_param($report, 'tip'), TYPES, true) ? $report['tip'] : 'alta';
$line = isset($report['linie']) && is_int($report['linie']) ? $report['linie'] : 0;
// după # și ? pot sta coduri din mail (cont/#parola-noua=…): se taie; din pagină rămâne doar povestea
$clean = function ($url) { return preg_split('/[?#]/', $url)[0]; };
$page = text_param($report, 'pagina');
$story = preg_match('/^[^#]*[?&](id=[a-z0-9-]+)(?:[&#]|$)/D', $page, $m) ? '?' . $m[1] : '';
$message = preg_replace('/[?#][^\s"\'<>)]*[a-f0-9]{32,}[^\s"\'<>)]*|[a-f0-9]{64}/i', '…', $report['mesaj']);
record_error($type, without_private_stories($message), without_private_stories($clean(text_param($report, 'sursa'))), $line,
    rtrim(without_private_stories($clean($page) . $story), '?'), $sent > 0 && $sent <= ALWAYS_NOTED);
send_json(200, ['primit' => true]);
