import {
  VaultError,
  clearVaultSession,
  configureVaultConnectionResolver,
} from "@moyarich/job-boards/automation";
import { routes } from "../api/index.ts";
import type { ApiRequest, ApiResponse, Store } from "../types/types.ts";

import { createAuth } from "./auth.ts";
import { createDesktop } from "./desktop.ts";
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
export function createApiHandler(store: Store, options: { origin: string }) {
  configureVaultConnectionResolver((accountId) => store.getVaultCredentials(accountId));
  const auth = createAuth(store, options.origin, clearVaultSession);
  const desktop = createDesktop();
  const dispatch = async (req: ApiRequest): Promise<ApiResponse> => {
    const { url, method, headers } = req;
    if (method === "GET" && url.pathname === "/api/health")
      return reply(200, { ok: true });
    const oauth =
      method === "GET" && url.pathname === "/api/connectors/mcp-oauth/callback";
    if (!oauth && !isDashboardRequest(headers, options.origin))
      return reply(403, {
        error: "Only the local dashboard may access this API.",
      });
    if (url.pathname.startsWith("/auth/")) {
      try {
        return await auth.handle(req);
      } catch {
        return reply(400, { error: "Unable to process account request." });
      }
    }
    const session = auth.current(headers);
    if (!session) return reply(401, { error: "Sign in to continue." });
    if (
      url.pathname.startsWith("/api/llm/") &&
      ["start", "stop"].includes(url.pathname.split("/").at(-1)!) &&
      !session.admin
    )
      return reply(403, {
        error: "Only the administrator can control the local model.",
      });
    if (
      (method === "DELETE" ||
        (method === "POST" &&
          (url.pathname === "/api/vault/connect" ||
          /\/(submit|reset|start|stop|prepare|continue)$/.test(
            url.pathname,
          )))) &&
      !auth.recent(session)
    )
      return reply(428, { error: "Confirm your password to continue." });
    return desktop.run(session, url.pathname, () =>
      createProfileHandler(store, options, session.profileId)(req),
    );
  };
  return Object.assign(dispatch, { auth, desktop });
}

// Internal routing after authentication. The profile always comes from the server.
export function createProfileHandler(
  store: Store,
  options: { origin: string },
  profileId: string,
) {
  return async (req: ApiRequest): Promise<ApiResponse> => {
    try {
      const { url, method, headers } = req;

      // Public: no client check.
      if (method === "GET" && url.pathname === "/api/health") {
        return reply(200, { ok: true });
      }

      // OAuth callback is authenticated by one-time state, PKCE and issuer checks.
      if (
        method === "GET" &&
        url.pathname === "/api/connectors/mcp-oauth/callback"
      ) {
        try {
          await store.completeMcpOAuth(url.searchParams, profileId);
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

      const requested = singleHeader(headers, "x-profile-id", "profile");
      if (requested !== undefined && requested !== profileId)
        return reply(403, { error: "This profile is not available." });
      const resumeIdHeader = singleHeader(headers, "x-resume-id", "resume");

      const context = { req, url, store, profileId, accountId: profileId, resumeIdHeader };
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
