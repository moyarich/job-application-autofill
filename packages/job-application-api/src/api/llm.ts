import type { RouteHandler } from "../types/types.ts";
import { getLlmStatus, controlLlm } from "../services/llm.ts";
import { reply } from "../server/reply.ts";

export const handleLlm: RouteHandler = async ({ req, url }) => {
  if (req.method === "GET" && url.pathname === "/api/llm/status") {
    return reply(200, await getLlmStatus());
  }
  if (req.method === "POST") {
    for (const action of ["start", "stop"] as const) {
      if (url.pathname === "/api/llm/" + action) {
        if (!await controlLlm(action)) return reply(503, { error: "LLM service unavailable or busy." });
        return reply(200, await getLlmStatus());
      }
    }
  }
  return undefined;
};
