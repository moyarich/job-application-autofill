import { useEffect, useRef, useState } from "react";

type Status = "ready" | "setup_required";
type Account = {
  provider: string;
  employerKey: string;
  employerName: string;
  host: string;
  status: Status;
  updatedAt: string;
};

export function EmployerAccountManager({ profileId }: { profileId: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [editing, setEditing] = useState<Account | null>(null);
  const [status, setStatus] = useState<Status>("setup_required");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = useRef(profileId);
  scope.current = profileId;
  const saving = useRef(false);
  const headers = {
    "Content-Type": "application/json",
    "X-Moya-Client": "dashboard",
    "X-Profile-Id": profileId,
  };
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    setAccounts([]);
    setEditing(null);
    setError("");
    fetch("/api/employer-accounts", { cache: "no-store", signal: abort.signal, headers: {
      "X-Moya-Client": "dashboard",
      "X-Profile-Id": profileId,
    } })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load accounts.");
        if (active) setAccounts(data.accounts);
      })
      .catch((cause: unknown) => {
        if (active) setError(String(cause));
      });
    return () => { active = false; abort.abort(); };
  }, [profileId]);

  async function save() {
    if (!editing || saving.current || scope.current !== profileId) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/employer-accounts", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          provider: editing.provider,
          employerKey: editing.employerKey,
          status,
          expectedUpdatedAt: editing.updatedAt,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save account.");
      if (scope.current !== profileId) return;
      setAccounts((items) => items.map((item) =>
        item.provider === editing.provider && item.employerKey === editing.employerKey
          ? data as Account : item,
      ));
      setEditing(null);
    } catch (cause) {
      if (scope.current === profileId) setError(String(cause));
    } finally {
      saving.current = false;
      if (scope.current === profileId) setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Employer accounts">
      <details open>
        <summary>Employer accounts ({accounts.length})</summary>
        <p>Manage saved sign-in readiness for this profile. This does not change credentials on employer websites.</p>
        {error && <p role="alert">{error}</p>}
        {accounts.length === 0 && <p>No saved employer accounts.</p>}
        {accounts.map((account) => (
          <article key={JSON.stringify([account.provider, account.employerKey])}>
            <h3>{account.employerName}</h3>
            <p>{account.provider} · {account.host} · {account.status === "ready" ? "Ready" : "Setup required"}</p>
            {editing?.provider === account.provider && editing.employerKey === account.employerKey ? (
              <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                <label>
                  Account status
                  <select value={status} disabled={busy} onChange={(event) => setStatus(event.target.value as Status)}>
                    <option value="setup_required">Setup required</option>
                    <option value="ready">Ready</option>
                  </select>
                </label>
                <div className="actions">
                  <button className="primary" type="submit" disabled={busy}>Save changes</button>
                  <button className="secondary" type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <button className="secondary" type="button" disabled={busy} onClick={() => {
                setEditing(account);
                setStatus(account.status);
                setError("");
              }}>Edit status</button>
            )}
          </article>
        ))}
      </details>
    </section>
  );
}
