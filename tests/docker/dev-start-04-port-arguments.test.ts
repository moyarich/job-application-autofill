import { describe, expect, it } from "vitest";
import { parseDevArgs } from "../../docker/dev.ts";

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
