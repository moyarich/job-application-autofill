export async function getLlmStatus(signal?: AbortSignal): Promise<{ status: string; busy: boolean }> {
  const response = await fetch("/api/llm/status", { signal, headers: { "x-moya-client": "dashboard" } });
  if (!response.ok) throw new Error("LLM status unavailable");
  return response.json();
}

export async function controlLlm(action: "start" | "stop") {
  const response = await fetch("/api/llm/" + action, {
    method: "POST", headers: { "x-moya-client": "dashboard" },
  });
  if (!response.ok) throw new Error("LLM service unavailable or busy.");
  return response.json() as Promise<{ status: string; busy: boolean }>;
}
