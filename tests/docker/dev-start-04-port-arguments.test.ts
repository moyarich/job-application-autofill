import { describe, expect, it } from "vitest";
import { devProfiles, parseDevArgs } from "../../docker/dev.ts";

describe("development launcher arguments", () => {
  it("preserves default startup and rebuild behavior", () => {
    expect(parseDevArgs([])).toEqual({ rebuild: false, port: undefined });
    expect(parseDevArgs(["--build"])).toEqual({
      rebuild: true,
      port: undefined,
    });
  });

  it("accepts both port syntaxes alongside rebuild", () => {
    expect(parseDevArgs(["--port", "5173"])).toEqual({
      rebuild: false,
      port: "5173",
    });
    expect(parseDevArgs(["--build", "--port=3000"])).toEqual({
      rebuild: true,
      port: "3000",
    });
  });

  it.each(["0", "65536", "-1", "abc", "1.5", ""])(
    "rejects invalid port %s",
    (port) => {
      expect(() => parseDevArgs(["--port", port])).toThrow(/integer/);
    },
  );

  it("rejects missing, duplicate and unknown arguments", () => {
    expect(() => parseDevArgs(["--port"])).toThrow(/integer/);
    expect(() => parseDevArgs(["--port=3000", "--port=5173"])).toThrow(
      /once/,
    );
    expect(() => parseDevArgs(["--unknown"])).toThrow(/Unknown argument/);
  });
});

describe("development services", () => {
  it("adds the local model once and preserves configured profiles", () => {
    expect(devProfiles({})).toBe("llm");
    expect(devProfiles({ COMPOSE_PROFILES: "vaultwarden,db-viewer,llm" }))
      .toBe("vaultwarden,db-viewer,llm");
  });

  it("skips the bundled model for external providers and custom servers", () => {
    expect(devProfiles({ RESUME_LLM_PROVIDER: "openai" })).toBe("");
    expect(devProfiles({ RESUME_LLM_URL: "http://host.docker.internal:4178" })).toBe("");
  });
});
