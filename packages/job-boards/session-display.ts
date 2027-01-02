import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Provision a private X display. Not a complete OS-level isolation boundary. */
export async function openSessionDisplay() {
  const directory = await mkdtemp(join(tmpdir(), "moya-display-"));
  const authority = join(directory, "Xauthority");
  // FamilyWild Xauthority record: a unique cookie, readable only by this UID.
  const field = (value: Buffer) => {
    const size = Buffer.alloc(2);
    size.writeUInt16BE(value.length);
    return Buffer.concat([size, value]);
  };
  try {
    await writeFile(authority, Buffer.concat([
      Buffer.from([255, 255]), field(Buffer.alloc(0)), field(Buffer.alloc(0)),
      field(Buffer.from("MIT-MAGIC-COOKIE-1")), field(randomBytes(16)),
    ]), { mode: 0o600 });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  const child = spawn("Xvfb", [
    "-displayfd", "3", "-screen", "0", "1600x1100x24",
    "-nolisten", "tcp", "-auth", authority,
  ], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  const exited = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
  });
  let vnc: ReturnType<typeof spawn> | undefined;
  let vncExited: Promise<void> | undefined;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    if (vnc) {
      vnc.kill("SIGTERM");
      const timeout = setTimeout(() => vnc?.kill("SIGKILL"), 2000);
      try { await vncExited; } finally { clearTimeout(timeout); }
    }
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 2000);
    try { await exited; } finally {
      clearTimeout(timer);
      await rm(directory, { recursive: true, force: true });
    }
  })();
  try {
    const display = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Xvfb startup timed out.")), 10000);
      const fail = (error: Error) => { clearTimeout(timer); reject(error); };
      child.on("error", fail);
      child.once("exit", () => fail(new Error("Xvfb exited.")));
      let output = "";
      child.stdio[3]?.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        if (output.includes("\n")) {
          clearTimeout(timer);
          const number = output.trim();
          if (!/^\d+$/.test(number)) return reject(new Error("Invalid X display."));
          resolve(":" + number);
        }
      });
    });
    // A Unix socket avoids exposing an unauthenticated TCP VNC listener.
    // The directory is private to the service UID; only the authenticated
    // application proxy should connect to this socket.
    const vncSocket = join(directory, "vnc.sock");
    if (process.env.JAA_PRIVATE_VNC === "true") {
      vnc = spawn("/bin/sh", [
        "-c", 'umask 177; exec x11vnc "$@"', "x11vnc",
        "-display", display, "-auth", authority,
        "-unixsock", vncSocket,
        "-rfbport", "0", "-no6", "-forever", "-shared", "-nopw",
      ], { stdio: "ignore" });
      vncExited = new Promise<void>((resolve) => vnc!.once("close", () => resolve()));
      const server = vnc;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error("VNC startup timed out.")), 10000);
        const poll = setInterval(async () => {
          try {
            const info = await stat(vncSocket);
            if (!info.isSocket()) return;
            if ((info.mode & 0o777) !== 0o600) {
              finish(new Error("Unsafe VNC socket permissions."));
              return;
            }
            finish();
          } catch { /* Wait for socket creation. */ }
        }, 50);
        function finish(error?: Error) {
          clearTimeout(timer);
          clearInterval(poll);
          if (error) reject(error); else resolve();
        }
        server.on("error", finish);
        server.once("exit", () => finish(new Error("VNC server exited.")));
      });
    }
    return { display, authority, close, vncSocket: vnc ? vncSocket : undefined };
  } catch (error) {
    await close();
    throw error;
  }
}
