import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { routes } from "../routes";

const headers = { "x-moya-client": "dashboard" };
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"loading" | "local" | "allowed" | "login" | "error">("loading");
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const config = await fetch("/api/auth/config", { headers });
        if (!config.ok) throw new Error();
        if (!(await config.json()).workspaceAuthRequired) {
          if (active) setState("local");
          return;
        }
        const response = await fetch("/api/auth/me", { headers });
        if (active) setState(response.ok && (await response.json()).workspaceAllowed === true ? "allowed" : "login");
      } catch { if (active) setState("error"); }
    }
    void check();
    return () => { active = false; };
  }, []);
  if (state === "loading") return <p>Checking workspace access…</p>;
  if (state === "login") return <Navigate to={routes.login} replace />;
  if (state === "error") return <p>Unable to verify workspace access. Reload to retry.</p>;
  return <>{state === "allowed" && <><Link to={routes.changePassword}>Change password</Link><button onClick={async () => {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", headers });
      if (response.ok) setState("login"); else setState("error");
    } catch { setState("error"); }
  }}>Sign out</button></>}{children}</>;
}
