<?php
// Doar pentru teste: serverul de dezvoltare al PHP nu citește .htaccess, deci regula conținutului cu abonament se repetă aici
// (citită din .htaccess-ul site-ului, ca să nu fie alta). Pe Apache adevărat o încearcă tests/e2e/apache.test.mjs.
// Rulare: php -S 127.0.0.1:8000 -t <site> tests/e2e/ruter.php
$radacina = $_SERVER['DOCUMENT_ROOT'];
$cale = ltrim(rawurldecode((string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)), '/');
if ((preg_match('#^api/data(/|$)#', $cale) && !getenv('FARA_HTACCESS')) || preg_match('#(^|/)\.#', $cale)) {
    http_response_code(403);
    exit;
}
$reguli = (string) file_get_contents($radacina . '/.htaccess');
$deschis = preg_match('#^  RewriteRule (\S+) - \[L\]$#m', $reguli, $m) && preg_match('#' . $m[1] . '#', $cale);
if (!$deschis && preg_match('#^  RewriteRule (\S+) api/continut\.php\?f=\$1 \[L\]$#m', $reguli, $m) && preg_match('#' . $m[1] . '#', $cale)
    && (strpos($reguli, 'iamlio_proba=') === false || isset($_COOKIE['iamlio_proba']))) {
    $_GET = ['f' => $cale];
    $_SERVER['SCRIPT_NAME'] = '/api/continut.php';
    chdir($radacina . '/api');
    require $radacina . '/api/continut.php';
    exit;
}
return false;
