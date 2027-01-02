import { attachPrivateVnc } from "./vnc-proxy.ts";
import { getApplicationVncSocket, getApplication, subscribeApplication } from "@moyarich/job-boards/automation";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import type { ApiRequest, ApiResponse } from "../types/types.ts";

const MAX_BODY = 15 * 1024 * 1024;
export async function readNodeJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    const chunk = Buffer.from(part);
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Request exceeds 15 MB.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** This is the sole node:http adapter. Swap this file for Express/Fastify. */
export function createNodeServer(
  handler: (req: ApiRequest) => Promise<ApiResponse>,
  allowedOrigin = "http://localhost:5173",
) {
  const server = createServer(async (request, response) => {
    const req: ApiRequest = {
      method: request.method || "GET",
      url: new URL(request.url || "/", "http://localhost"),
      headers: request.headers,
      readJson: () => readNodeJson(request),
    };
    try {
      // Serve only the installed, read-only noVNC client assets. Never proxy a shared desktop.
      if (req.url.pathname.startsWith("/vnc/") && req.method === "GET") {
        const path = req.url.pathname.slice("/vnc/".length);
        if (/^(?:core|vendor)\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|css)$/.test(path) && !path.split("/").includes("..")) {
          const asset = "/usr/share/novnc/" + path;
          try {
            const info = await stat(asset);
            if (info.isFile() && info.size <= 2_000_000) {
              response.writeHead(200, { "Content-Type": path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
              createReadStream(asset).on("error", () => response.destroy()).pipe(response);
              return;
            }
          } catch { /* Asset is not available in this deployment. */ }
        }
      }
      if (req.url.pathname.startsWith("/vnc/") || req.url.pathname === "/vnc") {
        response.writeHead(503, { "Cache-Control": "no-store" });
        response.end();
        return;
      }
      // Authenticate through the existing API handler before attaching a stream.
      // This preserves the same profile/session boundary as the normal viewer API.
      const stream = req.url.pathname.match(
        /^\/api\/apply\/([0-9a-f-]+)\/events$/,
      );
      if (stream && req.method === "GET") {
        const verified = await handler({
          ...req,
          headers: { ...req.headers, "x-moya-client": "dashboard" },
          url: new URL("/api/apply/" + stream[1], req.url),
        });
        if (verified.status !== 200) {
          response.writeHead(verified.status, {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          });
          response.end(JSON.stringify(verified.body));
          return;
        }
        const identity = await handler({ ...req, headers: { ...req.headers, "x-moya-client": "dashboard" }, url: new URL("/api/auth/me", req.url) });
        const principal = identity.body as { user?: { id?: string }; workspaceAllowed?: boolean } | null;
        const accountId = principal?.user?.id;
        if (identity.status !== 200 || !accountId || principal?.workspaceAllowed !== true) {
          response.writeHead(401, { "Cache-Control": "no-store" });
          response.end();
          return;
        }
        if (response.destroyed) return;
        let closed = false;
        // Ownership must be checked before committing the HTTP response.
        const unsubscribe = subscribeApplication(stream[1], () => {
          if (!closed) response.write("event: update\ndata: {}\n\n");
        }, accountId);
        response.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
          "X-Content-Type-Options": "nosniff",
        });
        response.write("event: update\ndata: {}\n\n");
        const finish = () => {
          if (closed) return;
          closed = true;
          unsubscribe();
          clearInterval(heartbeat);
          response.end();
        };
        let checking = false;
        const heartbeat = setInterval(async () => {
          if (closed || checking) return;
          checking = true;
          try {
            const current = await handler({ ...req, headers: { ...req.headers, "x-moya-client": "dashboard" }, url: new URL("/api/auth/me", req.url) });
            const user = (current.body as { user?: { id?: string }; workspaceAllowed?: boolean } | null);
            if (current.status !== 200 || user?.user?.id !== accountId || user.workspaceAllowed !== true) {
              finish();
              return;
            }
            getApplication(stream[1], accountId);
            if (!closed) response.write(": heartbeat\n\n");
          } catch {
            finish();
          } finally {
            checking = false;
          }
        }, 5000);
        // IncomingMessage can close as soon as the GET request is read;
        // only the outgoing response close indicates the stream ended.
        response.once("close", finish);
        if (response.destroyed) finish();
        return;
      }
      const result = await handler(req);
      const contentType = result.contentType ?? "application/json";
      response.writeHead(result.status, {
        "Content-Type": contentType,
        ...(result.setCookie ? { "Set-Cookie": result.setCookie } : {}),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      const body =
        contentType === "application/json"
          ? JSON.stringify(result.body)
          : result.body;
      if (typeof body !== "string" && !Buffer.isBuffer(body))
        throw new Error("Unsupported response body.");
      response.end(body);
    } catch {
      if (response.headersSent) { response.end(); return; }
      response.writeHead(400, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      // Parsing errors can include private request content; return a fixed error.
      response.end(JSON.stringify({ error: "Invalid request." }));
    }
  });
  attachPrivateVnc(server, handler, allowedOrigin, getApplicationVncSocket);
  return server;
}
