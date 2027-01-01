import { randomBytes, randomUUID, scrypt } from "node:crypto";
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
  return { registerUser };
}
