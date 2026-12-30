const DEFAULT_RESUME_LLM_URL = "http://127.0.0.1:4178";

/** Resolve an API endpoint beneath the configured base path, including a /v1 prefix. */
export function llmEndpoint(path: string): URL {
  const base = new URL(process.env.RESUME_LLM_URL || DEFAULT_RESUME_LLM_URL);
  if (!["http:", "https:"].includes(base.protocol)) {
    throw new Error("RESUME_LLM_URL must be an HTTP(S) URL.");
  }
  if (base.username || base.password || base.search || base.hash) {
    throw new Error("RESUME_LLM_URL must not contain credentials, query parameters or a fragment.");
  }
  const segments = path.split("/");
  if (!path || path.startsWith("/") || segments.some((segment) => !segment || segment === "." || segment === ".." || /%2f|%5c|%2e/i.test(segment))) {
    throw new Error("LLM endpoint must be a relative path within the API base.");
  }
  const prefix = base.pathname.replace(/\/+$/, "");
  base.pathname = `${prefix}/${path}`;
  return base;
}

export async function getLlmStatus() {
  try {
    const response = await fetch(llmEndpoint("health"), { signal: AbortSignal.timeout(2000), redirect: "error" });
    if (!response.ok) return { status: "offline", busy: false };
    const health = await response.json();
    return { status: ["ready", "loading", "stopped", "failed"].includes(health.status) ? health.status : "offline", busy: health.busy === true, ...(typeof health.configuredModel === "string" ? { configuredModel: health.configuredModel } : {}), ...(typeof health.loadedModel === "string" || health.loadedModel === null ? { loadedModel: health.loadedModel } : {}) };
  } catch {
    return { status: "offline", busy: false };
  }
}

export async function extractWithLlm(text: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(llmEndpoint("parse"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error("Could not reach the local LLM service. Check that it is running.");
  }
  if (!response.ok) {
    throw new Error(`The local LLM service could not parse the resume (HTTP ${response.status}).`);
  }
  return response.json();
}

export async function controlLlm(action: "start" | "stop") {
  try {
    const response = await fetch(llmEndpoint(action), { method: "POST", redirect: "error", signal: AbortSignal.timeout(5000) });
    return response.ok;
  } catch {
    return false;
  }
}
