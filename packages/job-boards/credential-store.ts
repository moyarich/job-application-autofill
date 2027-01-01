import { readFile, mkdtemp, rm } from "node:fs/promises";
import { rmSync } from "node:fs";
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
let automatic: { directory: string; session: string } | undefined;
let queue = Promise.resolve();

export class VaultError extends Error {}

function cleanup() {
  if (automatic) rmSync(automatic.directory, { recursive: true, force: true });
}

export function vaultMode() {
  if (!vaultEnabled()) return "disabled";
  return process.env.MOYA_VAULT_AUTO === "true" ? "automatic" : "manual";
}

async function connect(): Promise<Command> {
  const auto = vaultMode() === "automatic";
  const server = (
    process.env.MOYA_VAULT_SERVER || "http://vaultwarden"
  ).replace(/\/$/, "");
  if (auto && !automatic) {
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
        const value = (await readFile("/run/secrets/" + name, "utf8")).trim();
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
          ["unlock", "--passwordfile", "/run/secrets/bw_password", "--raw"],
          env,
        )
      ).trim();
      if (!session) throw new Error("Vault unlock failed.");
      automatic = { directory, session };
      process.once("exit", cleanup);
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }
  const directory = auto
    ? automatic?.directory
    : process.env.BITWARDENCLI_APPDATA_DIR;
  const session = auto
    ? automatic?.session
    : process.env.BW_SESSION ||
      (directory === "/app/bitwarden"
        ? await readFile("/dev/shm/moya-bw-session", "utf8")
            .then((value) => value.trim())
            .catch(() => "")
        : "");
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
function withVault<T>(operation: (bw: Command) => Promise<T>): Promise<T> {
  const result = queue.then(async () => {
    const reuse = vaultMode() === "automatic" && Boolean(automatic);
    try {
      let bw: Command;
      try {
        bw = await connect();
      } catch (error) {
        if (!reuse || !automatic) throw error;
        const { directory } = automatic;
        automatic = undefined;
        process.off("exit", cleanup);
        await rm(directory, { recursive: true, force: true });
        bw = await connect();
      }
      return await operation(bw);
    } catch {
      throw new VaultError(
        "Employer credential vault unavailable or invalid. Check Vaultwarden in Connections.",
      );
    }
  });
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

export async function checkVault() {
  if (vaultEnabled()) await withVault(async () => undefined);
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
  const item = await withVault((bw) =>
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
  return withVault(async (bw) => {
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
