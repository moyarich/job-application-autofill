import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../packages/resume-api/src/database/store.ts";
import { initializeDatabase } from "../../packages/resume-api/src/database/schema.ts";

describe("SQLite schema", () => {
  it("initializes current independent tables and persists records after reopening", () => {
    const dir = mkdtempSync(join(tmpdir(), "resume-api-schema-"));
    const path = join(dir, "app.sqlite");
    try {
      const first = openStore(path);
      const created = first.createProfile("Persistent");
      first.close();
      const second = openStore(path);
      try {
        expect(second.listProfiles().some((p) => p.id === created.id)).toBe(
          true,
        );
      } finally {
        second.close();
      }

      const db = new DatabaseSync(path);
      try {
        expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
          user_version: 21,
        });
        expect(
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='profile_state'",
            )
            .get(),
        ).toBeUndefined();
        for (const [table, field] of [
          ["applications", "revision"],
          ["resumes", "content_revision"],
          ["profile_contact", "extra_json"],
          ["application_answers", "answer"],
          ["application_preferences", "revision"],
          ["application_preference_selections", "preference_id"],
        ]) {
          expect(
            (
              db.prepare("PRAGMA table_info(" + table + ")").all() as {
                name: string;
              }[]
            ).some((column) => column.name === field),
          ).toBe(true);
        }
      } finally {
        db.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves existing data when initializing the current version again", () => {
    const db = new DatabaseSync(":memory:");
    try {
      initializeDatabase(db);
      db.prepare("INSERT INTO profiles(id,name,created_at) VALUES (?,?,?)").run(
        "test-profile",
        "Test",
        "2026-11-07T00:00:00.000Z",
      );
      initializeDatabase(db);
      expect(
        db.prepare("SELECT name FROM profiles WHERE id=?").get("test-profile"),
      ).toMatchObject({ name: "Test" });
      expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
        user_version: 21,
      });
    } finally {
      db.close();
    }
  });
});

it("upgrades account and job details without dropping existing application records", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeDatabase(db);
    db.exec(
      "ALTER TABLE applications DROP COLUMN details_json; PRAGMA user_version = 2",
    );
    db.prepare("INSERT INTO profiles(id,name,created_at) VALUES (?,?,?)").run(
      "owner",
      "Owner",
      "2026-11-09",
    );
    db.prepare(
      "INSERT INTO applications(profile_id,id,company,role,url,status,created_at,account_action) VALUES (?,?,?,?,?,?,?,?)",
    ).run(
      "owner",
      "job",
      "Example",
      "Developer",
      "https://example.com/jobs/1",
      "saved",
      "2026-11-09",
      "login",
    );
    initializeDatabase(db);
    expect(
      db
        .prepare(
          "SELECT role,account_action,details_json FROM applications WHERE id='job'",
        )
        .get(),
    ).toMatchObject({
      role: "Developer",
      account_action: "login",
      details_json: null,
    });
    expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
      user_version: 21,
    });
  } finally {
    db.close();
  }
});

it("upgrades schema version 3 to the current version without discarding applications", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeDatabase(db);
    db.exec("DROP TABLE application_answers; PRAGMA user_version = 3");
    db.prepare("INSERT INTO profiles(id,name,created_at) VALUES (?,?,?)").run(
      "existing-owner",
      "Existing",
      "2026-11-09",
    );
    db.prepare(
      "INSERT INTO applications(profile_id,id,company,role,url,status,created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(
      "existing-owner",
      "existing-job",
      "Speechify",
      "Engineer",
      "https://example.com/jobs/1",
      "saved",
      "2026-11-09",
    );
    initializeDatabase(db);
    expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
      user_version: 21,
    });
    expect(
      db
        .prepare("SELECT company FROM applications WHERE id=?")
        .get("existing-job"),
    ).toMatchObject({ company: "Speechify" });
    db.prepare(
      "INSERT INTO application_answers(profile_id,application_id,question,answer,updated_at) VALUES (?,?,?,?,?)",
    ).run(
      "existing-owner",
      "existing-job",
      "Why Speechify?",
      "My response",
      "2026-11-09",
    );
    expect(
      db
        .prepare(
          "SELECT answer FROM application_answers WHERE application_id=?",
        )
        .get("existing-job"),
    ).toMatchObject({ answer: "My response" });
  } finally {
    db.close();
  }
});

it("upgrades version 4 while preserving existing application answers", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeDatabase(db);
    db.exec(
      "DROP TABLE application_preference_selections; DROP TABLE application_preferences; PRAGMA user_version = 4",
    );
    db.prepare("INSERT INTO profiles VALUES(?,?,?)").run(
      "owner",
      "Owner",
      "2026-11-18",
    );
    db.prepare(
      "INSERT INTO applications(profile_id,id,company,role,url,status,created_at) VALUES(?,?,?,?,?,?,?)",
    ).run(
      "owner",
      "job",
      "Render",
      "Engineer",
      "https://example.com",
      "saved",
      "2026-11-18",
    );
    db.prepare("INSERT INTO application_answers VALUES(?,?,?,?,?)").run(
      "owner",
      "job",
      "Availability",
      "Two weeks",
      "2026-11-18",
    );
    initializeDatabase(db);
    expect(
      db.prepare("SELECT answer FROM application_answers").get(),
    ).toMatchObject({ answer: "Two weeks" });
    expect(
      db.prepare("SELECT count(*) AS count FROM application_preferences").get(),
    ).toMatchObject({ count: 0 });
    expect(db.prepare("PRAGMA user_version").get()).toMatchObject({
      user_version: 21,
    });
  } finally {
    db.close();
  }
});

it("retires the readiness cache when opening a version 20 database", () => {
  const db = new DatabaseSync(":memory:");
  try {
    initializeDatabase(db);
    db.exec(
      "CREATE TABLE employer_accounts (status TEXT); PRAGMA user_version=20",
    );
    initializeDatabase(db);
    expect(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE name='employer_accounts'",
        )
        .get(),
    ).toBeUndefined();
    expect(db.prepare("PRAGMA user_version").get()).toEqual({
      user_version: 21,
    });
    initializeDatabase(db);
  } finally {
    db.close();
  }
});
