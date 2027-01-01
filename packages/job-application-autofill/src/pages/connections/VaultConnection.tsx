import { useState } from "react";
import { requestApi } from "../../api/client";

type VaultStatus = {
  mode: "disabled" | "manual" | "automatic";
  connected?: boolean;
};

export function VaultConnection({ profileId }: { profileId: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function check() {
    setBusy(true);
    try {
      const { mode, connected } = await requestApi<VaultStatus>(
        "/api/vault",
        {},
        profileId,
      );
      setMessage(
        mode === "disabled"
          ? "Disabled. Enable the Bitwarden credential store in the API settings."
          : (mode === "automatic" ? "Automatic unlock" : "Manual unlock") +
              (connected
                ? " · Connected"
                : " · Unavailable. Check the server and unlock settings."),
      );
    } catch {
      setMessage("Could not reach the local API.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel">
      <summary>Vaultwarden · Workday credentials</summary>
      <p>
        All profiles use the same vault connection. Logins are matched by
        profile and employer. Choose Auto on an application to use a saved login
        or start registration.
      </p>
      <p>
        For automatic unlock, configure the API with docker-compose.vault.yml
        and a dedicated vault account. Keep API keys and the master password in
        Docker secrets.
      </p>
      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={check}
      >
        {busy ? "Checking…" : "Check connection"}
      </button>
      <p role="status">{message}</p>
    </details>
  );
}
