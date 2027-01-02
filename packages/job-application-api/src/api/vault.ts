import {
  checkVault,
  clearVaultSession,
  setTemporaryVaultConnection,
  validateVaultConnection,
  verifyVaultConnection,
  vaultMode,
} from "@moyarich/job-boards/automation";
import type { RouteHandler } from "../types/types.ts";
import { reply } from "../server/reply.ts";

export const handleVault: RouteHandler = async ({ req, url, store, profileId }) => {
  if (!url.pathname.startsWith("/api/vault")) return;
  const saved = store.getVaultConnection(profileId);
  const status = () => ({
    configured: Boolean(store.getVaultConnection(profileId)),
    serverUrl: store.getVaultConnection(profileId)?.serverUrl ?? "https://vaultwarden:80",
    autoUnlock: Boolean(store.getVaultConnection(profileId)?.autoUnlock),
    mode: vaultMode(profileId) === "disabled" && saved
      ? "manual" : vaultMode(profileId),
  });
  if (url.pathname === "/api/vault" && req.method === "GET")
    return reply(200, status());
  if (url.pathname === "/api/vault/connect" && req.method === "POST") {
    let connection: ReturnType<typeof validateVaultConnection>;
    try {
      connection = validateVaultConnection(await req.readJson());
    } catch {
      return reply(400, { error: "Use a valid internal or HTTPS vault URL and enter all credentials." });
    }
    try {
      await verifyVaultConnection(connection);
    } catch {
      return reply(400, { error: "Could not sign in and unlock the selected Vaultwarden account." });
    }
    store.saveVaultConnection(profileId, connection);
    setTemporaryVaultConnection(profileId, connection.autoUnlock ? null : connection);
    return reply(200, { ...status(), connected: true });
  }
  if (
    (url.pathname === "/api/vault/check" || url.pathname === "/api/vault") &&
    req.method === "POST"
  ) {
    if (vaultMode(profileId) === "disabled")
      return reply(200, { ...status(), connected: false });
    try {
      await checkVault(profileId);
      return reply(200, { ...status(), connected: true });
    } catch {
      return reply(200, { ...status(), connected: false });
    }
  }
  if (url.pathname === "/api/vault" && req.method === "DELETE") {
    clearVaultSession(profileId);
    store.deleteVaultConnection(profileId);
    return reply(200, { configured: false, connected: false, mode: "disabled" });
  }
  return reply(405, { error: "Method not allowed." });
};
