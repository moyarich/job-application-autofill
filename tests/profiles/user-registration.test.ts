import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createUsers } from "../../packages/job-application-api/src/database/repositories/users.ts";

describe("user registration", () => {
  it("verifies credentials and revokes sessions", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const users = createUsers(db);
      const password = "a-long-password";
      const user = await users.registerUser({ username: "candidate", email: "candidate@example.com", password, confirmPassword: password });
      expect(await users.loginUser({ identifier: "candidate", password: "incorrect" })).toBeNull();
      const session = await users.loginUser({ identifier: "CANDIDATE@example.com", password });
      expect(session).not.toBeNull();
      expect(users.sessionUser(session!.token)).toMatchObject({ id: user!.id });
      expect(db.prepare("SELECT token_hash FROM user_sessions").get()?.token_hash).not.toBe(session!.token);
      users.logoutUser(session!.token);
      expect(users.sessionUser(session!.token)).toBeNull();
      const next = await users.loginUser({ identifier: "candidate", password });
      db.prepare("UPDATE user_sessions SET expires_at = 0").run();
      expect(users.sessionUser(next!.token)).toBeNull();
    } finally {
      db.close();
    }
  });
  it("changes passwords only with valid credentials and revokes every session", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const users = createUsers(db);
      const password = "a-long-password";
      await users.registerUser({ username: "candidate", email: "candidate@example.com", password, confirmPassword: password });
      const first = (await users.loginUser({ identifier: "candidate", password }))!;
      const second = (await users.loginUser({ identifier: "candidate", password }))!;
      const change = { currentPassword: password, password: "a-new-long-password", confirmPassword: "a-new-long-password" };
      expect(await users.changePassword(first.token, { ...change, currentPassword: "wrong" })).toBe(false);
      expect(await users.changePassword(first.token, change)).toBe(true);
      expect(users.sessionUser(first.token)).toBeNull();
      expect(users.sessionUser(second.token)).toBeNull();
      expect(await users.loginUser({ identifier: "candidate", password })).toBeNull();
      expect(await users.loginUser({ identifier: "candidate", password: change.password })).not.toBeNull();
    } finally {
      db.close();
    }
  });
  it("requires email, persists unique accounts and never returns passwords", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      const { registerUser } = createUsers(db);
      const input = { username: "candidate", email: "Candidate@example.com", password: "a-long-password", confirmPassword: "a-long-password" };
      expect(await registerUser({ ...input, email: "" })).toBeNull();
      expect(await registerUser({ ...input, confirmPassword: "different" })).toBeNull();
      const user = await registerUser(input);
      expect(user).toMatchObject({ username: "candidate", email: "candidate@example.com" });
      expect(user).not.toHaveProperty("password");
      expect(user).not.toHaveProperty("password_hash");
      const row = db.prepare("SELECT password_hash FROM users").get();
      expect(row?.password_hash).toMatch(/^[a-f0-9]{32}:[a-f0-9]{128}$/);
      expect(await registerUser({ ...input, username: "another" })).toBeNull();
      expect(await registerUser({ ...input, username: "CANDIDATE", email: "other@example.com" })).toBeNull();
    } finally {
      db.close();
    }
  });
});
