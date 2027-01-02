import { expect, it, vi } from "vitest";
import { openStore } from "../../packages/job-application-api/src/database/store.ts";
import { createApiHandler } from "../../packages/job-application-api/src/server/app.ts";

it("rejects anonymous and other accounts before entering the owner's workspace", async () => {
  const store = openStore(":memory:");
  const origin = "http://localhost:5173";
  const handler = createApiHandler(store, { origin });
  const completeMcpOAuth = vi.spyOn(store, "completeMcpOAuth");
  const request = (path: string, cookie = "", method = "GET", body?: unknown) =>
    handler({
      method,
      url: new URL(path, origin),
      headers: { origin, cookie, "x-moya-client": "dashboard" },
      readJson: async () => body,
    });
  try {
    const password = "long secure fixture password";
    const register = async (username: string) => {
      const response = await request("/auth/register", "", "POST", { username, password });
      expect(response.status).toBe(200);
      return { cookie: response.cookie!.split(";")[0], id: (response.body as { profileId: string }).profileId };
    };
    const owner = await register("owner");
    const other = await register("other");
    expect((await request("/api/profiles")).status).toBe(401);
    expect((await request("/api/profiles", other.cookie)).body).toMatchObject({
      profiles: [expect.objectContaining({ id: other.id })],
    });
    expect((await handler({ method: "GET", url: new URL("/api/profiles", origin),
      headers: { origin, cookie: other.cookie, "x-moya-client": "dashboard", "x-profile-id": owner.id },
      readJson: async () => undefined,
    })).status).toBe(403);
    const callback = "/api/connectors/mcp-oauth/callback";
    expect((await request(callback)).status).toBe(401);
    expect((await request(callback, other.cookie)).status).not.toBe(200);
    expect(completeMcpOAuth).toHaveBeenCalledTimes(1);
    expect(completeMcpOAuth).toHaveBeenCalledWith(expect.any(URLSearchParams), other.id);
  } finally {
    store.close();
  }
});
