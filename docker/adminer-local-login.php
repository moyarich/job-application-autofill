<?php
// SQLite has no database login; require a separate local administrator password.
class MoyaLocalLogin {
    function login($login, $password) {
        $expected = getenv('MOYA_DB_VIEWER_PASSWORD');
        return is_string($expected) && strlen($expected) >= 12
            && $login === 'admin' && hash_equals($expected, $password);
    }
}
return new MoyaLocalLogin();
