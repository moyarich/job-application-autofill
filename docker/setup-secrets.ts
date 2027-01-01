import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function setupEncryptionKey(root: string) {
  const directory = resolve(root, ".secrets");
  const filename = resolve(directory, "encryption_key");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory())
    throw new Error("The secrets directory must not be a symbolic link.");
  chmodSync(directory, 0o700);
  if (!existsSync(filename)) {
    if (existsSync(resolve(root, "sqlite-data/workspace-v22.sqlite")))
      throw new Error("Encryption key missing. Restore the key or explicitly initialize a fresh workspace.");
    writeFileSync(filename, randomBytes(32).toString("base64") + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  if (!lstatSync(filename).isFile())
    throw new Error("The encryption key must be a regular file.");
  chmodSync(filename, 0o600);
  const key = readFileSync(filename, "utf8").trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || Buffer.from(key, "base64").length !== 32)
    throw new Error("Invalid encryption key.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  setupEncryptionKey(fileURLToPath(new URL("..", import.meta.url)));
