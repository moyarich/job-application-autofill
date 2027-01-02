import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export function createUsers(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  async function registerUser(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const { username, email, password, confirmPassword } = raw as Record<string, unknown>;
    if (typeof username !== "string" || !/^[A-Za-z0-9_.-]{3,64}$/.test(username) ||
        typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== "string" || password.length < 12 || password.length > 128 ||
        password !== confirmPassword) return null;
    const normalizedEmail = email.trim().toLowerCase();
    const salt = randomBytes(16);
    const hash = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
        if (error) reject(error); else resolve(key);
      });
    });
    const user = { id: randomUUID(), username, email: normalizedEmail, createdAt: new Date().toISOString() };
    const result = db.prepare("INSERT INTO users (id, username, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .run(user.id, user.username, user.email, salt.toString("hex") + ":" + hash.toString("hex"), user.createdAt);
    return result.changes ? user : null;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  )`);
  const digest = (token: string) => createHash("sha256").update(token).digest("hex");
  const publicFields = "id, username, email, created_at AS createdAt";
  async function loginUser(raw: unknown) {
    if (!raw || typeof raw !== "object") return null;
    const { identifier, password } = raw as Record<string, unknown>;
    if (typeof identifier !== "string" || identifier.length > 254 ||
        typeof password !== "string" || password.length > 128) return null;
    const row = db.prepare("SELECT id, password_hash FROM users WHERE username = ? OR email = ?")
      .get(identifier.trim(), identifier.trim()) as { id: string; password_hash: string } | undefined;
    const [salt, expected] = (row?.password_hash ?? ("00".repeat(16) + ":" + "00".repeat(64))).split(":");
    const hash = await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, Buffer.from(salt, "hex"), 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
        if (error) reject(error); else resolve(key);
      });
    });
    if (!timingSafeEqual(hash, Buffer.from(expected, "hex")) || !row) return null;
    // A concurrent password change may have occurred during scrypt verification.
    const current = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(row.id);
    if (current?.password_hash !== row.password_hash) return null;
    const token = randomBytes(32).toString("hex");
    db.prepare("DELETE FROM user_sessions WHERE expires_at <= ?").run(Date.now());
    db.prepare("INSERT INTO user_sessions VALUES (?, ?, ?)").run(digest(token), row.id, Date.now() + 86400000);
    return { token, user: db.prepare("SELECT " + publicFields + " FROM users WHERE id = ?").get(row.id) };
  }
  function sessionUser(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    return db.prepare("SELECT " + publicFields + " FROM users WHERE id = (SELECT user_id FROM user_sessions WHERE token_hash = ? AND expires_at > ?)")
      .get(digest(token), Date.now()) ?? null;
  }
  function logoutUser(token: string) {
    db.prepare("DELETE FROM user_sessions WHERE token_hash = ?").run(digest(token));
  }
  async function changePassword(token: string, raw: unknown) {
    const user = sessionUser(token);
    if (!user || !raw || typeof raw !== "object") return false;
    const { currentPassword, password, confirmPassword } = raw as Record<string, unknown>;
    if (typeof currentPassword !== "string" || currentPassword.length > 128 ||
        typeof password !== "string" || password.length < 12 || password.length > 128 ||
        password !== confirmPassword) return false;
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string } | undefined;
    if (!row) return false;
    const [salt, expected] = row.password_hash.split(":");
    const derive = (value: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => {
      scrypt(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
        if (error) reject(error); else resolve(key);
      });
    });
    if (!timingSafeEqual(await derive(currentPassword, Buffer.from(salt, "hex")), Buffer.from(expected, "hex"))) return false;
    const nextSalt = randomBytes(16);
    const nextHash = await derive(password, nextSalt);
    db.exec("BEGIN IMMEDIATE");
    try {
      const updated = db.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ? AND EXISTS (SELECT 1 FROM user_sessions WHERE token_hash = ? AND user_id = ? AND expires_at > ?)")
        .run(nextSalt.toString("hex") + ":" + nextHash.toString("hex"), user.id, row.password_hash, digest(token), user.id, Date.now());
      if (updated.changes) db.prepare("DELETE FROM user_sessions WHERE user_id = ?").run(user.id);
      db.exec("COMMIT");
      return Boolean(updated.changes);
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { registerUser, loginUser, sessionUser, logoutUser, changePassword };
}
