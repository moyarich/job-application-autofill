import { hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import type { ApiRequest, ApiResponse, Store } from "../types/types.ts";
import { reply } from "./reply.ts";

const idle = 30 * 60_000;
const recent = 5 * 60_000;
const options = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
type User = NonNullable<ReturnType<Store["findUser"]>>;
export type Session = {
  profileId: string;
  username: string;
  admin: boolean;
  expires: number;
  confirmed: number;
  listeners: Set<() => void>;
};

export function createAuth(store: Store, origin: string, onRevoke?: (profileId: string) => void) {
  const sessions = new Map<string, Session>();
  const secure = new URL(origin).protocol === "https:";
  const key = secure ? "__Host-moya" : "moya_session";
  const cookie = (value: string) =>
    key +
    "=" +
    value +
    "; Path=/; HttpOnly; SameSite=Lax" +
    (secure ? "; Secure" : "") +
    (value ? "" : "; Max-Age=0");
  let attempts: number[] = [];
  let busy = 0;
  function revoke(token: string) {
    const session = sessions.get(token);
    sessions.delete(token);
    if (session) {
      for (const end of session.listeners) end();
      onRevoke?.(session.profileId);
    }
  }
  function expire() {
    for (const [token, session] of sessions)
      if (session.expires <= Date.now()) revoke(token);
  }
  function tokenFor(headers: ApiRequest["headers"]) {
    const raw = headers.cookie;
    if (typeof raw !== "string") return "";
    return (
      raw
        .split(/;\s*/)
        .find((part) => part.startsWith(key + "="))
        ?.slice(key.length + 1) ?? ""
    );
  }
  function current(headers: ApiRequest["headers"]) {
    const token = tokenFor(headers);
    const session = sessions.get(token);
    if (session && session.expires <= Date.now()) {
      revoke(token);
      return;
    }
    return session;
  }
  function info(session?: Session) {
    return session
      ? {
          username: session.username,
          profileId: session.profileId,
          admin: session.admin,
          expires: session.expires,
        }
      : null;
  }
  function issue(user: User, previous: string): ApiResponse {
    revoke(previous);
    const token = randomBytes(32).toString("hex");
    const session = {
      username: user.username,
      profileId: user.id,
      admin: Boolean(user.admin),
      confirmed: Date.now(),
      expires: Date.now() + idle,
      listeners: new Set<() => void>(),
    };
    sessions.set(token, session);
    return { ...reply(200, info(session)), cookie: cookie(token) };
  }
  async function handle(req: ApiRequest): Promise<ApiResponse> {
    const action = req.url.pathname;
    const token = tokenFor(req.headers);
    const session = current(req.headers);
    if (action === "/auth/session" && req.method === "GET")
      return reply(200, info(session));
    if (req.method !== "POST")
      return reply(405, { error: "Method not allowed." });
    if (action === "/auth/logout") {
      revoke(token);
      return { ...reply(200, {}), cookie: cookie("") };
    }
    if (action === "/auth/activity" && session) {
      session.expires = Date.now() + idle;
      return reply(200, info(session));
    }
    if (!["/auth/register", "/auth/login", "/auth/confirm"].includes(action))
      return reply(401, { error: "Sign in again." });
    const confirming = action === "/auth/confirm";
    if (confirming && !session) return reply(401, { error: "Sign in again." });
    if (session && !confirming)
      return reply(409, { error: "Sign out before switching accounts." });
    const body = (await req.readJson()) as {
      username?: unknown;
      password?: unknown;
    };
    const username = confirming
      ? session?.username
      : typeof body?.username === "string"
        ? body.username.trim()
        : "";
    const password = body?.password;
    if (
      !username ||
      !/^[a-zA-Z0-9._-]{3,48}$/.test(username) ||
      typeof password !== "string" ||
      password.length < 15 ||
      password.length > 256
    )
      return reply(400, {
        error:
          "Use 3–48 letters, numbers, periods, underscores or hyphens and a password of 15–256 characters.",
      });
    attempts = attempts.filter((at) => at > Date.now() - 60_000);
    if (busy >= 3 || attempts.length >= 15)
      return reply(429, { error: "Too many attempts. Try again in a minute." });
    attempts.push(Date.now());
    busy++;
    try {
      if (action === "/auth/register") {
        const digest = await hash(password, options);
        if (store.findUser(username))
          return reply(409, { error: "That username is unavailable." });
        store.registerUser(username, digest);
        return issue(store.findUser(username)!, token);
      }
      const user = store.findUser(username);
      if (!user) await hash(password, options);
      if (!user || !(await verify(user.passwordHash, password)))
        return reply(401, { error: "Incorrect username or password." });
      if (confirming && session) {
        if (current(req.headers) !== session)
          return reply(401, { error: "Sign in again." });
        session.confirmed = Date.now();
        session.expires = session.confirmed + idle;
        return reply(200, info(session));
      }
      return issue(user, token);
    } finally {
      busy--;
    }
  }
  return {
    handle,
    current,
    expire,
    recent: (s: Session) => Date.now() - s.confirmed < recent,
  };
}
