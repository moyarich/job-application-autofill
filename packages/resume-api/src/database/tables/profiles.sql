-- The account and its sole profile share one immutable identifier.
CREATE TABLE profiles (
 id TEXT PRIMARY KEY,
 username TEXT NOT NULL COLLATE NOCASE UNIQUE,
 password_hash TEXT NOT NULL,
 is_admin INTEGER NOT NULL CHECK(is_admin IN (0,1)),
 name TEXT NOT NULL,
 created_at TEXT NOT NULL
);
