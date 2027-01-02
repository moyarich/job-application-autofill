import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { rmSync } from "node:fs";
import { spawn } from "node:child_process";
import type { EmployerAccountIdentity } from "./employer-account.ts";

export type AccountCredentials = { email: string; password: string };
export type VaultConnectionConfig = {
  serverUrl: string;
  clientId: string;
  clientSecret: string;
  masterPassword: string;
  autoUnlock: boolean;
};
type VaultItem = {
  id: string;
  name: string;
  type: number;
  login?: {
    username?: string;
    password?: string;
    uris?: { uri: string; match: number }[];
  };
};
type Command = (args: string[], input?: string) => Promise<string>;
type Cache = { directory: string; session: string; serverUrl: string };

let resolver: (profileId: string) => VaultConnectionConfig | null = () => null;
const ephemeral = new Map<string, VaultConnectionConfig>();
const sessions = new Map<string, Cache>();
let queue = Promise.resolve();

export class VaultError extends Error {}

export function configureVaultConnectionResolver(
  getConnection: (profileId: string) => VaultConnectionConfig | null,
) {
  resolver = getConnection;
}

export function setTemporaryVaultConnection(
  profileId: string,
  config: VaultConnectionConfig | null,
) {
  clearVaultSession(profileId);
  if (config) ephemeral.set(profileId, config);
}

export function clearVaultSession(profileId: string) {
  ephemeral.delete(profileId);
  const cached = sessions.get(profileId);
  sessions.delete(profileId);
  if (cached) rmSync(cached.directory, { recursive: true, force: true });
}

function connection(profileId?: string) {
  if (!profileId) return null;
  return ephemeral.get(profileId) ?? resolver(profileId);
}

export function vaultEnabled(profileId?: string) {
  return Boolean(connection(profileId));
}

export function vaultMode(profileId?: string) {
  const config = connection(profileId);
  return config ? (config.autoUnlock ? "automatic" : "manual") : "disabled";
}

export function credentialKey(
  profileId: string,
  identity: EmployerAccountIdentity,
  accountId?: string,
) {
  if (!accountId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId)) throw new Error("Invalid credential account identifier.");
  return [
    "job-application-autofill",
    "accounts",
    accountId,
    profileId,
    identity.provider,
    identity.employerKey,
    identity.host,
  ].map(encodeURIComponent).join("/");
}

/** Accept the internal local service or a trusted HTTPS vault. No URL credentials. */
export function validateVaultConnection(input: unknown): VaultConnectionConfig {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new VaultError("Enter valid Vaultwarden connection details.");
  const value = input as Record<string, unknown>;
  const { serverUrl, clientId, clientSecret, masterPassword, autoUnlock } = value;
  if (
    typeof serverUrl !== "string" || serverUrl.length > 2048 ||
    typeof clientId !== "string" || !clientId || clientId.length > 1024 ||
    typeof clientSecret !== "string" || !clientSecret || clientSecret.length > 2048 ||
    typeof masterPassword !== "string" || !masterPassword || masterPassword.length > 1024 ||
    typeof autoUnlock !== "boolean"
  ) throw new VaultError("Enter valid Vaultwarden connection details.");
  let parsed: URL;
  try { parsed = new URL(serverUrl); }
  catch { throw new VaultError("Invalid vault server URL."); }
  // Upgrade saved connections to the bundled service before sending credentials.
  if (parsed.href === "http://vaultwarden/") parsed = new URL("https://vaultwarden:80");
  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname || parsed.username || parsed.password ||
    parsed.search || parsed.hash || parsed.pathname !== "/"
  ) throw new VaultError("Use an HTTPS Vaultwarden URL.");
  return {
    serverUrl: parsed.origin,
    clientId, clientSecret, masterPassword, autoUnlock,
  };
}

// Secrets never enter command arguments, standard output errors, or persistent CLI directories.
async function run(
  args: string[],
  env: NodeJS.ProcessEnv,
  input?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let done = false;
    const fail = () => finish(false);
    let output = "";
    const child = spawn("bw", args, {
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
        ...env,
      },
    });
    const timer = setTimeout(() => { child.kill(); fail(); }, 30000);
    function finish(ok: boolean) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) resolve(output);
      else reject(new VaultError("Vaultwarden unavailable. Check the connection and vault credentials."));
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
      if (output.length > 8_000_000) { child.kill(); fail(); }
    });
    child.on("error", fail);
    child.on("close", (code) => finish(code === 0));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

function command(cached: Cache): Command {
  return (args, input) =>
    run(args, {
      BITWARDENCLI_APPDATA_DIR: cached.directory,
      BW_SESSION: cached.session,
    }, input);
}

function safeRemove(directory: string) {
  rmSync(directory, { recursive: true, force: true });
}

async function openNew(config: VaultConnectionConfig): Promise<Cache> {
  // Isolate every account's Bitwarden configuration and unlock token in tmpfs.
  const directory = await mkdtemp("/dev/shm/moya-bw-");
  const passwordFile = directory + "/unlock-password";
  const env = { BITWARDENCLI_APPDATA_DIR: directory };
  try {
    await run(["config", "server", config.serverUrl], env);
    await run(["login", "--apikey", "--quiet"], {
      ...env, BW_CLIENTID: config.clientId, BW_CLIENTSECRET: config.clientSecret,
    });
    await writeFile(passwordFile, config.masterPassword, { mode: 0o600, flag: "wx" });
    let session: string;
    try {
      session = (await run(["unlock", "--passwordfile", passwordFile, "--raw"], env)).trim();
    } finally {
      await unlink(passwordFile).catch(() => {});
    }
    if (!session) throw new VaultError("Vault unlock failed.");
    const cached = { directory, session, serverUrl: config.serverUrl };
    await verifyConnected(cached);
    return cached;
  } catch {
    await rm(directory, { recursive: true, force: true });
    throw new VaultError("Vaultwarden login or unlock failed. Check Connections.");
  }
}

async function verifyConnected(cached: Cache) {
  const bw = command(cached);
  const status = JSON.parse(await bw(["status"])) as { status?: string; serverUrl?: string };
  if (
    status.status !== "unlocked" ||
    status.serverUrl?.replace(/\/$/, "") !== cached.serverUrl
  ) throw new VaultError("Vault session is locked or connected to a different server.");
  await bw(["sync"]);
}

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation);
  queue = next.then(() => {}, () => {});
  return next;
}

/** Validate before saving; never persist a broken connection. */
export function verifyVaultConnection(config: VaultConnectionConfig): Promise<void> {
  return serialized(async () => {
    const cached = await openNew(config);
    safeRemove(cached.directory);
  });
}

/** Retry authentication once; never retry an uncertain employer-credential write. */
function withVault<T>(
  profileId: string,
  operation: (bw: Command) => Promise<T>,
): Promise<T> {
  return serialized(async () => {
    try {
      const config = connection(profileId);
      if (!config) throw new VaultError("Connect your Vaultwarden account in Connections.");
      let cached = sessions.get(profileId);
      if (cached?.serverUrl !== config.serverUrl) {
        if (cached) clearCached(profileId);
        cached = undefined;
      }
      if (cached) {
        try { await verifyConnected(cached); }
        catch {
          clearCached(profileId);
          cached = undefined;
        }
      }
      if (!cached) {
        cached = await openNew(config);
        sessions.set(profileId, cached);
      }
      return await operation(command(cached));
    } catch {
      throw new VaultError("Vaultwarden unavailable or invalid. Check your own vault connection in Connections.");
    }
  });
}

function clearCached(profileId: string) {
  const cached = sessions.get(profileId);
  sessions.delete(profileId);
  if (cached) safeRemove(cached.directory);
}

export async function checkVault(profileId: string) {
  await withVault(profileId, async () => undefined);
}

async function findItem(bw: Command, key: string): Promise<VaultItem | null> {
  const items = JSON.parse(await bw(["list", "items", "--search", key])) as VaultItem[];
  const matches = items.filter((item) => item.name === key);
  if (matches.length > 1) throw new VaultError("Duplicate employer credentials in vault.");
  return matches[0] ?? null;
}

export async function readEmployerCredentials(
  profileId: string,
  identity: EmployerAccountIdentity,
  accountId?: string,
): Promise<AccountCredentials | null> {
  const key = credentialKey(profileId, identity, accountId);
  if (!vaultEnabled(accountId)) return null;
  const item = await withVault(accountId!, (bw) => findItem(bw, key));
  if (!item) return null;
  if (item.type !== 1 || !item.login?.username || !item.login.password)
    throw new VaultError("Employer credential vault item is invalid.");
  return { email: item.login.username, password: item.login.password };
}

export async function workdayAccountAction(
  profileId: string,
  identity: EmployerAccountIdentity,
  requested?: "signup" | "login",
  accountId?: string,
) {
  credentialKey(profileId, identity, accountId);
  if (requested === "login") return "login";
  return (await readEmployerCredentials(profileId, identity, accountId)) ? "login" : "signup";
}

export async function saveEmployerCredentials(
  profileId: string,
  identity: EmployerAccountIdentity,
  credentials: AccountCredentials,
  accountId?: string,
): Promise<void> {
  if (!vaultEnabled(accountId))
    throw new VaultError("Connect Vaultwarden before saving employer credentials.");
  const name = credentialKey(profileId, identity, accountId);
  return withVault(accountId!, async (bw) => {
    const existing = await findItem(bw, name);
    if (existing) {
      if (
        existing.login?.username === credentials.email &&
        existing.login.password === credentials.password
      ) return;
      throw new VaultError("Employer credential already exists; update it in Vaultwarden.");
    }
    const item = {
      type: 1,
      name,
      login: {
        username: credentials.email,
        password: credentials.password,
        uris: [{ uri: "https://" + identity.host, match: 1 }],
      },
    };
    await bw(["create", "item"], Buffer.from(JSON.stringify(item)).toString("base64"));
  });
}

process.once("exit", () => {
  for (const cached of sessions.values()) safeRemove(cached.directory);
});
