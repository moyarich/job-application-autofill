import { providerConfig, providerChat } from "./llm-provider.ts";
import { llmEndpoint } from "./llm.ts";

export type ChatMessage = { role: "user" | "assistant"; content: string };
export class ChatValidationError extends Error {}

const SECRET = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:password|api[_ -]?key|access[_ -]?token|secret)\s*[:=]\s*\S+)|\b\d{3}-\d{2}-\d{4}\b)/i;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /(?<!\w)(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\w)/g;
const ADDRESS = /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,5}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr|court|ct|place|pl|way)\b(?:[.,\s]+(?:apt|unit|suite|ste)\s*[\w-]+)?/gi;
const NAME_PREFIX = /\b(?:my name is|i am|i\u2019m|i\u0027m|call me)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}\b/g;
const PROFILE_URL = /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in|github\.com)\/[\w-]+\/?/gi;

/** No page data is accepted; only expressly composed user/assistant messages. */
export function sanitizeChatText(text: string): string {
  if (SECRET.test(text)) throw new ChatValidationError("Message contains sensitive credentials or identifiers. Remove them before sending.");
  return text.replace(EMAIL, "[redacted email]").replace(PHONE, "[redacted phone]").replace(ADDRESS, "[redacted address]").replace(PROFILE_URL, "[redacted profile link]").replace(NAME_PREFIX, "[redacted name]");
}

export function validateChatMessages(payload: unknown): ChatMessage[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || Object.keys(payload).some((key) => key !== "messages")) {
    throw new ChatValidationError("Expected a messages-only request.");
  }
  const messages = (payload as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 20) {
    throw new ChatValidationError("Invalid conversation length.");
  }
  return messages.map((message, index) => {
    if (!message || typeof message !== "object" || Array.isArray(message) || Object.keys(message).some((key) => key !== "role" && key !== "content")) {
      throw new ChatValidationError("Invalid chat message.");
    }
    const { role, content } = message as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string" || !content.trim() || content.length > 4000) {
      throw new ChatValidationError("Invalid chat message.");
    }
    if (index === messages.length - 1 && role !== "user") {
      throw new ChatValidationError("The last message must be from the user.");
    }
    return { role, content: sanitizeChatText(content) };
  });
}

export async function completeChat(messages: ChatMessage[]): Promise<string> {
  messages = validateChatMessages({ messages });
  const config = providerConfig();
  if (config.provider !== "local") {
    if (process.env.RESUME_LLM_ALLOW_REMOTE_CHAT !== "1") throw new Error("External chat is disabled.");
    return sanitizeChatText(await providerChat(messages));
  }
  const response = await fetch(llmEndpoint("chat"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error("LLM chat unavailable.");
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== "object" || !("reply" in payload) || typeof payload.reply !== "string" || payload.reply.length > 8000) {
    throw new Error("Invalid LLM response.");
  }
  return sanitizeChatText(payload.reply);
}
