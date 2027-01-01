import { checkVault, vaultMode } from "@moyarich/job-boards/automation";
import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";

export const handleVault: RouteHandler = async ({ req, url, accountId }) => {
  if (url.pathname !== "/api/vault" || req.method !== "POST") return;
  if (!accountId) return reply(401, { error: "Authentication required." });
  const mode = vaultMode();
  if (mode === "disabled") return reply(200, { mode });
  try {
    await checkVault(accountId);
    return reply(200, { mode, connected: true });
  } catch {
    return reply(200, { mode, connected: false });
  }
};
