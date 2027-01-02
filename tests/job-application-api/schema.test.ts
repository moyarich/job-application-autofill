import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../packages/job-application-api/src/database/store.ts";
import { initializeDatabase } from "../../packages/job-application-api/src/database/schema.ts";

describe("SQLite schema", () => {
  it("initializes current independent tables and persists records after reopening", () => {
    const dir = mkdtempSync(join(tmpdir(), "job-application-api-schema-"));
    const path = join(dir, "app.sqlite");
    try {
      const first = openStore(path);
      const created = { id: first.registerUser("Persistent", "test-hash") };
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
          user_version: 22,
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

  it.each([1, 20, 21, 23])(
    "rejects incompatible version %i without changes",
    (version) => {
      const db = new DatabaseSync(":memory:");
      try {
        db.exec("PRAGMA user_version=" + version);
        expect(() => initializeDatabase(db)).toThrow(/schema 22/);
        expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(
          version,
        );
      } finally {
        db.close();
      }
    },
  );
});
