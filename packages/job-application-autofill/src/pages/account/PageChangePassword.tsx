import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { routes } from "../../routes";

export function PageChangePassword() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (data.password !== data.confirmPassword) {
      setMessage("New passwords must match.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-moya-client": "dashboard" },
        body: JSON.stringify(data),
      });
      if (response.ok) {
        form.reset();
        navigate(routes.login, { replace: true });
      } else if (response.status === 401) {
        navigate(routes.login, { replace: true });
      } else {
        setMessage("Unable to change password. Check your current password or try again later.");
      }
    } catch {
      setMessage("Unable to change password. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <main style={{ maxWidth: 420, margin: "4rem auto", padding: "1rem" }}>
    <h1>Change password</h1>
    <p>Changing your password signs you out of all sessions.</p>
    <form onSubmit={submit}><fieldset disabled={busy} style={{ display: "grid", gap: "1rem" }}>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
      <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
      <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
      <button type="submit">Change password</button>
    </fieldset></form>
    <p role="status">{message}</p>
    <Link to={routes.applications}>Return to workspace</Link>
  </main>;
}
