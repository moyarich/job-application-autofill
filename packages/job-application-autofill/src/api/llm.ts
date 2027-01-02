import {workspaceFetch} from "../auth/client";
export type LlmStatus = { status: string; busy: boolean; provider?: string; lifecycle?: boolean; configuredModel?: string; loadedModel?: string | null };

export async function getLlmStatus(signal?: AbortSignal): Promise<LlmStatus> {
  const response = await workspaceFetch("/api/llm/status", { signal, headers: { "x-moya-client": "dashboard" } });
  if (!response.ok) throw new Error("LLM status unavailable");
  return response.json();
}

export async function controlLlm(action: "start" | "stop") {
  const response = await workspaceFetch("/api/llm/" + action, {
    method: "POST", headers: { "x-moya-client": "dashboard" },
  });
  if (!response.ok) throw new Error("LLM service unavailable or busy.");
  return response.json() as Promise<LlmStatus>;
}
