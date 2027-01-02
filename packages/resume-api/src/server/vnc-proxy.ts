import { createRequire } from "node:module";
import { createConnection } from "node:net";
import type { Server, IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { ApiRequest, ApiResponse } from "../types/types.ts";
import { authorizeVnc } from "./vnc-access.ts";

interface Peer {
  bufferedAmount: number;
  on(event: "message", callback: (data: Buffer, binary: boolean) => void): void;
  on(event: "close" | "error", callback: () => void): void;
  send(data: Buffer, callback: (error?: Error) => void): void;
  terminate(): void;
}
interface UpgradeServer {
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, callback: (peer: Peer) => void): void;
}
const { WebSocketServer } = createRequire(import.meta.url)("ws") as {
  WebSocketServer: new (options: { noServer: boolean; maxPayload: number; perMessageDeflate: boolean }) => UpgradeServer;
};
const LIMIT = 4 * 1024 * 1024;

export function attachPrivateVnc(
  server: Server,
  handler: (req: ApiRequest) => Promise<ApiResponse>,
  allowedOrigin: string,
  resolveSocket: (id: string, accountId: string) => string,
) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMIT, perMessageDeflate: false });
  server.on("upgrade", async (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    socket.pause();
    const deadline = setTimeout(() => socket.destroy(), 5000);
    try {
      if (process.env.MOYA_PRIVATE_VNC !== "true") {
        socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        return;
      }
      const req: ApiRequest = {
        method: request.method || "GET",
        url: new URL(request.url || "/", "http://localhost"),
        headers: request.headers,
        readJson: async () => ({}),
      };
      const access = await authorizeVnc(req, allowedOrigin, handler, resolveSocket);
      if (!access || socket.destroyed) {
        if (!socket.destroyed) socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      wss.handleUpgrade(request, socket, head, (peer) => {
        const upstream = createConnection({ path: access.socketPath });
        // Do not emit any VNC bytes until the private socket is connected.
        upstream.pause();
        let closed = false;
        let checking = false;
        const finish = () => {
          if (closed) return;
          closed = true;
          clearInterval(timer);
          upstream.destroy();
          peer.terminate();
        };
        const timer = setInterval(async () => {
          if (closed) return;
          if (checking) { finish(); return; }
          checking = true;
          try {
            const current = await authorizeVnc(req, allowedOrigin, handler, resolveSocket);
            if (!current || current.accountId !== access.accountId || current.socketPath !== access.socketPath) finish();
          } catch { finish(); }
          finally { checking = false; }
        }, 5000);
        upstream.on("connect", () => upstream.resume());
        upstream.on("error", finish);
        upstream.on("close", finish);
        peer.on("error", finish);
        peer.on("close", finish);
        peer.on("message", (data, binary) => {
          if (closed || !binary || !Buffer.isBuffer(data) || upstream.writableLength + data.length > LIMIT) { finish(); return; }
          upstream.write(data);
        });
        upstream.on("data", (data: Buffer) => {
          if (closed || peer.bufferedAmount + data.length > LIMIT) { finish(); return; }
          peer.send(data, (error) => { if (error) finish(); });
        });
        socket.resume();
      });
    } catch { socket.destroy(); }
    finally { clearTimeout(deadline); }
  });
}
