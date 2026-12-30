export type Provider = "local" | "openai" | "anthropic" | "openai-compatible";
export type Message = { role: "user" | "assistant"; content: string };

export function providerConfig() {
  const provider = process.env.RESUME_LLM_PROVIDER || "local";
  if (provider !== "local" && provider !== "openai" && provider !== "anthropic" && provider !== "openai-compatible") {
    throw new Error("Unsupported LLM provider.");
  }
  const model = process.env.RESUME_LLM_MODEL?.trim();
  const key = process.env.RESUME_LLM_API_KEY;
  const defaultUrl = provider === "openai" ? "https://api.openai.com/v1" : provider === "anthropic" ? "https://api.anthropic.com/v1" : process.env.RESUME_LLM_COMPOSE === "1" ? "http://llm:4178" : "http://127.0.0.1:4178";
  const base = new URL(process.env.RESUME_LLM_URL || defaultUrl);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) throw new Error("Invalid LLM base URL.");
  if (key && base.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)) throw new Error("LLM credentials require HTTPS.");
  if (provider === "openai" && base.origin !== "https://api.openai.com") throw new Error("Invalid OpenAI origin.");
  if (provider === "anthropic" && base.origin !== "https://api.anthropic.com") throw new Error("Invalid Anthropic origin.");
  return { provider: provider as Provider, model, key, base };
}

/** A custom local-provider URL can still send data off the machine. */
export function requireDataTransferConsent(config: ReturnType<typeof providerConfig>, purpose: "CHAT" | "EXTRACTION"): void {
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(config.base.hostname);
  const composeLocal = process.env.RESUME_LLM_COMPOSE === "1" && config.base.href === "http://llm:4178/";
  if ((config.provider !== "local" || (!loopback && !composeLocal)) && process.env[`RESUME_LLM_ALLOW_REMOTE_${purpose}`] !== "1") {
    throw new Error("External LLM data transfer is disabled.");
  }
}

export function providerHeaders(config: ReturnType<typeof providerConfig>): Record<string, string> {
  if (config.provider === "anthropic") return { "x-api-key": config.key || "", "anthropic-version": "2023-06-01" };
  return config.key ? { Authorization: "Bearer " + config.key } : {};
}

export async function providerChat(messages: Message[]): Promise<string> {
  const config = providerConfig();
  if (config.provider === "local") throw new Error("Expected external provider.");
  if (!config.model || (config.provider !== "openai-compatible" && !config.key)) throw new Error("LLM configuration incomplete.");
  const url = new URL(config.base);
  url.pathname = url.pathname.replace(/\/+$/, "") + (config.provider === "anthropic" ? "/messages" : "/chat/completions");
  const body = config.provider === "anthropic"
    ? { model: config.model, messages, max_tokens: 1024 }
    : { model: config.model, messages };
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...providerHeaders(config) },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error("LLM request failed.");
  const data = await response.json();
  const answer = config.provider === "anthropic"
    ? (Array.isArray(data.content) ? data.content.filter((part: { type?: string }) => part.type === "text").map((part: { text?: string }) => part.text).join("\n") : undefined)
    : data.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim() || answer.length > 8000) throw new Error("Invalid LLM response.");
  return answer;
}
