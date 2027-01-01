#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setupEncryptionKey } from "./setup-secrets.ts";
import {
  readFileSync,
  writeFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_PORTS = "MOYA_WEB_PORT=5173\n";
export function makePassword(bytes: Buffer = randomBytes(6)) {
  // VNC's classic password scheme only considers the first eight bytes.
  return bytes.toString("base64url").slice(0, 8);
}
export function parsePassword(text: string) {
  const entries = [
    ...text.matchAll(/^\s*(?:export\s+)?WEB_VNC_PASSWORD\s*=\s*(.*?)\s*$/gm),
  ];
  if (!entries.length) return null;
  const raw = entries.at(-1)?.[1]?.trim() ?? "";
  const quoted = raw.match(/^(['"])(.*?)\1(?:\s*#.*)?$/);
  return quoted ? quoted[2] : (raw.split(/\s+#/)[0] ?? "").trim();
}
function isPlaceholder(value: string | null) {
  return (
    !value ||
    /^(?:change-this-password|changeme|password|example|placeholder)$/i.test(
      value,
    )
  );
}
export function setupEnv(
  dir = root,
  env: NodeJS.ProcessEnv = process.env,
  random: () => string = makePassword,
) {
  const filename = resolve(dir, ".env");
  const shellPassword = env.WEB_VNC_PASSWORD?.trim();
  if (shellPassword) {
    if (shellPassword.length < 8)
      throw new Error("WEB_VNC_PASSWORD must be at least 8 characters.");
    if (isPlaceholder(shellPassword))
      throw new Error("Replace the example WEB_VNC_PASSWORD before starting.");
    return { source: "environment", generated: null };
  }
  const existing = existsSync(filename) ? readFileSync(filename, "utf8") : null;
  const password = parsePassword(existing || "");
  if (password && !isPlaceholder(password)) {
    if (password.length < 8)
      throw new Error(
        "WEB_VNC_PASSWORD in .env must be at least 8 characters.",
      );
    return { source: ".env", generated: null };
  }
  const generated = random();
  if (!/^[A-Za-z0-9_-]{8}$/.test(generated))
    throw new Error("Could not generate a valid VNC password.");
  const entry = "WEB_VNC_PASSWORD=" + generated;
  const updated =
    existing === null
      ? "# Local-only Playwright viewer credentials. Keep this file private.\n" +
        entry +
        "\n" +
        DEFAULT_PORTS
      : /^\s*(?:export\s+)?WEB_VNC_PASSWORD\s*=.*$/m.test(existing)
        ? existing.replace(/^\s*(?:export\s+)?WEB_VNC_PASSWORD\s*=.*$/m, entry)
        : existing.trimEnd() + "\n" + entry + "\n";
  writeFileSync(filename, updated, { mode: 0o600 });
  chmodSync(filename, 0o600);
  return { source: ".env", generated };
}

/**
 * Docker Compose interpolates dollar signs in .env values. Pass credential
 * variables explicitly from the literal .env text so a Workday password like
 * "ab$cd" is not silently changed to "ab" inside the API container.
 * A caller's environment still takes precedence over .env.
 */
export function credentialEnvironment(
  dir = root,
  inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const filename = resolve(dir, ".env");
  if (!existsSync(filename)) return { ...inherited };
  const content = readFileSync(filename, "utf8");
  const resolved = { ...inherited };
  for (const key of ["WORKDAY_PASSWORD", "RESUME_SITE_PASSWORD", "MOYA_COMPOSE_OVERRIDE"] as const) {
    if (Object.prototype.hasOwnProperty.call(inherited, key)) continue;
    const lines = [
      ...content.matchAll(
        new RegExp("^\\s*(?:export\\s+)?" + key + "\\s*=\\s*(.*)$", "gm"),
      ),
    ];
    const raw = lines.at(-1)?.[1]?.trim();
    if (raw === undefined) continue;
    const quote = raw[0];
    const value =
      (quote === "'" || quote === '"') &&
      raw.lastIndexOf(quote) > 0 &&
      /^\s*(?:#.*)?$/.test(raw.slice(raw.lastIndexOf(quote) + 1))
        ? raw.slice(1, raw.lastIndexOf(quote))
        : raw.replace(/\s+#.*$/, "").trim();
    resolved[key] = value;
  }
  return resolved;
}

function preflight(cmd: string, args: string[], name: string) {
  const child = spawnSync(cmd, args, {
    cwd: root,
    stdio: "pipe",
    encoding: "utf8",
    timeout: 12000,
  });
  if (child.error || child.status !== 0) {
    const hint = (
      child.stderr ||
      child.stdout ||
      child.error?.message ||
      ""
    ).trim();
    throw new Error(
      name +
        " is unavailable. Install and start Docker Desktop/Engine with Compose v2.\n" +
        hint.slice(0, 500),
    );
  }
}
/** Parse launcher options before performing any Docker or filesystem operations. */
export function parseDevArgs(args: string[]) {
  let rebuild = false;
  let port: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--build") {
      rebuild = true;
    } else if (arg === "--port" || arg.startsWith("--port=")) {
      if (port !== undefined) throw new Error("--port may only be specified once.");
      const value = arg === "--port" ? args[++i] : arg.slice(7);
      if (!value || !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)
        throw new Error("--port must be an integer between 1 and 65535.");
      port = String(Number(value));
    } else {
      throw new Error("Unknown argument: " + arg + ". Supported options: --build, --port <number>.");
    }
  }
  return { rebuild, port };
}

export function main() {
  try {
    const { rebuild, port } = parseDevArgs(process.argv.slice(2));
    preflight("docker", ["compose", "version"], "Docker Compose");
    preflight(
      "docker",
      ["info", "--format", "{{.ServerVersion}}"],
      "Docker Engine",
    );
    mkdirSync(resolve(root, "sqlite-data"), { recursive: true, mode: 0o700 });
    setupEncryptionKey(root);
    const { generated } = setupEnv();
    const composeEnv = credentialEnvironment();
    if (port !== undefined) composeEnv.MOYA_WEB_PORT = port;
    if (generated) {
      console.log("Created .env with a random viewer password (private file).");
    }
    console.log(
      "Starting job-application-autofill: React, API, SQLite, Chromium and noVNC via Docker Compose.",
    );
    console.log(
      "Dashboard: http://localhost:" + (composeEnv.MOYA_WEB_PORT || "5173"),
    );
    console.log("Browser viewer: open an application in the dashboard.");
    const compose = [
      "compose",
      "-f",
      "docker-compose.yml",
      "-f",
      "docker-compose.dev.yml",
      ...(composeEnv.MOYA_COMPOSE_OVERRIDE ? ["-f", composeEnv.MOYA_COMPOSE_OVERRIDE] : []),
    ];
    // Docker Compose tries to pull a locally named image before building it
    // when a service has both image: and build:. Resolve the configured images
    // and build missing ones locally instead of contacting a registry.
    const listed = spawnSync("docker", [...compose, "config", "--images"], {
      cwd: root,
      encoding: "utf8",
      stdio: "pipe",
      env: composeEnv,
    });
    if (listed.error || listed.status !== 0) {
      throw new Error(
        "Could not inspect Docker Compose images: " +
          (listed.stderr || listed.error?.message || "unknown error").trim(),
      );
    }
    const images = [
      ...new Set(
        listed.stdout
          .split(/\r?\n/)
          .map((name) => name.trim())
          .filter(Boolean),
      ),
    ];
    if (!images.length)
      throw new Error("Docker Compose did not define any service images.");
    const missing = images.filter((name) => {
      const inspected = spawnSync("docker", ["image", "inspect", name], {
        cwd: root,
        stdio: "ignore",
      });
      return inspected.error || inspected.status !== 0;
    });
    if (rebuild || missing.length) {
      console.log(
        rebuild
          ? "Rebuilding local Docker images and refreshing dependency volumes."
          : "Building missing local Docker images: " + missing.join(", "),
      );
      const built = spawnSync("docker", [...compose, "build"], {
        cwd: root,
        stdio: "inherit",
        env: composeEnv,
      });
      if (built.error || built.status !== 0) {
        throw new Error(
          "Docker image build failed. Check the build output above.",
        );
      }
    }
    // Never pull application image names from Docker Hub. Base images are still
    // downloaded by 'docker compose build' when genuinely needed.
    const composeArgs = [
      ...compose,
      "up",
      "--pull",
      "never",
      ...(rebuild ? ["--renew-anon-volumes"] : []),
    ];
    const child = spawn("docker", composeArgs, {
      cwd: root,
      stdio: "inherit",
      env: composeEnv,
    });
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => child.kill(signal));
    child.on("error", (error: Error) => {
      console.error("Could not launch Docker Compose:", error.message);
      process.exitCode = 1;
    });
    child.on("exit", (code, signal) => {
      process.exitCode = code ?? (signal ? 130 : 1);
    });
  } catch (error) {
    console.error(
      "job-application-autofill startup failed:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
