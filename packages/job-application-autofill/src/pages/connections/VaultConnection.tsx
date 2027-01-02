import { useEffect, useState, type FormEvent } from "react";
import { requestApi } from "../../api/client";
import { workspaceFetch } from "../../auth/client";

type VaultStatus = {
  mode: "disabled" | "manual" | "automatic";
  configured: boolean;
  connected?: boolean;
  autoUnlock: boolean;
  serverUrl: string;
};

const initial: VaultStatus = {
  mode: "disabled",
  configured: false,
  autoUnlock: false,
  serverUrl: "https://vaultwarden:80",
};

export function VaultConnection({ profileId }: { profileId: string }) {
  const [status, setStatus] = useState<VaultStatus>(initial);
  const [serverUrl, setServerUrl] = useState(initial.serverUrl);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [masterPassword, setMasterPassword] = useState("");
  const [autoUnlock, setAutoUnlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  useEffect(() => {
    let active = true;
    const read = async () => {
      try {
        const response = await workspaceFetch("/api/vault", {
          headers: { "X-Moya-Client": "dashboard", "X-Profile-Id": profileId },
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Could not load connection.");
        const data = (await response.json()) as VaultStatus;
        if (active) {
          setStatus(data);
          setServerUrl(data.serverUrl);
          setAutoUnlock(data.autoUnlock);
        }
      } catch {
        if (active) setMessage("Could not load this account's vault settings.");
      }
    };
    void read();
    return () => { active = false; };
  }, [profileId]);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const data = await requestApi<VaultStatus>(
        "/api/vault/connect",
        { serverUrl, clientId, clientSecret, masterPassword, autoUnlock },
        profileId,
      );
      setStatus(data);
      setClientId("");
      setClientSecret("");
      setMasterPassword("");
      setMessage(
        autoUnlock
          ? "Connected. Your encrypted credentials will support automatic unlock."
          : "Connected for this session. Reconnect after signing out or restarting.",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vault connection failed.");
    } finally {
      setBusy(false);
    }
  }

  async function check() {
    setBusy(true);
    try {
      const data = await requestApi<VaultStatus>("/api/vault/check", {}, profileId);
      setStatus(data);
      setMessage(
        data.connected
          ? "Connected to your Vaultwarden account."
          : "Not unlocked. Reconnect with your Vaultwarden credentials.",
      );
    } catch {
      setMessage("Could not check Vaultwarden.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      const response = await workspaceFetch("/api/vault", {
        method: "DELETE",
        headers: { "X-Moya-Client": "dashboard", "X-Profile-Id": profileId },
      });
      if (!response.ok) throw new Error("Could not disconnect.");
      setStatus(initial);
      setServerUrl(initial.serverUrl);
      setAutoUnlock(false);
      setClientId("");
      setClientSecret("");
      setMasterPassword("");
      setMessage("Disconnected. Your remote Vaultwarden account and items are unchanged.");
    } catch {
      setMessage("Could not disconnect your Vaultwarden account.");
    } finally {
      setConfirmDisconnect(false);
      setBusy(false);
    }
  }

  return (
    <details
      className="panel"
      open={new URLSearchParams(window.location.search).get("setup") === "vault"}
    >
      <summary>Vaultwarden · Private Workday credentials</summary>
      <p>
        Each signed-in application user connects their own Vaultwarden account.
        Your employer logins are never shared with other application users.
      </p>
      {new URLSearchParams(window.location.search).get("setup") === "vault" && (
        <section aria-labelledby="vault-first-setup">
          <h3 id="vault-first-setup">Set up your private vault</h3>
          <p>
            Vaultwarden is optional. It lets Workday autofill reuse your employer
            login details. You can skip this and go to Applications at any time.
          </p>
          <ol>
            <li>
              Use the Vaultwarden web vault's <strong>Create account</strong>
              flow to create your vault and its encryption keys. JAA does not
              create or choose your master password. Open the{" "}
              <a href="https://localhost:5176" target="_blank" rel="noreferrer">
                Vaultwarden web vault
              </a>. For the bundled local server, sign-up is normally closed;
              the JAA operator can open it with{" "}
              <code>npm run vaultwarden:register</code>.
            </li>
            <li>
              In Vaultwarden, open <strong>Settings → Security → Keys</strong>,
              choose <strong>View API key</strong>, and confirm your master
              password. Copy the personal client ID and client secret.
            </li>
            <li>
            Enter those values and your master password below. The server URL is
            prefilled for the bundled service. Leave automatic unlock off to
            keep credentials in memory, or turn it on to save them encrypted.
            </li>
          </ol>
          <p><a href="/applications">Skip vault setup and go to Applications</a></p>
        </section>
      )}
      <p role="status" aria-live="polite">
        {status.configured
          ? `Saved connection · ${status.autoUnlock ? "Automatic" : "Temporary"} unlock · ${status.serverUrl}`
          : "No saved vault connection."}
      </p>
      {status.configured && (
        <div className="actions">
          <button type="button" className="secondary" onClick={check} disabled={busy}>
            {busy ? "Checking…" : "Check connection"}
          </button>
          {!confirmDisconnect ? (
            <button type="button" className="secondary" disabled={busy}
              onClick={() => setConfirmDisconnect(true)}>Disconnect</button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={disconnect}>
                Confirm disconnect
              </button>
              <button type="button" className="secondary" disabled={busy}
                onClick={() => setConfirmDisconnect(false)}>Cancel</button>
            </>
          )}
        </div>
      )}
      <form className="connections-form" onSubmit={connect}>
        <strong>{status.configured ? "Replace or unlock connection" : "Connect your vault"}</strong>
        <label>
          Vaultwarden server URL
          <input type="url" required value={serverUrl} maxLength={2048}
            onChange={(event) => setServerUrl(event.target.value)} disabled={busy}/>
        </label>
        <p>
          For the bundled Docker service, use https://vaultwarden:80.
          Open the web vault at <a href="https://localhost:5176" target="_blank"
          rel="noreferrer">localhost:5176</a>.
        </p>
        <label>
          Personal API client ID
          <input value={clientId} onChange={(event) => setClientId(event.target.value)}
            required maxLength={1024} autoComplete="off" spellCheck={false} disabled={busy}/>
        </label>
        <label>
          Personal API client secret
          <input type="password" value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
            required maxLength={2048} autoComplete="off" disabled={busy}/>
        </label>
        <label>
          Vault master password
          <input type="password" value={masterPassword}
            onChange={(event) => setMasterPassword(event.target.value)}
            required maxLength={1024} autoComplete="off" disabled={busy}/>
        </label>
        <label className="connections-checkbox">
          <input type="checkbox" checked={autoUnlock}
            onChange={(event) => setAutoUnlock(event.target.checked)} disabled={busy}/>
          Remember encrypted credentials for automatic unlock
        </label>
        <p>
          When unchecked, credentials are held only in API memory and cleared at sign-out.
          When checked, they are encrypted using the local installation key.
        </p>
        <button type="submit" disabled={busy}>
          {busy ? "Connecting…" : "Connect and verify"}
        </button>
      </form>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
