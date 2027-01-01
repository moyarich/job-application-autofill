import { useState, type FormEvent } from "react";

import { Link } from "react-router";
import { routes } from "../../routes";

export function PageRegister() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || created) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.get("password") !== fields.get("confirmPassword")) {
      setMessage("Passwords do not match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-moya-client": "dashboard" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      if (!response.ok) {
        const result = await response.json();
        setMessage(result.error || "Registration failed.");
        return;
      }
      form.reset();
      setCreated(true);
      setMessage("Account registered. You can now sign in.");
    } catch {
      setMessage("Unable to register. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main style={{ maxWidth: 420, margin: "4rem auto", padding: "1rem" }}>
      <h1>Job Application Autofill</h1>
      <h2>Create account</h2>
      <form onSubmit={submit}>
        <fieldset disabled={busy || created} style={{ display: "grid", gap: "1rem" }}>
          <label>Username<input name="username" autoComplete="username" required minLength={3} maxLength={64} pattern="[A-Za-z0-9_.-]+" /></label>
          <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
          <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
          <button type="submit">{busy ? "Creating account…" : "Create account"}</button>
        </fieldset>
      </form>
      <p role="status">{message}</p>
      <Link to={routes.login}>Sign in</Link>
    </main>
  );
}
