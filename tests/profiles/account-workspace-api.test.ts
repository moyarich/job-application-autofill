import { expect, it } from "vitest";
import { openStore } from "../../packages/job-application-api/src/database/store.ts";
import { createApiHandler } from "../../packages/job-application-api/src/server/app.ts";

const origin = "http://localhost:5173";
const password = "test password that is sufficiently long";

it("selects account-owned profile from the authenticated session, never client headers", async () => {
  const store = openStore(":memory:");
  const handler = createApiHandler(store, { origin });
  const request = (path: string, cookie = "", profileId?: string, method = "GET", body?: unknown) =>
    handler({
      method,
      url: new URL(path, origin),
      headers: { origin, cookie, "x-moya-client": "dashboard", "x-account-id": "forged", ...(profileId ? { "x-profile-id": profileId } : {}) },
      readJson: async () => body,
    });
  try {
    expect((await request("/api/profiles")).status).toBe(401);
    const register = async (username: string) => {
      const response = await request("/auth/register", "", undefined, "POST", { username, password });
      expect(response.status).toBe(200);
      return {
        cookie: response.cookie!.split(";")[0],
        id: (response.body as { profileId: string }).profileId,
      };
    };
    const owner = await register("account-a");
    const stranger = await register("account-b");
    expect((await request("/api/profiles", owner.cookie)).body).toMatchObject({
      defaultProfileId: owner.id,
      profiles: [{ id: owner.id }],
    });
    expect((await request("/api/profiles", stranger.cookie)).body).toMatchObject({
      defaultProfileId: stranger.id,
      profiles: [{ id: stranger.id }],
    });
    expect((await request("/api/resumes", stranger.cookie, owner.id)).status).toBe(403);
    expect((await request("/api/resumes", owner.cookie, stranger.id)).status).toBe(403);
    const resume = store.createResume(owner.id, "Private A");
    expect((await request("/api/resumes", stranger.cookie)).body).toMatchObject({ resumes: [] });
    expect((await request("/api/resumes", owner.cookie)).body).toMatchObject({
      resumes: [expect.objectContaining({ id: resume.id })],
    });
    expect((await request("/api/resumes/" + resume.id + "/content", stranger.cookie)).status).not.toBe(200);
  } finally {
    store.close();
  }
});
