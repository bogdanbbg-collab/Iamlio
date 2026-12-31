<?php
// Doar pentru teste: adresa vizitatorului din X-Forwarded-For, ca un singur calculator să poată juca mai multe rețele.
if (isset($_SERVER['HTTP_X_FORWARDED_FOR'])) {
    $_SERVER['REMOTE_ADDR'] = $_SERVER['HTTP_X_FORWARDED_FOR'];
}
