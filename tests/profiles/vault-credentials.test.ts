import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import {
  checkVault,
  clearVaultSession,
  configureVaultConnectionResolver,
  credentialKey,
  readEmployerCredentials,
  saveEmployerCredentials,
  setTemporaryVaultConnection,
  validateVaultConnection,
  verifyVaultConnection,
  workdayAccountAction,
} from "../../packages/job-boards/credential-store.ts";
import type { VaultConnectionConfig } from "../../packages/job-boards/credential-store.ts";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
let directoryCount = 0;
vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  mkdtemp: vi.fn(async () => "/dev/shm/test-bw-" + ++directoryCount),
  rm: vi.fn(async () => {}),
  writeFile: vi.fn(async () => {}),
  unlink: vi.fn(async () => {}),
}));
vi.mock("node:fs", async (importOriginal) => ({ ...(await importOriginal<typeof import("node:fs")>()), rmSync: vi.fn() }));

const identity = {
  provider: "workday",
  employerName: "Example",
  employerKey: "example",
  host: "example.wd1.myworkdayjobs.com",
};
const credentials = { email: "person@example.com", password: "employer-secret" };
const connection = (client: string): VaultConnectionConfig => ({
  serverUrl: "http://vaultwarden",
  clientId: "client-" + client,
  clientSecret: "secret-" + client,
  masterPassword: "master-" + client,
  autoUnlock: true,
});
const configs = new Map<string, VaultConnectionConfig>();
const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
let items: Array<{ id: string; name: string; type: number; login: { username: string; password: string } }> = [];
let locked = false;
let offline = false;

beforeEach(() => {
  configs.clear();
  configs.set("a", connection("a"));
  configs.set("b", connection("b"));
  configureVaultConnectionResolver((id) => configs.get(id) ?? null);
  vi.mocked(spawn).mockImplementation(((
    _command: string,
    args: string[],
    options: { env: NodeJS.ProcessEnv },
  ) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stdin: new PassThrough(),
    });
    calls.push({ args, env: options.env });
    queueMicrotask(() => {
      const command = args[0];
      if (command === "unlock") {
        locked = false;
        child.stdout.write("session-for-" + options.env.BITWARDENCLI_APPDATA_DIR + "\n");
      }
      if (command === "status")
        child.stdout.write(JSON.stringify({
          status: locked ? "locked" : "unlocked", serverUrl: "http://vaultwarden",
        }));
      if (command === "list") {
        const search = args[args.indexOf("--search") + 1];
        child.stdout.write(JSON.stringify(items.filter((item) => item.name === search)));
      }
      child.stdout.end();
      setImmediate(() => child.emit("close", command === "sync" && offline ? 1 : 0));
    });
    return child;
  }) as unknown as typeof spawn);
});
afterEach(() => {
  clearVaultSession("a");
  clearVaultSession("b");
  configureVaultConnectionResolver(() => null);
  vi.mocked(spawn).mockReset();
  calls.length = 0;
  items = [];
  locked = offline = false;
});

it("uses separate Bitwarden login contexts and keeps passwords out of CLI arguments", async () => {
  await Promise.all([checkVault("a"), checkVault("b")]);
  const logins = calls.filter(({ args }) => args[0] === "login");
  expect(logins).toHaveLength(2);
  expect(logins.map(({ env }) => env.BW_CLIENTID).sort()).toEqual(["client-a", "client-b"]);
  expect(new Set(logins.map(({ env }) => env.BITWARDENCLI_APPDATA_DIR)).size).toBe(2);
  expect(JSON.stringify(calls.map(({ args }) => args))).not.toContain("master-");
  expect(calls.filter(({ args }) => args[0] === "unlock")
    .every(({ args }) => args.includes("--passwordfile"))).toBe(true);
  calls.length = 0;
  locked = true;
  await checkVault("a");
  expect(calls.filter(({ args }) => args[0] === "login")).toHaveLength(1);
  expect(calls.filter(({ args }) => args[0] === "login")[0].env.BW_CLIENTID).toBe("client-a");
});

it("never reads user A's Workday employer login from user B's vault", async () => {
  items = [{
    id: "1",
    type: 1,
    name: credentialKey("a", identity),
    login: { username: credentials.email, password: credentials.password },
  }];
  expect(await workdayAccountAction("a", identity, "signup")).toBe("login");
  expect(await workdayAccountAction("b", identity)).toBe("signup");
  expect(await readEmployerCredentials("b", identity)).toBeNull();
  await saveEmployerCredentials("b", identity, credentials);
  expect(calls.filter(({ args }) => args[0] === "create")).toHaveLength(1);
});

it("fails closed if sync fails, and rejects duplicate or incomplete employer entries", async () => {
  offline = true;
  await expect(workdayAccountAction("a", identity)).rejects.toThrow(/vault/i);
  expect(calls.some(({ args }) => args[0] === "list")).toBe(false);
  offline = false;
  items = [
    { id: "1", type: 1, name: credentialKey("a", identity), login: { username: credentials.email, password: credentials.password } },
    { id: "2", type: 1, name: credentialKey("a", identity), login: { username: credentials.email, password: credentials.password } },
  ];
  await expect(workdayAccountAction("a", identity)).rejects.toThrow(/vault/i);
  items = [{ id: "1", type: 1, name: credentialKey("a", identity), login: { username: "", password: "" } }];
  await expect(workdayAccountAction("a", identity)).rejects.toThrow(/vault/i);
});

it("discards manual credentials on sign-out and requires a fresh explicit connection", async () => {
  configs.clear();
  setTemporaryVaultConnection("a", { ...connection("a"), autoUnlock: false });
  await checkVault("a");
  clearVaultSession("a");
  await expect(checkVault("a")).rejects.toThrow(/vault/i);
});

it("validates trusted vault addresses and rejects URL credential injection", async () => {
  expect(validateVaultConnection(connection("a"))).toMatchObject({ serverUrl: "http://vaultwarden" });
  expect(() => validateVaultConnection({ ...connection("a"), serverUrl: "http://evil.local" })).toThrow();
  expect(() => validateVaultConnection({ ...connection("a"), serverUrl: "https://user:pass@evil.example" })).toThrow();
  await verifyVaultConnection(connection("a"));
  expect(calls.some(({ args }) => args[0] === "sync")).toBe(true);
});
