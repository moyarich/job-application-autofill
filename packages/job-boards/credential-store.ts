import { readFile, mkdtemp, rm } from "node:fs/promises";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import type { EmployerAccountIdentity } from "./employer-account.ts";

export type AccountCredentials = { email: string; password: string };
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

export function credentialKey(
  profileId: string,
  identity: EmployerAccountIdentity,
  accountId?: string,
) {
  if (typeof accountId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId)) throw new Error("Invalid credential account identifier.");
  return [
    "job-application-autofill",
    "accounts",
    accountId,
    profileId,
    identity.provider,
    identity.employerKey,
    identity.host,
  ]
    .map(encodeURIComponent)
    .join("/");
}

export function vaultEnabled() {
  return process.env.EMPLOYER_CREDENTIAL_STORE === "bitwarden";
}

// Never pass secrets in command arguments or propagate CLI output in errors.
async function run(
  args: string[],
  env: NodeJS.ProcessEnv,
  input?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        new Error(
          "Employer credential vault unavailable. Check Bitwarden login and unlock.",
        ),
      );
    const child = spawn("bw", args, {
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
        ...env,
      },
    });
    let output = "";
    const timer = setTimeout(() => {
      child.kill();
      fail();
    }, 30000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
      if (output.length > 8_000_000) {
        child.kill();
        fail();
      }
    });
    child.on("error", () => {
      clearTimeout(timer);
      fail();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else fail();
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

type Command = (args: string[], input?: string) => Promise<string>;
const automatic = new Map<string, { directory: string; session: string }>();
const queues = new Map<string, Promise<void>>();

export class VaultError extends Error {}

function cleanup() {
  for (const entry of automatic.values()) rmSync(entry.directory, { recursive: true, force: true });
}

export function clearVaultSession(accountId: string): void {
  const existing = automatic.get(accountId);
  if (!existing) return;
  automatic.delete(accountId);
  if (!automatic.size) process.off("exit", cleanup);
  // Do not remove CLI state while an operation for this account is in flight.
  void (queues.get(accountId) ?? Promise.resolve()).then(() =>
    rm(existing.directory, { recursive: true, force: true }),
  );
}

export function vaultMode() {
  if (!vaultEnabled()) return "disabled";
  return process.env.MOYA_VAULT_AUTO === "true" ? "automatic" : "manual";
}

async function connect(accountId: string): Promise<Command> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId)) throw new Error("Invalid vault account.");
  const root = join("/run/secrets/moya-vault", accountId);
  const auto = vaultMode() === "automatic";
  const server = (
    process.env.MOYA_VAULT_SERVER || "http://vaultwarden"
  ).replace(/\/$/, "");
  if (auto && !automatic.has(accountId)) {
    const url = new URL(server);
    if (
      (url.protocol !== "https:" && server !== "http://vaultwarden") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("Invalid vault server.");
    const directory = await mkdtemp("/dev/shm/moya-bw-");
    const env = { BITWARDENCLI_APPDATA_DIR: directory };
    try {
      const secret = async (name: string) => {
        const value = (await readFile(join(root, name), "utf8")).trim();
        if (!value) throw new Error("Missing vault secret.");
        return value;
      };
      await run(["config", "server", server], env);
      await run(["login", "--apikey", "--quiet"], {
        ...env,
        BW_CLIENTID: await secret("bw_client_id"),
        BW_CLIENTSECRET: await secret("bw_client_secret"),
      });
      const session = (
        await run(
          ["unlock", "--passwordfile", join(root, "bw_password"), "--raw"],
          env,
        )
      ).trim();
      if (!session) throw new Error("Vault unlock failed.");
      if (!automatic.size) process.once("exit", cleanup);
      automatic.set(accountId, { directory, session });
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }
  const directory = auto ? automatic.get(accountId)?.directory : join(root, "appdata");
  const session = auto ? automatic.get(accountId)?.session : (await readFile(join(root, "session"), "utf8")).trim();
  if (!directory || !session) throw new Error("Missing account vault session.");
  const bw: Command = (args, input) =>
    run(
      args,
      {
        BITWARDENCLI_APPDATA_DIR: directory,
        BW_SESSION: session,
      },
      input,
    );
  const status = JSON.parse(await bw(["status"]));
  if (
    status.status !== "unlocked" ||
    ((auto || process.env.MOYA_VAULT_SERVER) &&
      status.serverUrl?.replace(/\/$/, "") !== server)
  )
    throw new Error("Check vault server and unlock.");
  await bw(["sync"]);
  return bw;
}

// Serialize the CLI cache and the find-before-create check. Only retry
// authentication, never replay a write whose outcome is unknown.
function withVault<T>(accountId: string, operation: (bw: Command) => Promise<T>): Promise<T> {
  const result = (queues.get(accountId) ?? Promise.resolve()).then(async () => {
    const reuse = vaultMode() === "automatic" && automatic.has(accountId);
    try {
      let bw: Command;
      try {
        bw = await connect(accountId);
      } catch (error) {
        const previous = automatic.get(accountId);
        if (!reuse || !previous) throw error;
        const { directory } = previous;
        automatic.delete(accountId);
        if (!automatic.size) process.off("exit", cleanup);
        await rm(directory, { recursive: true, force: true });
        bw = await connect(accountId);
      }
      return await operation(bw);
    } catch {
      throw new VaultError(
        "Employer credential vault unavailable or invalid. Check Vaultwarden in Connections.",
      );
    }
  });
  const tail = result.then(() => {}, () => {});
  queues.set(accountId, tail);
  void tail.then(() => {
    if (queues.get(accountId) === tail) queues.delete(accountId);
  });
  return result;
}

export async function checkVault(accountId?: string) {
  if (vaultEnabled()) await withVault(accountId ?? "", async () => undefined);
}

async function findItem(bw: Command, key: string): Promise<VaultItem | null> {
  const items = JSON.parse(
    await bw(["list", "items", "--search", key]),
  ) as VaultItem[];
  const matches = items.filter((item) => item.name === key);
  if (matches.length > 1)
    throw new Error("Duplicate employer credentials in vault.");
  return matches[0] ?? null;
}

export async function readEmployerCredentials(
  profileId: string,
  identity: EmployerAccountIdentity,
  accountId?: string,
): Promise<AccountCredentials | null> {
  const key = credentialKey(profileId, identity, accountId);
  if (!vaultEnabled()) return null;
  const item = await withVault(accountId ?? "", (bw) =>
    findItem(bw, key),
  );
  if (!item) return null;
  if (item.type !== 1 || !item.login?.username || !item.login.password)
    throw new VaultError("Employer credential vault item is invalid.");
  return { email: item.login.username, password: item.login.password };
}

/** Older applications defaulted to signup. Never re-register a stored login. */
export async function workdayAccountAction(
  profileId: string,
  identity: EmployerAccountIdentity,
  requested?: "signup" | "login",
  accountId?: string,
) {
  credentialKey(profileId, identity, accountId);
  if (requested === "login") return "login";
  return (await readEmployerCredentials(profileId, identity, accountId))
    ? "login"
    : "signup";
}

/** Save only after the caller verifies successful authentication. Never overwrite a different credential. */
export async function saveEmployerCredentials(
  profileId: string,
  identity: EmployerAccountIdentity,
  credentials: AccountCredentials,
  accountId?: string,
): Promise<void> {
  const name = credentialKey(profileId, identity, accountId);
  if (!vaultEnabled()) return;
  return withVault(accountId ?? "", async (bw) => {
    const existing = await findItem(bw, name);
    if (existing) {
      if (
        existing.login?.username === credentials.email &&
        existing.login.password === credentials.password
      )
        return;
      throw new Error(
        "Employer credential already exists; update it in Bitwarden.",
      );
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
    await bw(
      ["create", "item"],
      Buffer.from(JSON.stringify(item)).toString("base64"),
    );
  });
}
