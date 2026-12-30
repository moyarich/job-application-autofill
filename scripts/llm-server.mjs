#!/usr/bin/env node
import { loadEnvFile } from "node:process";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync, constants, existsSync, mkdirSync, openSync, readFileSync,
  rmSync, writeFileSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) loadEnvFile(join(root, ".env"));
const runtime = join(root, ".local", "resume-llm");
const pidFile = join(runtime, "server.pid");
const logFile = join(runtime, "server.log");
const schema = join(root, "packages", "resume", "src", "resume-schema", "resume.schema.json");
const pythonDir = join(root, "packages", "resume-llm");

function active(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === "EPERM"; }
}

function managed(pid) {
  if (!active(pid)) return false;
  if (process.platform !== "linux") return true;
  try {
    const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
    return cmd.includes("resume_llm.server") && cmd.includes(schema);
  } catch { return false; }
}

function storedPid() {
  if (!existsSync(pidFile)) return null;
  const value = Number(readFileSync(pidFile, "utf8").trim());
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

function stop() {
  const pid = storedPid();
  if (!pid) {
    console.log("No managed LLM server is running.");
    return;
  }
  if (!managed(pid)) {
    console.log("Managed LLM server is not running; clearing stale state.");
    rmSync(pidFile, { force: true });
    return;
  }
  process.kill(pid, "SIGTERM");
  rmSync(pidFile, { force: true });
  console.log(`Stopped managed LLM server (PID ${pid}).`);
}

function start() {
  const pid = storedPid();
  if (pid && managed(pid)) {
    console.log(`LLM server is already running (PID ${pid}).`);
    return;
  }
  if (existsSync(pidFile)) rmSync(pidFile, { force: true });
  mkdirSync(runtime, { recursive: true, mode: 0o700 });
  let python = process.env.RESUME_LLM_PYTHON;
  if (!python) {
    const poetry = spawnSync("poetry", ["env", "info", "--executable"], { cwd: pythonDir, encoding: "utf8" });
    if (poetry.error || poetry.status !== 0 || !poetry.stdout.trim()) {
      throw new Error("Poetry environment missing. Run poetry install in packages/resume-llm or set RESUME_LLM_PYTHON.");
    }
    python = poetry.stdout.trim();
  }
  const pythonArgs = ["-m", "resume_llm.server", "--schema", schema];
  const checkpoint = process.env.RESUME_LLM_MODEL?.trim();
  if (checkpoint) pythonArgs.push("--model", checkpoint);
  const args = process.env.RESUME_LLM_OFFLINE === "1" ? [...pythonArgs, "--offline"] : pythonArgs;
  const probe = spawnSync(python, ["--version"], { cwd: pythonDir, stdio: "ignore" });
  if (probe.error || probe.status !== 0) {
    throw new Error("Configured LLM Python interpreter is unavailable.");
  }
  const log = openSync(logFile, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND, 0o600);
  const child = spawn(python, args, {
    cwd: pythonDir, detached: true, stdio: ["ignore", log, log],
    env: process.env,
  });
  closeSync(log);
  child.unref();
  if (!child.pid) throw new Error("Could not start LLM process.");
  writeFileSync(pidFile, String(child.pid), { mode: 0o600 });
  console.log(`Started LLM server (PID ${child.pid}). Logs: ${logFile}`);
}

try {
  switch (process.argv[2]) {
    case "start": start(); break;
    case "stop": stop(); break;
    case "status": {
      const pid = storedPid();
      console.log(pid && managed(pid) ? `LLM server running (PID ${pid}).` : "LLM server not running.");
      break;
    }
    default: throw new Error("Usage: node scripts/llm-server.mjs start|stop|status");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
