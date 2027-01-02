import type { ApiRequest, ApiResponse } from "../types/types.ts";

export type AuthenticatedApiHandler = ((req: ApiRequest) => Promise<ApiResponse>) & {
  auth: {
    current(headers: ApiRequest["headers"]): { profileId: string } | undefined;
  };
};
type ResolveSocket = (id: string, accountId: string) => string;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only resolve the session owner's server-owned socket; never trust a client-supplied path. */
export async function authorizeVnc(
  req: ApiRequest,
  allowedOrigin: string,
  handler: AuthenticatedApiHandler,
  resolveSocket: ResolveSocket,
): Promise<{ accountId: string; applicationId: string; socketPath: string } | null> {
  const match = req.url.pathname.match(/^\/api\/apply\/([0-9a-f-]{36})\/vnc$/i);
  if (!match || !UUID.test(match[1]) || req.method !== "GET" || req.headers.origin !== allowedOrigin) return null;
  try {
    const accountId = handler.auth.current(req.headers)?.profileId;
    if (!accountId || !UUID.test(accountId)) return null;
    const applicationId = match[1];
    const access = await handler({
      ...req,
      headers: { ...req.headers, "x-moya-client": "dashboard", "x-profile-id": accountId },
      url: new URL("/api/apply/" + applicationId, req.url),
    });
    if (access.status !== 200) return null;
    const socketPath = resolveSocket(applicationId, accountId);
    if (!socketPath) return null;
    return { accountId, applicationId, socketPath };
  } catch {
    return null;
  }
}
