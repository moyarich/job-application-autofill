import { join } from "node:path";
import { openStore } from "./store.ts";

/**
 * Storage foundation only. Callers must obtain accountId from a verified
 * session, never from a request header or a client-selected profile.
 * Legacy data is not copied into new account workspaces.
 */
export function openAccountWorkspace(root: string, accountId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId)) {
    throw new Error("Invalid workspace account identifier.");
  }
  return openStore(join(root, accountId, "workspace.sqlite"));
}
