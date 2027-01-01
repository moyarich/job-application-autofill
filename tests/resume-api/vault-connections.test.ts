import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { openStore } from "../../packages/resume-api/src/database/store.ts";

const directories: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

it("encrypts each account's automatic vault login and removes its secrets independently", () => {
  const directory = mkdtempSync(join(tmpdir(), "moya-vault-"));
  directories.push(directory);
  const keyFile = join(directory, "encryption_key");
  writeFileSync(keyFile, randomBytes(32).toString("base64") + "\n", { mode: 0o600 });
  vi.stubEnv("MOYA_ENCRYPTION_KEY_FILE", keyFile);
  const dbFile = join(directory, "workspace.sqlite");
  const store = openStore(dbFile);
  const a = store.registerUser("alpha", "fixture-hash-a");
  const b = store.registerUser("beta", "fixture-hash-b");
  const details = {
    serverUrl: "http://vaultwarden",
    clientId: "private-client-id",
    clientSecret: "private-client-secret",
    masterPassword: "private-master-password",
    autoUnlock: true,
  };
  try {
    expect(store.saveVaultConnection(a, details)).toEqual({
      serverUrl: "http://vaultwarden", autoUnlock: true,
    });
    const sql = new DatabaseSync(dbFile);
    try {
      const row = sql.prepare("SELECT encrypted_credentials AS secret, nonce, auth_tag AS tag FROM vault_connections WHERE profile_id=?")
        .get(a) as { secret: string; nonce: string; tag: string };
      expect(row.secret).toBeTruthy();
      expect(row.secret).not.toContain("private-client-secret");
      expect(row.secret).not.toContain("private-master-password");
      expect(row.nonce).toBeTruthy();
      expect(row.tag).toBeTruthy();
    } finally { sql.close(); }
    expect(store.getVaultCredentials(a)).toEqual(details);
    expect(store.getVaultCredentials(b)).toBeNull();
    expect(store.saveVaultConnection(b, { ...details, autoUnlock: false })).toEqual({
      serverUrl: "http://vaultwarden", autoUnlock: false,
    });
    expect(store.getVaultCredentials(b)).toBeNull();
    store.deleteVaultConnection(a);
    expect(store.getVaultConnection(a)).toBeNull();
    expect(store.getVaultConnection(b)).not.toBeNull();
  } finally {
    store.close();
  }
});

it("rejects a missing or replaced installation key instead of silently re-encrypting", () => {
  const directory = mkdtempSync(join(tmpdir(), "moya-key-"));
  directories.push(directory);
  const keyFile = join(directory, "encryption_key");
  writeFileSync(keyFile, randomBytes(32).toString("base64") + "\n");
  vi.stubEnv("MOYA_ENCRYPTION_KEY_FILE", keyFile);
  const store = openStore(join(directory, "db.sqlite"));
  try {
    const id = store.registerUser("candidate", "hash");
    store.saveVaultConnection(id, {
      serverUrl: "http://vaultwarden",
      clientId: "id", clientSecret: "secret", masterPassword: "master",
      autoUnlock: true,
    });
    writeFileSync(keyFile, randomBytes(32).toString("base64") + "\n");
    expect(() => store.getVaultCredentials(id)).toThrow();
    expect(readFileSync(keyFile, "utf8").trim()).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  } finally { store.close(); }
});
