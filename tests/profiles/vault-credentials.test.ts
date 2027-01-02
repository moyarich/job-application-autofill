import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import {
  checkVault,
  credentialKey,
  workdayAccountAction,
  saveEmployerCredentials,
  configureVaultConnectionResolver,
  clearVaultSession,
} from "../../packages/job-boards/credential-store.ts";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
vi.mock("node:fs/promises", () => ({
  mkdtemp: vi.fn(async () => "/dev/shm/fake-bw-test-" + Math.random()),
  rm: vi.fn(),
  readFile: async (path: string) => "fixture-" + path.split("/").pop(),
}));
vi.mock("node:fs", () => ({ rmSync: vi.fn() }));

const identity = {
  provider: "workday",
  employerName: "Example",
  employerKey: "example",
  host: "example.wd1.myworkdayjobs.com",
};
const account = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const item = {
  type: 1,
  name: credentialKey("a", identity, account),
  login: { username: "example@example.com", password: "fixture" },
};
const calls: { args: string[]; env: NodeJS.ProcessEnv }[] = [];
let locked = false;
let offline = false;
let items = [item];

beforeEach(() => {
  configureVaultConnectionResolver(() => ({
    serverUrl: "http://vaultwarden",
    clientId: "fixture-bw_client_id",
    clientSecret: "fixture-bw_client_secret",
    masterPassword: "fixture-master-password",
    autoUnlock: true,
  }));
  vi.stubEnv("EMPLOYER_CREDENTIAL_STORE", "bitwarden");
  vi.stubEnv("MOYA_VAULT_AUTO", "true");
  vi.stubEnv("MOYA_VAULT_SERVER", "http://vaultwarden");
  vi.stubEnv("BW_SESSION", "stale");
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
        child.stdout.write("fixture-session\n");
      }
      if (command === "status")
        child.stdout.write(
          JSON.stringify({
            status: locked ? "locked" : "unlocked",
            serverUrl: "http://vaultwarden",
          }),
        );
      if (command === "list") child.stdout.write(JSON.stringify(items));
      child.emit("close", command === "sync" && offline ? 1 : 0);
    });
    return child;
  }) as unknown as typeof spawn);
});
afterEach(() => {
  clearVaultSession(account);
  clearVaultSession("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  configureVaultConnectionResolver(() => null);
  vi.unstubAllEnvs();
  calls.length = 0;
  locked = offline = false;
  items = [item];
});

it("shares a single unlock, keeps secrets out of arguments and renews a locked session", async () => {
  await Promise.all([checkVault(account), checkVault(account)]);
  expect(calls.filter((c) => c.args[0] === "login").length).toBeLessThanOrEqual(
    1,
  );
  calls.length = 0;
  locked = true;
  await checkVault(account);
  expect(calls.filter((c) => c.args[0] === "login")).toHaveLength(1);
  expect(calls.find((c) => c.args[0] === "login")?.env).toMatchObject({
    BW_CLIENTID: "fixture-bw_client_id",
    BW_CLIENTSECRET: "fixture-bw_client_secret",
  });
  expect(calls.find((c) => c.args[0] === "unlock")?.args).toContain(
    "--passwordfile",
  );
  expect(calls.at(-1)?.env.BW_SESSION).toBe("fixture-session");
  expect(JSON.stringify(calls.map((c) => c.args))).not.toContain("fixture");
  expect(
    calls
      .filter((c) => c.args[0] !== "login")
      .every((c) => !c.env.BW_CLIENTSECRET),
  ).toBe(true);
});

it("isolates profiles and tenants, including jobs previously defaulted to signup", async () => {
  expect(await workdayAccountAction("a", identity, "signup", account)).toBe("login");
  expect(await workdayAccountAction("b", identity, undefined, account)).toBe("signup");
  expect(
    await workdayAccountAction("a", { ...identity, employerKey: "other" }, undefined, account),
  ).toBe("signup");
  expect(await workdayAccountAction("b", identity, "login", account)).toBe("login");
});

it("never treats failed sync, duplicate or incomplete credentials as missing", async () => {
  offline = true;
  await expect(workdayAccountAction("a", identity, undefined, account)).rejects.toThrow(/vault/i);
  expect(calls.some((c) => c.args[0] === "list")).toBe(false);
  offline = false;
  items = [item, item];
  await expect(workdayAccountAction("a", identity, undefined, account)).rejects.toThrow(/vault/i);
  items = [{ ...item, login: { username: "", password: "" } }];
  await expect(workdayAccountAction("a", identity, undefined, account)).rejects.toThrow(/vault/i);
  expect(calls.some((c) => c.args[0] === "create")).toBe(false);
});

it("does not replace existing credentials or try API login in manual mode", async () => {
  vi.stubEnv("MOYA_VAULT_AUTO", "false");
  await expect(
    saveEmployerCredentials("a", identity, {
      email: "other@example.com",
      password: "fixture",
    }, account),
  ).rejects.toThrow();
  locked = true;
  await expect(checkVault(account)).rejects.toThrow();
  expect(
    calls.some((c) => ["login", "unlock", "create"].includes(c.args[0])),
  ).toBe(false);
});

it("separates account credentials even when profile and employer identifiers match", async () => {
  const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  items = [{ ...item, name: "job-application-autofill/a/workday/example/example.wd1.myworkdayjobs.com" }, { ...item, name: credentialKey("a", identity, a) }];
  expect(await workdayAccountAction("a", identity, "signup", a)).toBe("login");
  expect(await workdayAccountAction("a", identity, "signup", b)).toBe("signup");
  expect(credentialKey("a", identity, a)).not.toBe(credentialKey("a", identity, b));
  expect(calls.filter(c => c.args[0] === "list").map(c => c.env.BITWARDENCLI_APPDATA_DIR).filter(Boolean).length).toBe(2);
  expect(new Set(calls.filter(c => c.args[0] === "list").map(c => c.env.BITWARDENCLI_APPDATA_DIR)).size).toBe(2);
  expect(() => credentialKey("a", identity, "../legacy")).toThrow();
});

it("rejects missing account scope before accessing the vault", async () => {
  expect(() => credentialKey("a", identity)).toThrow();
  await expect(workdayAccountAction("a", identity, "login")).rejects.toThrow();
  expect(calls).toHaveLength(0);
});
