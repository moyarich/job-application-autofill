import {
  createContext,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { BriefcaseBusiness, LogOut } from "lucide-react";
import { authRequest, type Account } from "./client";
import "./account.css";

const AccountContext = createContext<Account | null>(null);
export function useAccount() {
  return useContext(AccountContext);
}

export function SignOut() {
  const user = useAccount();
  const [error, setError] = useState(false);
  async function logout() {
    try {
      await authRequest("logout", {});
      localStorage.setItem("moya.logout", String(Date.now()));
      window.dispatchEvent(new Event("moya-expired"));
    } catch {
      setError(true);
    }
  }
  return (
    <div className="account-exit">
      <button
        type="button"
        title="Sign out"
        className="nav"
        aria-label="Sign out"
        onClick={logout}
      >
        <LogOut size={18} />
        <span>Sign out</span>
      </button>
      <small>{error ? "Sign out failed. Retry." : user?.username}</small>
    </div>
  );
}

function Credentials({
  confirm,
  onCancel,
}: {
  confirm?: Account;
  onCancel?: () => void;
}) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = confirm
    ? "Confirm your password"
    : register
      ? "Create account"
      : "Sign in";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const username = confirm?.username ?? String(data.get("username"));
    const password = String(data.get("password"));
    if (register && password !== data.get("repeat")) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const account = await authRequest(
        confirm ? "confirm" : register ? "register" : "login",
        { username, password },
      );
      if (!account) throw new Error("Please sign in again.");
      if (confirm) {
        window.dispatchEvent(new Event("moya-confirmed"));
        return;
      }
      window.location.replace(
        register ? "/connections?setup=vault" : "/applications",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to sign in.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account-screen">
      <form className="account-form" onSubmit={submit}>
        <div className="account-brand">
          <BriefcaseBusiness size={20} /> Job Application Autofill
        </div>
        <h1>{title}</h1>
        {confirm ? (
          <p>
            Sign in again as <strong>{confirm.username}</strong> to continue.
          </p>
        ) : (
          <label>
            Username
            <input
              name="username"
              autoComplete="username"
              minLength={3}
              maxLength={48}
              required
              autoFocus
            />
          </label>
        )}
        <label>
          Password
          <input
            name="password"
            type="password"
            autoFocus={!!confirm}
            autoComplete={register ? "new-password" : "current-password"}
            required
            minLength={15}
            maxLength={256}
          />
        </label>
        {register && (
          <>
            <small>
              Use at least 15 characters. Your account comes with one private
              profile.
            </small>
            <label>
              Confirm password
              <input
                name="repeat"
                type="password"
                autoComplete="new-password"
                required
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "Please wait…" : title}
        </button>
        <button
          type="button"
          className="account-toggle"
          disabled={busy}
          onClick={
            onCancel ??
            (() => {
              setRegister(!register);
              setError("");
            })
          }
        >
          {confirm
            ? "Cancel"
            : register
              ? "Already registered? Sign in"
              : "Create account"}
        </button>
      </form>
    </div>
  );
}

export function AccountGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>();
  const [offline, setOffline] = useState(false);
  const [prompt, setPrompt] = useState<((allow: boolean) => void) | null>(null);
  useEffect(() => {
    let live = true,
      checking = false,
      lastActivity = 0;
    let current: Account | null = null;
    let confirm: ((allow: boolean) => void) | undefined;
    const finish = (ok: boolean) => {
      confirm?.(ok);
      confirm = undefined;
      setPrompt(null);
    };
    const confirmed = () => finish(true);
    const ask = (e: Event) => {
      confirm = (e as CustomEvent).detail;
      setPrompt(() => confirm);
    };
    function expire() {
      current = null;
      finish(false);
      setUser(null);
    }
    let retry: number | undefined;
    async function sync(active = false) {
      if (checking) return;
      window.clearTimeout(retry);
      checking = true;
      const previous = current;
      try {
        const account = await authRequest(
          active ? "activity" : "session",
          active ? {} : undefined,
        );
        if (!live || previous !== current) return;
        if (current && current.profileId !== account?.profileId) {
          expire();
          return;
        }
        current = account;
        setUser(account);
        setOffline(false);
      } catch {
        if (live && (!current || current.expires <= Date.now())) {
          expire();
          setOffline(true);
          retry = window.setTimeout(() => void sync(), 3000);
        }
      } finally {
        checking = false;
      }
    }
    function activity(e: Event) {
      if (!e.isTrusted || !current || Date.now() - lastActivity < 15000) return;
      lastActivity = Date.now();
      void sync(true);
    }
    const storage = (e: StorageEvent) => {
      if (e.key === "moya.logout") expire();
    };
    const focus = () => {
      if (current) void sync();
    };
    void sync();
    const timer = setInterval(() => {
      if (current) void sync();
    }, 15000);
    const events = ["pointerdown", "keydown", "wheel", "pointermove"];
    events.forEach((name) => window.addEventListener(name, activity));
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    window.addEventListener("moya-confirm", ask);
    window.addEventListener("moya-confirmed", confirmed);
    window.addEventListener("moya-expired", expire);
    return () => {
      live = false;
      window.clearTimeout(retry);
      clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, activity));
      window.removeEventListener("storage", storage);
      window.removeEventListener("focus", focus);
      window.removeEventListener("moya-confirm", ask);
      window.removeEventListener("moya-confirmed", confirmed);
      window.removeEventListener("moya-expired", expire);
    };
  }, []);
  if (offline)
    return (
      <div className="account-screen">
        <button className="secondary" onClick={() => location.reload()}>
          Reconnecting to API… Retry now
        </button>
      </div>
    );
  if (user === undefined)
    return (
      <div className="account-screen" role="status">
        Checking session…
      </div>
    );
  if (!user) return <Credentials />;
  return (
    <AccountContext.Provider value={user}>
      <div inert={!!prompt} style={{ display: "contents" }}>
        {children}
      </div>
      {prompt && (
        <Credentials
          confirm={user}
          onCancel={() => {
            prompt(false);
            setPrompt(null);
          }}
        />
      )}
    </AccountContext.Provider>
  );
}
