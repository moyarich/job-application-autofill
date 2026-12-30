import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";
import { ChatValidationError, completeChat, validateChatMessages } from "../services/chat.ts";

export const handleChat: RouteHandler = async ({ req, url }) => {
  if (url.pathname !== "/api/llm/chat") return undefined;
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });
  try {
    const messages = validateChatMessages(await req.readJson());
    return reply(200, { reply: await completeChat(messages) });
  } catch (error) {
    if (error instanceof ChatValidationError) return reply(422, { error: "The message contains private information or is invalid. Remove sensitive details and try again." });
    return reply(503, { error: "The LLM could not complete this message." });
  }
};
