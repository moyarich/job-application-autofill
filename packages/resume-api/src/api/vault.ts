import { checkVault, vaultMode } from "@moyarich/job-boards/automation";
import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";

export const handleVault: RouteHandler = async ({ req, url }) => {
  if (url.pathname !== "/api/vault" || req.method !== "POST") return;
  const mode = vaultMode();
  if (mode === "disabled") return reply(200, { mode });
  try {
    await checkVault();
    return reply(200, { mode, connected: true });
  } catch {
    return reply(200, { mode, connected: false });
  }
};
