export async function getQwenStatus(signal?: AbortSignal): Promise<{ status: string; busy: boolean }> {
  const response = await fetch("/api/resume/qwen/status", { signal, headers: { "x-moya-client": "dashboard" } });
  if (!response.ok) throw new Error("Qwen status unavailable");
  return response.json();
}

export async function controlQwen(action: "start" | "stop") {
  const response = await fetch("/api/resume/qwen/" + action, {
    method: "POST", headers: { "x-moya-client": "dashboard" },
  });
  if (!response.ok) throw new Error("Qwen service unavailable or busy.");
  return response.json() as Promise<{ status: string; busy: boolean }>;
}
