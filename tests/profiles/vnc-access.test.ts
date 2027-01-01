import { describe, expect, it } from "vitest";
import { authorizeVnc } from "../../packages/resume-api/src/server/vnc-access.ts";
import type { ApiRequest, ApiResponse } from "../../packages/resume-api/src/types/types.ts";

const origin = "https://dashboard.example";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const owner = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const request: ApiRequest = {
  method: "GET", url: new URL(origin + "/api/apply/" + id + "/vnc"),
  headers: { origin }, readJson: async () => ({}),
};
function handler(accountId: string | null, workspaceAllowed = true) {
  return async (req: ApiRequest): Promise<ApiResponse> =>
    req.url.pathname === "/api/auth/me"
      ? { status: accountId ? 200 : 401, body: { user: { id: accountId }, workspaceAllowed } }
      : { status: accountId === owner ? 200 : 404, body: {} };
}
function socket(applicationId: string, accountId: string) {
  if (applicationId !== id || accountId !== owner) throw new Error("Unknown application");
  return "/private/session/vnc.sock";
}
describe("private VNC authorization", () => {
  it("resolves the owner's private socket", async () => {
    expect(await authorizeVnc(request, origin, handler(owner), socket))
      .toEqual({ accountId: owner, applicationId: id, socketPath: "/private/session/vnc.sock" });
  });
  it("rejects anonymous, cross-account and unauthorized workspace requests", async () => {
    for (const h of [handler(null), handler(other), handler(owner, false)]) {
      expect(await authorizeVnc(request, origin, h, socket)).toBeNull();
    }
  });
  it("rejects foreign origins and shared VNC paths", async () => {
    expect(await authorizeVnc({ ...request, headers: { origin: "https://foreign.example" } }, origin, handler(owner), socket)).toBeNull();
    expect(await authorizeVnc({ ...request, url: new URL(origin + "/vnc") }, origin, handler(owner), socket)).toBeNull();
  });
  it("fails closed when the private socket is unavailable", async () => {
    expect(await authorizeVnc(request, origin, handler(owner), () => { throw new Error("Unavailable"); })).toBeNull();
  });
});
