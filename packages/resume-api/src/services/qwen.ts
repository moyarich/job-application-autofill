const DEFAULT_RESUME_LLM_URL = "http://127.0.0.1:4178/parse";

export async function getQwenStatus() {
  try {
    const url = new URL("/health", process.env.RESUME_LLM_URL || DEFAULT_RESUME_LLM_URL);
    const response = await fetch(url, { signal: AbortSignal.timeout(2000), redirect: "error" });
    if (!response.ok) return { status: "offline", busy: false };
    const health = await response.json();
    return { status: ["ready", "loading", "stopped", "failed"].includes(health.status) ? health.status : "offline", busy: health.busy === true };
  } catch {
    return { status: "offline", busy: false };
  }
}

export async function extractWithQwen(text: string): Promise<unknown> {
  const url = process.env.RESUME_LLM_URL || DEFAULT_RESUME_LLM_URL;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error(
      "Could not reach the local Qwen service. Check that it is running.",
    );
  }
  if (!response.ok)
    throw new Error(
      `The local Qwen service could not parse the resume (HTTP ${response.status}).`,
    );
  return response.json();
}


export async function controlQwen(action: "start" | "stop") {
  try {
    const url = new URL("/" + action, process.env.RESUME_LLM_URL || DEFAULT_RESUME_LLM_URL);
    const response = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(5000) });
    return response.ok;
  } catch {
    return false;
  }
}
