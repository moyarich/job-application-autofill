import { afterEach, expect, it, vi } from "vitest";
import { openStore } from "../../packages/job-application-api/src/database/store.ts";
import { createApiHandler } from "../../packages/job-application-api/src/server/app.ts";
import { createNodeServer } from "../../packages/job-application-api/src/server/node.ts";

const origin = "https://localhost:5173";
const password = "fixture password long enough";
function fixture() {
  const store = openStore(":memory:");
  const handler = createApiHandler(store, { origin });
  const request = (
    path: string,
    cookie = "",
    body?: unknown,
    profile?: string,
    method = body ? "POST" : "GET",
  ) =>
    handler({
      method,
      url: new URL(path, origin),
      headers: {
        origin,
        cookie,
        "x-moya-client": "dashboard",
        "x-profile-id": profile,
      },
      readJson: async () => body,
    });
  const register = async (username: string) => {
    const response = await request("/auth/register", "", {
      username,
      password,
    });
    expect(response.status).toBe(200);
    expect(response.cookie).toMatch(/HttpOnly; SameSite=Lax; Secure/);
    expect(JSON.stringify(response.body)).not.toContain("password");
    return {
      cookie: response.cookie!.split(";")[0],
      id: (response.body as { profileId: string }).profileId,
    };
  };
  return { store, handler, request, register };
}
afterEach(() => {
  vi.useRealTimers();
});
it("binds a new account to exactly one profile and rejects cross-user operations", async () => {
  const { store, request, register } = fixture();
  try {
    expect(store.listProfiles()).toHaveLength(0);
    expect((await request("/api/jobs")).status).toBe(401);
    const a = await register("Alice"),
      b = await register("Bob");
    expect(store.findUser("alice")?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(
      (await request("/auth/register", "", { username: "ALICE", password }))
        .status,
    ).toBe(409);
    expect(store.listProfiles()).toHaveLength(2);
    expect((await request("/api/profiles", a.cookie)).body).toMatchObject({
      defaultProfileId: a.id,
      profiles: [{ name: "Alice" }],
    });
    expect(
      (await request("/api/profiles", a.cookie, { name: "Extra" })).status,
    ).toBe(404);
    expect(
      (
        await request(
          "/api/profiles/" + a.id,
          b.cookie,
          { name: "Changed" },
          b.id,
          "PATCH",
        )
      ).status,
    ).toBe(404);
    const resume = store.createResume(a.id, "Private");
    expect(
      (await request("/api/resumes", b.cookie, undefined, a.id)).status,
    ).toBe(403);
    expect(
      (await request("/api/resumes/" + resume.id + "/content", b.cookie))
        .status,
    ).not.toBe(200);
    expect((await request("/api/llm/stop", b.cookie, {})).status).toBe(403);
    expect((await request("/api/vault", a.cookie)).body).toMatchObject({
      configured: false,
      mode: "disabled",
    });
    expect((await request("/api/vault", b.cookie, undefined, a.id)).status).toBe(403);
    expect((await request("/api/vault/connect", a.cookie, {
      serverUrl: "http://localhost:8222",
      clientId: "id",
      clientSecret: "secret",
      masterPassword: "password",
      autoUnlock: true,
    })).status).toBe(400);
    expect((await request("/auth/logout", a.cookie, {})).cookie).toContain(
      "Max-Age=0",
    );
    expect((await request("/api/jobs", a.cookie)).status).toBe(401);
    expect(
      (
        await request("/auth/login", "", {
          username: "Alice",
          password: password + "x",
        })
      ).status,
    ).toBe(401);
    expect(
      (await request("/auth/login", "", { username: "alice", password })).body,
    ).toMatchObject({ profileId: a.id });
  } finally {
    store.close();
  }
});
it("requires recent confirmation, ignores background polling and revokes active streams on idle expiry", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { store, handler, request, register } = fixture();
  try {
    const { cookie, id } = await register("candidate");
    const close = vi.fn();
    handler.auth.current({ cookie })!.listeners.add(close);
    const resume = store.createResume(id, "Draft");
    const remove = () =>
      request("/api/resumes/" + resume.id, cookie, undefined, id, "DELETE");
    vi.advanceTimersByTime(6 * 60000);
    expect((await remove()).status).toBe(428);
    expect((await request("/auth/confirm", cookie, { password })).status).toBe(
      200,
    );
    expect((await remove()).status).toBe(200);
    vi.advanceTimersByTime(25 * 60000);
    expect((await request("/auth/activity", cookie, {})).status).toBe(200);
    vi.advanceTimersByTime(25 * 60000);
    expect((await request("/api/jobs", cookie)).status).toBe(200);
    vi.advanceTimersByTime(5 * 60000);
    expect((await request("/api/jobs", cookie)).status).toBe(401);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    store.close();
  }
});
it("protects the HTTP API, viewer assets and event streams without blocking health checks", async () => {
  const { store, handler } = fixture();
  const server = createNodeServer(handler, origin);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No test port");
    const get = (path: string) =>
      fetch("http://127.0.0.1:" + address.port + path, {
        headers: { "X-Moya-Client": "dashboard" },
      });
    expect((await get("/api/health")).status).toBe(200);
    for (const path of [
      "/api/profiles",
      "/api/apply/abc/events",
      "/vnc/vnc.html",
    ])
      expect((await get(path)).status).toBe(401);
  } finally {
    server.close();
    store.close();
  }
});
