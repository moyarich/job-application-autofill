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
  jobBoard: string | null;
  revision: number;
  updatedAt: string;
};

export function createApplicationPreferences(
  db: DatabaseSync,
  requireProfile: (id: string) => string,
) {
  const select = `SELECT id,name,is_default AS isDefault,data_json AS dataJson,
    job_board AS jobBoard,revision,updated_at AS updatedAt FROM application_preferences WHERE profile_id=?`;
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
  function listApplicationPreferenceSchemas(profileId?: string) {
    if (!profileId) return schemas;
    const owner = requireProfile(profileId);
    return schemas.map((entry) => {
      const row = db.prepare("SELECT schema_json FROM workspace_preference_schemas WHERE profile_id=? AND job_board=?").get(owner, entry.jobBoard);
      return row ? { ...entry, schema: JSON.parse(String(row.schema_json)) as AnySchema } : entry;
    });
  }
  function effectiveValidator(owner: string, board: string) {
    const entry = listApplicationPreferenceSchemas(owner).find((s) => s.jobBoard === board);
    if (!entry) throw new Error("Choose a supported job board.");
    return ajv.compile(entry.schema);
  }
  function saveApplicationPreferenceSchema(profileId: string, board: string, raw: unknown) {
    const owner = requireProfile(profileId);
    const bundled = schemas.find((entry) => entry.jobBoard === board);
    if (!bundled) throw new Error("Choose a supported job board.");
    if (raw !== null && (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw as Record<string, unknown>).type !== "object"))
      throw new Error("Expected an object JSON Schema.");
    const schema = (raw ?? bundled.schema) as AnySchema;
    const json = JSON.stringify(schema);
    if (json.length > 100000) throw new Error("Schema is too large.");
    const validate = ajv.compile(schema);
    return transaction(() => {
      for (const preference of listApplicationPreferences(owner)) {
        if (preference.jobBoard === board && !validate(preference.data))
          throw new Error("Schema conflicts with saved preference: " + preference.name);
      }
      if (raw === null) db.prepare("DELETE FROM workspace_preference_schemas WHERE profile_id=? AND job_board=?").run(owner, board);
      else db.prepare("INSERT INTO workspace_preference_schemas VALUES(?,?,?) ON CONFLICT(profile_id,job_board) DO UPDATE SET schema_json=excluded.schema_json").run(owner, board, json);
      return listApplicationPreferenceSchemas(owner);
    });
  }
  function listApplicationPreferences(profileId: string) {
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
    const jobBoard = value.jobBoard;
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
      if (current && current.jobBoard !== jobBoard)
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
        `INSERT INTO application_preferences(id,profile_id,name,is_default,data_json,job_board,revision,updated_at)
        VALUES(?,?,?,?,?,?,1,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,is_default=excluded.is_default,
        data_json=excluded.data_json,revision=application_preferences.revision+1,updated_at=excluded.updated_at`,
      ).run(
        savedId,
        owner,
        name,
        Number(isDefault),
        JSON.stringify(data),
        jobBoard,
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
    return { owner, jobBoard: board && validators.has(board) ? board : null };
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
    saveApplicationPreferenceSchema,
    listApplicationPreferences,
    saveApplicationPreference,
    deleteApplicationPreference,
    getApplicationPreference,
    selectApplicationPreference,
  };
}
