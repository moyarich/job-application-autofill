import type { RouteHandler } from "../types/types.ts";
import { getQwenStatus, controlQwen } from "../services/qwen.ts";
import { reply } from "../server/reply.ts";

export const handleQwen: RouteHandler = async ({ req, url }) => {
  if (req.method === "GET" && url.pathname === "/api/resume/qwen/status") {
    return reply(200, await getQwenStatus());
  }
  if (req.method === "POST") {
    for (const action of ["start", "stop"] as const) {
      if (url.pathname === "/api/resume/qwen/" + action) {
        if (!await controlQwen(action)) return reply(503, { error: "Qwen service unavailable or busy." });
        return reply(200, await getQwenStatus());
      }
    }
  }
  return undefined;
};
