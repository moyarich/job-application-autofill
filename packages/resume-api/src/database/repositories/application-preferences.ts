import { applicationPreferenceSchemas } from "../seeds/application-preferences/index.ts";
import { adapterForUrl } from "@moyarich/job-boards";
import Ajv, { type AnySchema } from "ajv";
import addFormats from "ajv-formats";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

type PreferenceRow = {
  id: string;
  name: string;
  isDefault: number;
  dataJson: string;
  schemaId: string | null;
  jobBoard: string | null;
  revision: number;
  updatedAt: string;
};

export function createApplicationPreferences(
  db: DatabaseSync,
  requireProfile: (id: string) => string,
) {
  const select = `SELECT id,name,is_default AS isDefault,data_json AS dataJson,
    job_board AS jobBoard,schema_id AS schemaId,revision,updated_at AS updatedAt FROM application_preferences WHERE profile_id=?`;
  const ajv = new Ajv({ allErrors: true, addUsedSchema: false });
  addFormats(ajv);
  ajv.addKeyword({ keyword: "x-autofill", valid: true });
  ajv.addKeyword({ keyword: "x-ui", valid: true });
  const schemas = db
    .prepare(
      "SELECT job_board AS jobBoard,label,schema_json AS schemaJson FROM application_preference_schemas ORDER BY label",
    )
    .all()
    .map(({ jobBoard, label, schemaJson }) => ({
      jobBoard: String(jobBoard),
      label: String(label),
      schema: JSON.parse(String(schemaJson)) as AnySchema,
    }));
  const validators = new Map(
    schemas.map(({ jobBoard, schema }) => [jobBoard, ajv.compile(schema)]),
  );
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_preference_schemas (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    job_board TEXT NOT NULL,
    schema_json TEXT NOT NULL,
    PRIMARY KEY(profile_id, job_board)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_preference_schema_versions (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    job_board TEXT NOT NULL,
    revision INTEGER NOT NULL,
    schema_json TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY(profile_id,job_board,revision)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS workspace_preference_schema_identities (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    job_board TEXT NOT NULL,
    UNIQUE(profile_id,job_board)
  )`);
  if (!db.prepare("PRAGMA table_info(application_preferences)").all().some(column => column.name === "schema_id"))
    db.exec("ALTER TABLE application_preferences ADD COLUMN schema_id TEXT REFERENCES workspace_preference_schema_identities(id)");
  function seedWorkspace(owner: string) {
    for (const {jobBoard} of schemas)
      db.prepare("INSERT OR IGNORE INTO workspace_preference_schema_identities VALUES(?,?,?)").run(randomUUID(),owner,jobBoard);
    db.prepare(`UPDATE application_preferences SET schema_id=(
      SELECT id FROM workspace_preference_schema_identities s WHERE s.profile_id=application_preferences.profile_id AND s.job_board=application_preferences.job_board)
      WHERE profile_id=? AND schema_id IS NULL`).run(owner);
    db.prepare(`INSERT OR IGNORE INTO workspace_preference_schema_versions
      SELECT ?, job_board, 1, schema_json, datetime('now')
      FROM application_preference_schemas`).run(owner);
    db.prepare(`UPDATE workspace_preference_schema_versions AS v SET schema_json=(
      SELECT s.schema_json FROM workspace_preference_schemas s WHERE s.profile_id=v.profile_id AND s.job_board=v.job_board)
      WHERE v.profile_id=? AND v.revision=1 AND EXISTS (
      SELECT 1 FROM workspace_preference_schemas s WHERE s.profile_id=v.profile_id AND s.job_board=v.job_board)`).run(owner);
    db.prepare("DELETE FROM workspace_preference_schemas WHERE profile_id=?").run(owner);
  }
  function listApplicationPreferenceSchemas(profileId?: string): Array<{
    id: string | null;
    jobBoard: string;
    label: string;
    revision: number;
    schema: AnySchema;
  }> {
    if (!profileId) return schemas.map((entry) => ({ ...entry, id: null, revision: 1 }));
    const owner = requireProfile(profileId);
    seedWorkspace(owner);
    return db.prepare(`SELECT i.id,v.job_board AS jobBoard,b.label,v.revision,v.schema_json AS schemaJson
      FROM workspace_preference_schema_versions v JOIN application_preference_schemas b ON b.job_board=v.job_board
      JOIN workspace_preference_schema_identities i ON i.profile_id=v.profile_id AND i.job_board=v.job_board
      WHERE v.profile_id=? AND v.schema_json IS NOT NULL AND v.revision=(
        SELECT MAX(h.revision) FROM workspace_preference_schema_versions h WHERE h.profile_id=v.profile_id AND h.job_board=v.job_board)
      ORDER BY b.label`).all(owner).map(row => ({
        id: String(row.id), jobBoard: String(row.jobBoard), label: String(row.label), revision: Number(row.revision),
        schema: JSON.parse(String(row.schemaJson)) as AnySchema
      }));
  }
  function listApplicationPreferenceSchemaVersions(profileId: string, board: string) {
    const owner = requireProfile(profileId);
    seedWorkspace(owner);
    return db.prepare("SELECT revision,schema_json AS schemaJson,created_at AS createdAt FROM workspace_preference_schema_versions WHERE profile_id=? AND job_board=? ORDER BY revision DESC").all(owner,board).map(row => ({
      revision: Number(row.revision), createdAt: String(row.createdAt),
      schema: row.schemaJson === null ? null : JSON.parse(String(row.schemaJson)) as AnySchema
    }));
  }
  function effectiveValidator(owner: string, board: string) {
    const entry = listApplicationPreferenceSchemas(owner).find((s) => s.jobBoard === board);
    if (!entry) throw new Error("Choose a supported job board.");
    return ajv.compile(entry.schema);
  }
  function saveApplicationPreferenceSchema(profileId: string, board: string, raw: unknown, expectedRevision?: number) {
    const owner = requireProfile(profileId);
    if (!validators.has(board)) throw new Error("Choose a supported job board.");
    if (raw !== null && (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw as Record<string, unknown>).type !== "object"))
      throw new Error("Expected an object JSON Schema.");
    const json = raw === null ? null : JSON.stringify(raw);
    if (json && json.length > 100000) throw new Error("Schema is too large.");
    const validate = raw === null ? null : ajv.compile(raw as AnySchema);
    return transaction(() => {
      const history = listApplicationPreferenceSchemaVersions(owner, board);
      const revision = history[0]?.revision ?? 0;
      if (expectedRevision !== undefined && expectedRevision !== revision)
        throw new Error("Schema changed. Reload before saving.");
      for (const preference of listApplicationPreferences(owner)) {
        if (preference.jobBoard === board && (!validate || !validate(preference.data)))
          throw new Error("Schema conflicts with saved preference: " + preference.name);
      }
      db.prepare("INSERT INTO workspace_preference_schema_versions VALUES(?,?,?,?,?)").run(owner,board,revision+1,json,new Date().toISOString());
      return listApplicationPreferenceSchemas(owner);
    });
  }
  function resetApplicationPreferenceSchema(profileId: string, board: string, revision: number) {
    const seed = applicationPreferenceSchemas[board as keyof typeof applicationPreferenceSchemas];
    if (!Object.hasOwn(applicationPreferenceSchemas, board) || !seed)
      throw new Error("No bundled schema for this job board.");
    return saveApplicationPreferenceSchema(profileId, board, seed.schema, revision);
  }
  function listApplicationPreferences(profileId: string) {
    seedWorkspace(requireProfile(profileId));
    const rows = db
      .prepare(select + " ORDER BY is_default DESC,name,id")
      .all(requireProfile(profileId)) as PreferenceRow[];
    return rows.map(({ dataJson, isDefault, ...row }) => ({
      ...row,
      isDefault: Boolean(isDefault),
      data: JSON.parse(dataJson) as Record<string, unknown>,
    }));
  }
  function transaction<T>(action: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function saveApplicationPreference(
    profileId: string,
    id: string | null,
    raw: unknown,
  ) {
    const owner = requireProfile(profileId);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error("Invalid application preference.");
    const value = raw as Record<string, unknown>;
    if (
      typeof value.name !== "string" ||
      !value.name.trim() ||
      value.name.length > 120 ||
      typeof value.isDefault !== "boolean" ||
      !value.data ||
      typeof value.data !== "object" ||
      Array.isArray(value.data)
    )
      throw new Error("Enter a name and valid preference data.");
    const activeSchemas = listApplicationPreferenceSchemas(owner);
    const schema = typeof value.schemaId === "string" ? activeSchemas.find(s => s.id === value.schemaId) : activeSchemas.find(s => s.jobBoard === value.jobBoard);
    if (!schema || (value.jobBoard !== undefined && value.jobBoard !== schema.jobBoard)) throw new Error("Choose a supported job board schema.");
    const jobBoard = schema.jobBoard;
    if (typeof jobBoard !== "string" || !validators.has(jobBoard))
      throw new Error("Choose a supported job board.");
    const data = value.data as Record<string, unknown>;
    if (!effectiveValidator(owner, jobBoard)(data))
      throw new Error("Invalid preference data for this job board.");
    const name = value.name.trim();
    return transaction(() => {
      const current = id
        ? (db.prepare(select + " AND id=?").get(owner, id) as
            PreferenceRow | undefined)
        : undefined;
      if (id && (!current || current.revision !== value.revision))
        throw new Error(
          "This preference changed or was deleted. Reload before saving.",
        );
      if (current && current.schemaId !== schema.id)
        throw new Error(
          "The job board of a saved preference cannot be changed.",
        );
      const first = !db
        .prepare(select + " AND job_board IS ? LIMIT 1")
        .get(owner, jobBoard);
      const isDefault = first || value.isDefault || Boolean(current?.isDefault);
      if (isDefault)
        db.prepare(
          "UPDATE application_preferences SET is_default=0,revision=revision+1 WHERE profile_id=? AND job_board IS ? AND is_default=1 AND id<>?",
        ).run(owner, jobBoard, id ?? "");
      const savedId = id ?? randomUUID();
      db.prepare(
        `INSERT INTO application_preferences(id,profile_id,name,is_default,data_json,job_board,schema_id,revision,updated_at)
        VALUES(?,?,?,?,?,?,?,1,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,is_default=excluded.is_default,
        data_json=excluded.data_json,revision=application_preferences.revision+1,updated_at=excluded.updated_at`,
      ).run(
        savedId,
        owner,
        name,
        Number(isDefault),
        JSON.stringify(data),
        jobBoard,
        schema.id,
        new Date().toISOString(),
      );
      return listApplicationPreferences(owner).find(
        (item) => item.id === savedId,
      )!;
    });
  }
  function deleteApplicationPreference(
    profileId: string,
    id: string,
    revision: number,
  ) {
    const owner = requireProfile(profileId);
    transaction(() => {
      const removed = db
        .prepare(
          "DELETE FROM application_preferences WHERE profile_id=? AND id=? AND revision=? RETURNING job_board AS jobBoard,is_default AS isDefault",
        )
        .get(owner, id, revision);
      if (!removed)
        throw new Error(
          "This preference changed or was deleted. Reload before deleting.",
        );
      if (removed.isDefault)
        db.prepare(
          `UPDATE application_preferences SET is_default=1,revision=revision+1 WHERE id=(
          SELECT id FROM application_preferences WHERE profile_id=? AND job_board IS ? ORDER BY name,id LIMIT 1)`,
        ).run(owner, removed.jobBoard);
    });
  }
  function requireApplication(profileId: string, applicationId: string) {
    const owner = requireProfile(profileId);
    const application = db
      .prepare("SELECT url FROM applications WHERE profile_id=? AND id=?")
      .get(owner, applicationId) as { url: string } | undefined;
    if (!application) throw new Error("Application not found.");
    const board = adapterForUrl(application.url)?.id;
    return { owner, jobBoard: board && listApplicationPreferenceSchemas(owner).some(s => s.jobBoard === board) ? board : null };
  }
  function getApplicationPreference(profileId: string, applicationId: string) {
    const { owner, jobBoard } = requireApplication(profileId, applicationId);
    const selection = db
      .prepare(
        "SELECT preference_id AS id FROM application_preference_selections WHERE profile_id=? AND application_id=?",
      )
      .get(owner, applicationId) as { id: string } | undefined;
    const preferences = listApplicationPreferences(owner).filter(
      (preference) =>
        jobBoard !== null && preference.jobBoard === jobBoard,
    );
    const selected = preferences.find(
      (preference) => preference.id === selection?.id,
    );
    return {
      jobBoard,
      selectedId: selected?.id ?? null,
      preference:
        selected ??
        preferences.find((p) => p.isDefault && p.jobBoard === jobBoard) ??
        preferences.find((p) => p.isDefault) ??
        null,
    };
  }
  function selectApplicationPreference(
    profileId: string,
    applicationId: string,
    id: string | null,
  ) {
    return transaction(() => {
      const { owner, jobBoard } = requireApplication(profileId, applicationId);
      if (id === null)
        db.prepare(
          "DELETE FROM application_preference_selections WHERE profile_id=? AND application_id=?",
        ).run(owner, applicationId);
      else {
        if (
          !db
            .prepare(
              select + " AND id=? AND job_board=?",
            )
            .get(owner, id, jobBoard)
        )
          throw new Error("Preference not available for this application.");
        db.prepare(
          `INSERT INTO application_preference_selections VALUES(?,?,?)
          ON CONFLICT(profile_id,application_id) DO UPDATE SET preference_id=excluded.preference_id`,
        ).run(owner, applicationId, id);
      }
      return getApplicationPreference(owner, applicationId);
    });
  }
  return {
    listApplicationPreferenceSchemas,
    listApplicationPreferenceSchemaVersions,
    saveApplicationPreferenceSchema,
    resetApplicationPreferenceSchema,
    listApplicationPreferences,
    saveApplicationPreference,
    deleteApplicationPreference,
    getApplicationPreference,
    selectApplicationPreference,
  };
}
