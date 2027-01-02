import {
  closeApplication,
  getActiveApplication,
} from "@moyarich/job-boards/automation";
import type { Session } from "./auth.ts";
import type { ApiResponse } from "../types/types.ts";
import { reply } from "./reply.ts";

// All headed windows share one X display. Do not hand it to another session
// until pending launches, browser shutdown and viewer disconnection finish.
export function createDesktop() {
  let owner: Session | undefined;
  let pending = 0;
  let ending = false;
  const tunnels = new Set<() => void>();
  async function release() {
    if (!owner || pending) return;
    const session = owner;
    if (!ending && getActiveApplication(null, session.profileId, session.profileId)) return;
    pending++;
    try {
      for (const close of tunnels) close();
      tunnels.clear();
      let app;
      while ((app = getActiveApplication(null, session.profileId, session.profileId)))
        await closeApplication(app.id, session.profileId);
      session.listeners.delete(end);
      owner = undefined;
      ending = false;
    } finally {
      pending--;
    }
  }
  function end() {
    for (const close of tunnels) close();
    tunnels.clear();
    ending = true;
    void release();
  }
  return {
    attach(session: Session, close: () => void) {
      if (owner !== session || ending) return false;
      tunnels.add(close);
      return true;
    },
    detach(close: () => void) {
      tunnels.delete(close);
    },
    async run(
      session: Session,
      path: string,
      execute: () => Promise<ApiResponse>,
    ) {
      if (!path.startsWith("/api/apply/")) return execute();
      if (path === "/api/apply/active" && owner !== session)
        return reply(200, { session: null });
      if (ending || (owner && owner !== session))
        return reply(409, {
          error: "The application viewer is in use. Try again after it closes.",
        });
      if (!owner) {
        if (path !== "/api/apply/prepare")
          return reply(403, { error: "Viewer unavailable." });
        owner = session;
        session.listeners.add(end);
      }
      pending++;
      try {
        return await execute();
      } finally {
        pending--;
        await release();
      }
    },
  };
}
