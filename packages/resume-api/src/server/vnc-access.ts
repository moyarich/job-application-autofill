import type { ApiRequest, ApiResponse } from "../types/types.ts";

type Handler = (req: ApiRequest) => Promise<ApiResponse>;
type ResolveSocket = (id: string, accountId: string) => string;

/** Resolve only server-owned endpoints, never a path supplied by the client. */
export async function authorizeVnc(
  req: ApiRequest,
  allowedOrigin: string,
  handler: Handler,
  resolveSocket: ResolveSocket,
): Promise<{ accountId: string; applicationId: string; socketPath: string } | null> {
  const match = req.url.pathname.match(/^\/api\/apply\/([0-9a-f-]{36})\/vnc$/i);
  if (!match || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(match[1]) || req.method !== "GET" || req.headers.origin !== allowedOrigin) return null;
  try {
    const internalRequest = { ...req, headers: { ...req.headers, "x-moya-client": "dashboard" } };
    const identity = await handler({ ...internalRequest, url: new URL("/api/auth/me", req.url) });
    const principal = identity.body as { user?: { id?: string }; workspaceAllowed?: boolean } | null;
    const accountId = principal?.user?.id;
    if (identity.status !== 200 || !accountId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId) || principal?.workspaceAllowed !== true) return null;
    const applicationId = match[1];
    const access = await handler({ ...internalRequest, url: new URL("/api/apply/" + applicationId, req.url) });
    if (access.status !== 200) return null;
    const socketPath = resolveSocket(applicationId, accountId);
    if (!socketPath) return null;
    return { accountId, applicationId, socketPath };
  } catch {
    return null;
  }
}
