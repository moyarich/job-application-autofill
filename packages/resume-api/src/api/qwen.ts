import type { RouteHandler } from "../types/types.ts";
import { getQwenStatus } from "../services/qwen.ts";
import { reply } from "../server/reply.ts";

export const handleQwen: RouteHandler = async ({ req, url }) => {
  if (req.method === "GET" && url.pathname === "/api/resume/qwen/status") {
    return reply(200, await getQwenStatus());
  }
  return undefined;
};
