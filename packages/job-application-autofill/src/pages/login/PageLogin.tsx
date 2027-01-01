import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { routes } from "../../routes";

export function PageLogin() {
  const navigate = useNavigate();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-moya-client": "dashboard" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      setMessage(response.ok ? "Signed in. Workspace access is not yet isolated by account." : "Unable to sign in. Check credentials or try again later.");
      if (response.ok) { form.reset(); navigate(routes.applications); }
    } catch {
      setMessage("Unable to sign in.");
    } finally { setBusy(false); }
  }
  return <main style={{ maxWidth: 420, margin: "4rem auto", padding: "1rem" }}>
    <h1>Job Application Autofill</h1><h2>Sign in</h2>
    <form onSubmit={submit}><fieldset disabled={busy} style={{ display: "grid", gap: "1rem" }}>
      <label>Username or email<input name="identifier" autoComplete="username" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
      <button type="submit">Sign in</button>
    </fieldset></form>
    <p role="status">{message}</p><Link to={routes.register}>Create account</Link>
  </main>;
}
