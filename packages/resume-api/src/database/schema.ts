import { applicationPreferenceSchemas } from "./seeds/application-preferences/index.ts";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

const CURRENT_SCHEMA_VERSION = 22;
const initialTables = [
  "profiles.sql",
  "vault-connections.sql",
  "profile-contact.sql",
  "resumes.sql",
  "applications.sql",
  "application-answers.sql",
  "application-preferences.sql",
  "connections.sql",
  "connection-mappings.sql",
  "connection-transfers.sql",
  "connection-sync-runs.sql",
  "connection-schedules.sql",
  "connection-mcp.sql",
  "connection-workflows.sql",
  "connection-import-workflows.sql",
  "connection-mcp-links.sql",
  "connection-mcp-resolution.sql",
  "connection-mcp-schedules.sql",
] as const;

function tableSql(name: string): string {
  return readFileSync(resolve(import.meta.dirname, "tables", name), "utf8");
}

function initializePreferenceSchemas(db: DatabaseSync) {
  const upsert = db.prepare(`
    INSERT INTO application_preference_schemas(job_board, label, schema_json)
    VALUES (?, ?, ?)
    ON CONFLICT(job_board) DO NOTHING
  `);
  for (const [board, { label, schema }] of Object.entries(
    applicationPreferenceSchemas,
  ))
    upsert.run(board, label, JSON.stringify(schema));
}

export function initializeDatabase(db: DatabaseSync): void {
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (version === CURRENT_SCHEMA_VERSION) {
    // Schema 22 is unreleased; provision its account-owned vault table on existing preview databases.
    db.exec(tableSql("vault-connections.sql"));
    initializePreferenceSchemas(db);
    return;
  }
  if (
    version !== 0 ||
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get()
  )
    throw new Error(
      "Expected a fresh SQLite database or schema 22. Point MOYA_DB_PATH to a new file.",
    );
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const table of initialTables) db.exec(tableSql(table));
    initializePreferenceSchemas(db);
    db.exec("PRAGMA user_version = " + CURRENT_SCHEMA_VERSION);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
