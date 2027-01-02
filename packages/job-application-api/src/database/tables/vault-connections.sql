-- One private vault connection for each application account.
CREATE TABLE IF NOT EXISTS vault_connections (
  profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  server_url TEXT NOT NULL,
  auto_unlock INTEGER NOT NULL CHECK(auto_unlock IN (0,1)),
  encrypted_credentials TEXT,
  nonce TEXT,
  auth_tag TEXT,
  updated_at TEXT NOT NULL,
  CHECK (
    (auto_unlock=0 AND encrypted_credentials IS NULL AND nonce IS NULL AND auth_tag IS NULL)
    OR
    (auto_unlock=1 AND encrypted_credentials IS NOT NULL AND nonce IS NOT NULL AND auth_tag IS NOT NULL)
  )
);
