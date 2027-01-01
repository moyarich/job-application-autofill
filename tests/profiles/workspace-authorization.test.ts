import { describe, expect, it, vi } from "vitest";
import { createApiHandler } from "../../packages/resume-api/src/server/app.ts";
import type { Store } from "../../packages/resume-api/src/types/types.ts";

describe("workspace authorization", () => {
  it("rejects anonymous and non-owner access before dispatch", async () => {
    const completeMcpOAuth = vi.fn(async () => undefined);
    const ownerToken = "a".repeat(64);
    const otherToken = "b".repeat(64);
    const store = {
      sessionUser: (token: string) => token === ownerToken ? { id: "owner" } : token === otherToken ? { id: "other" } : null,
      completeMcpOAuth,
    } as unknown as Store;
    const handler = createApiHandler(store, { origin: "http://localhost:5173", workspaceOwnerId: "owner" });
    const request = (path: string, token = "") => handler({
      method: "GET",
      url: new URL(path, "http://localhost:5173"),
      headers: { "x-moya-client": "dashboard", cookie: "moya_session=" + token },
      readJson: async () => undefined,
    });
    expect((await request("/api/profiles")).status).toBe(401);
    expect((await request("/api/profiles", otherToken)).status).toBe(403);
    expect((await request("/api/auth/me", otherToken)).body).toMatchObject({ workspaceAllowed: false });
    expect((await request("/api/auth/me", ownerToken)).body).toMatchObject({ workspaceAllowed: true });
    const callback = "/api/connectors/mcp-oauth/callback";
    expect((await request(callback)).status).toBe(403);
    expect((await request(callback, otherToken)).status).toBe(403);
    expect(completeMcpOAuth).not.toHaveBeenCalled();
    expect((await request(callback, ownerToken)).status).toBe(200);
    expect(completeMcpOAuth).toHaveBeenCalledTimes(1);
  });
});
