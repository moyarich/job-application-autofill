import { VaultError } from "@moyarich/job-boards/automation";
import { routes } from "../api/index.ts";
import type { ApiRequest, ApiResponse, Store } from "../types/types.ts";

import { openAccountWorkspace } from "../database/account-workspaces.ts";
import { handleProfiles } from "../api/profiles.ts";
import { handleContacts } from "../api/contacts.ts";
import { handleResumes } from "../api/resumes.ts";
import { handleJobs } from "../api/jobs.ts";
import { handleApplicationPreferences } from "../api/application-preferences.ts";
import { DEFAULT_PROFILE_ID } from "../database/store.ts";
import { reply } from "./reply.ts";

const DASHBOARD_CLIENT = "dashboard";

type Headers = ApiRequest["headers"];

/** Only the local dashboard (matching origin, when sent) may call this API. */
function isDashboardRequest(headers: Headers, allowedOrigin: string): boolean {
  const { origin } = headers;
  const originAllowed = !origin || origin === allowedOrigin;
  // Fetch Metadata prevents a different website from reading local resume data,
  // even if it attempts to supply the dashboard marker header.
  const fetchSite = headers["sec-fetch-site"];
  const sameSite =
    !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
  return (
    originAllowed && sameSite && headers["x-moya-client"] === DASHBOARD_CLIENT
  );
}

/** Read a header that must not be repeated. */
function singleHeader(headers: Headers, name: string, label: string) {
  const value = headers[name];
  if (Array.isArray(value)) {
    throw new Error(`Multiple ${label} IDs are not allowed.`);
  }
  return value;
}

/** Transport-independent API: pass the same request shape from Node, Express, Fastify, etc. */
export function createApiHandler(store: Store, options: { origin: string; workspaceOwnerId?: string; accountWorkspaceRoot?: string }) {
  // Existing installations are local single-owner workspaces. Never grant a
  // newly registered account access to legacy data merely because it signed in.
  const ownerId = options.workspaceOwnerId ?? process.env.MOYA_WORKSPACE_OWNER_ID;
  const accountRoot = options.accountWorkspaceRoot ?? process.env.MOYA_ACCOUNT_WORKSPACE_ROOT;
  let attempts = 0;
  let windowStart = Date.now();
  const cookie = (token: string, age: number) => "moya_session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + age + (options.origin.startsWith("https:") ? "; Secure" : "");
  return async (req: ApiRequest): Promise<ApiResponse> => {
    try {
      const { url, method, headers } = req;

      // Public: no client check.
      if (method === "GET" && url.pathname === "/api/health") {
        return reply(200, { ok: true });
      }

      const token = typeof headers.cookie === "string" ? (headers.cookie.match(/(?:^|;\s*)moya_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? "") : "";

      // OAuth callback also requires the workspace owner when authentication is enabled.
      if (
        method === "GET" &&
        url.pathname === "/api/connectors/mcp-oauth/callback"
      ) {
        if (accountRoot) return reply(403, "OAuth is not available in isolated workspace mode.", "text/plain; charset=utf-8");
        if (ownerId && store.sessionUser(token)?.id !== ownerId) {
          return reply(403, "Sign in as the workspace owner before completing authorization.", "text/plain; charset=utf-8");
        }
        try {
          await store.completeMcpOAuth(url.searchParams);
          return reply(
            200,
            "Authorization completed. Close this tab and return to Connections.",
            "text/plain; charset=utf-8",
          );
        } catch {
          return reply(
            400,
            "Authorization failed or expired. Return to Connections and start again.",
            "text/plain; charset=utf-8",
          );
        }
      }
      if (!isDashboardRequest(headers, options.origin)) {
        return reply(403, {
          error: "Only the local dashboard may access this API.",
        });
      }

      if (method === "GET" && url.pathname === "/api/auth/config") {
        return reply(200, { workspaceAuthRequired: Boolean(ownerId || accountRoot) });
      }
      if (method === "POST" && ["/api/auth/login", "/api/auth/register", "/api/auth/password"].includes(url.pathname)) {
        if (Date.now() - windowStart >= 60000) { attempts = 0; windowStart = Date.now(); }
        if (++attempts > 10) return reply(429, { error: "Too many attempts. Try again later." });
      }
      if (method === "POST" && url.pathname === "/api/auth/login") {
        const session = await store.loginUser(await req.readJson());
        return session ? { ...reply(200, { user: session.user }), setCookie: cookie(session.token, 86400) } : reply(401, { error: "Invalid credentials." });
      }
      if (method === "GET" && url.pathname === "/api/auth/me") {
        const user = store.sessionUser(token);
        return user ? reply(200, { user, workspaceAllowed: Boolean(accountRoot) || !ownerId || user.id === ownerId }) : reply(401, { error: "Not signed in." });
      }
      if (method === "POST" && url.pathname === "/api/auth/password") {
        if (!store.sessionUser(token)) return reply(401, { error: "Not signed in." });
        const changed = await store.changePassword(token, await req.readJson());
        return changed ? { ...reply(200, { ok: true }), setCookie: cookie("", 0) } : reply(400, { error: "Password change failed." });
      }
      if (method === "POST" && url.pathname === "/api/auth/logout") {
        store.logoutUser(token);
        return { ...reply(200, { ok: true }), setCookie: cookie("", 0) };
      }
      if (method === "POST" && url.pathname === "/api/auth/register") {
        const user = await store.registerUser(await req.readJson());
        return user ? reply(201, { user }) : reply(400, { error: "Invalid registration or account already exists." });
      }

      if (accountRoot) {
        const user = store.sessionUser(token);
        if (!user || typeof user.id !== "string") return reply(401, { error: "Sign in to access the workspace." });
        // Only audited database-only routes are enabled. Shared browser, vault,
        // connector and other process-global services must remain inaccessible.
        const path = url.pathname;
        const route = /^\/api\/profiles(?:\/[0-9a-f-]{36})?$/i.test(path) ? handleProfiles
          : /^\/api\/profile-contacts(?:\/import|\/[0-9a-f-]{36}(?:\/default)?)?$/i.test(path) ? handleContacts
          : /^\/api\/resumes(?:\/import|\/[0-9a-f-]{36}(?:\/content)?)?$/i.test(path) ? handleResumes
          : /^\/api\/jobs(?:\/[0-9a-f-]{36}(?:\/status)?)?$/i.test(path) ? handleJobs
          : /^\/api\/application-preferences(?:\/[0-9a-f-]{36})?$/i.test(path) ? handleApplicationPreferences
          : /^\/api\/(?:application-preference-schemas|application-preferences\/schemas)(?:\/[a-z0-9-]+(?:\/reset)?)?$/i.test(path) ? handleApplicationPreferences
          : /^\/api\/applications\/[0-9a-f-]{36}\/preference$/i.test(path) ? handleApplicationPreferences
          : undefined;
        if (!route) return reply(503, { error: "This feature is not yet available in isolated workspace mode." });
        const profileId = singleHeader(headers, "x-profile-id", "profile") ?? DEFAULT_PROFILE_ID;
        const resumeIdHeader = singleHeader(headers, "x-resume-id", "resume");
        const workspace = openAccountWorkspace(accountRoot, user.id);
        try {
          return (await route({ req, url, store: workspace, accountId: user.id, profileId, resumeIdHeader })) ?? reply(404, { error: "Unknown API route." });
        } finally {
          workspace.close();
        }
      }

      if (ownerId) {
        const user = store.sessionUser(token);
        if (!user) return reply(401, { error: "Sign in to access the workspace." });
        if (user.id !== ownerId) return reply(403, { error: "This account does not own the workspace." });
      }

      const profileId =
        singleHeader(headers, "x-profile-id", "profile") ?? DEFAULT_PROFILE_ID;
      const resumeIdHeader = singleHeader(headers, "x-resume-id", "resume");

      const sessionAccountId = store.sessionUser(token)?.id;
      const accountId = typeof sessionAccountId === "string" ? sessionAccountId : undefined;
      const context = { req, url, store, accountId, profileId, resumeIdHeader };
      for (const route of routes) {
        const result = await route(context);
        if (result !== undefined) return result;
      }

      return reply(404, { error: "Unknown API route." });
    } catch (error) {
      if (error instanceof VaultError)
        return reply(503, {
          error:
            "Vaultwarden unavailable or invalid. Check Connections and verify the saved login in Vaultwarden.",
        });
      // Validation and downstream exceptions may contain uploaded resume text,
      // names, emails or employer form values. Never echo/log raw exceptions.
      return reply(400, { error: "Request could not be processed." });
    }
  };
}
