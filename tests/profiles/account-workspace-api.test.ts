import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApiHandler } from "../../packages/resume-api/src/server/app.ts";
import type { Store } from "../../packages/resume-api/src/types/types.ts";

describe("isolated workspace API", () => {
  it("selects storage from the session, not client identifiers", async () => {
    const root = mkdtempSync(join(tmpdir(), "moya-account-api-"));
    const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const store = { sessionUser: (token: string) =>
      token === "a".repeat(64) ? { id: a } : token === "b".repeat(64) ? { id: b } : null
    } as unknown as Store;
    const handler = createApiHandler(store, { origin: "http://localhost:5173", accountWorkspaceRoot: root });
    const request = (path: string, token: string, method = "GET", body?: unknown, profileId?: string) => handler({
      method, url: new URL(path, "http://localhost:5173"),
      headers: { "x-moya-client": "dashboard", cookie: "moya_session=" + token.repeat(64), "x-account-id": a, ...(profileId ? { "x-profile-id": profileId } : {}) },
      readJson: async () => body,
    });
    try {
      expect((await request("/api/profiles", "c")).status).toBe(401);
      const created = await request("/api/profiles", "a", "POST", { name: "Private A" });
      expect(created.status).toBe(201);
      const profile = created.body as { id: string };
      expect((await request("/api/profiles", "b")).body).not.toMatchObject({ profiles: expect.arrayContaining([expect.objectContaining({ id: profile.id })]) });
      expect((await request("/api/resumes", "b", "GET", undefined, profile.id)).status).toBe(400);
      expect((await request("/api/resumes", "a", "GET", undefined, profile.id)).status).toBe(200);
      expect((await request("/api/vault", "a", "POST")).status).toBe(503);
      expect((await request("/api/apply", "a", "POST")).status).toBe(503);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
