import { readFile } from "node:fs/promises";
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
) {
  return [
    "job-application-autofill",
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
async function bw(args: string[], input?: string): Promise<string> {
  const session =
    process.env.BW_SESSION ||
    (process.env.BITWARDENCLI_APPDATA_DIR === "/app/bitwarden"
      ? await readFile("/dev/shm/moya-bw-session", "utf8")
          .then((value) => value.trim())
          .catch(() => "")
      : "");
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        new Error(
          "Employer credential vault unavailable. Check Bitwarden login and unlock.",
        ),
      );
    const child = spawn("bw", args, {
      stdio: ["pipe", "pipe", "ignore"],
      env: { ...process.env, BW_SESSION: session },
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

async function findItem(key: string): Promise<VaultItem | null> {
  const status = JSON.parse(await bw(["status"]));
  if (status.status !== "unlocked")
    throw new Error("Employer credential vault is locked.");
  await bw(["sync"]);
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
): Promise<AccountCredentials | null> {
  if (!vaultEnabled()) return null;
  const item = await findItem(credentialKey(profileId, identity));
  if (!item) return null;
  if (item.type !== 1 || !item.login?.username || !item.login.password)
    throw new Error("Employer credential vault item is invalid.");
  return { email: item.login.username, password: item.login.password };
}

/** Save only after the caller verifies successful authentication. Never overwrite a different credential. */
export async function saveEmployerCredentials(
  profileId: string,
  identity: EmployerAccountIdentity,
  credentials: AccountCredentials,
): Promise<void> {
  if (!vaultEnabled()) return;
  const name = credentialKey(profileId, identity);
  const existing = await findItem(name);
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
}
