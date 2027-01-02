import { afterEach, describe, expect, it, vi } from "vitest";
import { controlLlm, extractWithLlm, getLlmStatus, llmEndpoint } from "../../packages/job-application-api/src/services/llm.ts";

const originalUrl = process.env.RESUME_LLM_URL;

afterEach(() => {
  if (originalUrl === undefined) delete process.env.RESUME_LLM_URL;
  else process.env.RESUME_LLM_URL = originalUrl;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("LLM API base URL", () => {
  it("appends arbitrary endpoints beneath the configured path", () => {
    process.env.RESUME_LLM_URL = "http://localhost:4178/v1/";
    expect(llmEndpoint("models").href).toBe("http://localhost:4178/v1/models");
    expect(llmEndpoint("chat/completions").href).toBe("http://localhost:4178/v1/chat/completions");
    expect(llmEndpoint("embeddings").href).toBe("http://localhost:4178/v1/embeddings");
    expect(llmEndpoint("future-endpoint").href).toBe("http://localhost:4178/v1/future-endpoint");
  });

  it("uses the root of the default local service", () => {
    delete process.env.RESUME_LLM_URL;
    expect(llmEndpoint("health").href).toBe("http://127.0.0.1:4178/health");
    expect(llmEndpoint("parse").href).toBe("http://127.0.0.1:4178/parse");
  });

  it.each(["../health", "/health", "foo/../health", "foo//bar", "%2e%2e/health", "foo%2fbar"])(
    "rejects endpoint paths that could escape the base: %s",
    (endpoint) => {
      process.env.RESUME_LLM_URL = "https://example.test/api/v1";
      expect(() => llmEndpoint(endpoint)).toThrow();
    },
  );

  it("rejects non-HTTP base URLs and URL credentials", () => {
    process.env.RESUME_LLM_URL = "file:///private";
    expect(() => llmEndpoint("health")).toThrow();
    process.env.RESUME_LLM_URL = "https://user:secret@example.test/v1";
    expect(() => llmEndpoint("health")).toThrow();
  });

  it("uses the base path for status, control, and resume extraction", async () => {
    process.env.RESUME_LLM_URL = "https://example.test/custom/v1";
    vi.stubEnv("RESUME_LLM_ALLOW_REMOTE_EXTRACTION", "1");
    const fetchMock = vi.fn(async (url: URL) => {
      if (url.pathname.endsWith("/health")) return new Response(JSON.stringify({ status: "ready", busy: false }), { status: 200 });
      if (url.pathname.endsWith("/parse")) return new Response(JSON.stringify({ profile: true }), { status: 200 });
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await getLlmStatus()).toEqual({ status: "ready", busy: false });
    expect(await controlLlm("start")).toBe(true);
    expect(await extractWithLlm("test resume")).toEqual({ profile: true });
    expect(fetchMock.mock.calls.map(([url]) => url.href)).toEqual([
      "https://example.test/custom/v1/health",
      "https://example.test/custom/v1/start",
      "https://example.test/custom/v1/parse",
    ]);
  });
});
