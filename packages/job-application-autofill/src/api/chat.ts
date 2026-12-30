import { DEFAULT_PROFILE_ID } from "./client";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export async function sendChatMessage(messages: ChatMessage[], profileId: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch("/api/llm/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Moya-Client": "dashboard", "X-Profile-Id": profileId || DEFAULT_PROFILE_ID },
    body: JSON.stringify({ messages }),
    cache: "no-store",
    signal,
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    if (response.status === 422 && body && typeof body === "object" && "error" in body && typeof body.error === "string") throw new Error(body.error);
    throw new Error("The assistant is unavailable. Check the local model and try again.");
  }
  if (!body || typeof body !== "object" || !("reply" in body) || typeof body.reply !== "string") throw new Error("Invalid assistant response.");
  return body.reply;
}
