CREATE TABLE application_preference_schemas (
 job_board TEXT PRIMARY KEY,
 label TEXT NOT NULL,
 schema_json TEXT NOT NULL CHECK(json_valid(schema_json))
);
CREATE TABLE workspace_preference_schema_versions (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    job_board TEXT NOT NULL,
    revision INTEGER NOT NULL,
    schema_json TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY(profile_id,job_board,revision)
  );
CREATE TABLE workspace_preference_schema_identities (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    job_board TEXT NOT NULL,
    UNIQUE(profile_id,job_board)
  );
CREATE TABLE IF NOT EXISTS application_preferences (
 id TEXT PRIMARY KEY,
 profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 job_board TEXT REFERENCES application_preference_schemas(job_board),
 schema_id TEXT REFERENCES workspace_preference_schema_identities(id),
 name TEXT NOT NULL,
 is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
 data_json TEXT NOT NULL DEFAULT '{}',
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL,
 UNIQUE(profile_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_default_general_preference
 ON application_preferences(profile_id) WHERE is_default=1 AND job_board IS NULL;
CREATE UNIQUE INDEX one_default_board_preference
 ON application_preferences(profile_id,job_board) WHERE is_default=1 AND job_board IS NOT NULL;

CREATE TABLE IF NOT EXISTS application_preference_selections (
 profile_id TEXT NOT NULL,
 application_id TEXT NOT NULL,
 preference_id TEXT NOT NULL,
 PRIMARY KEY(profile_id,application_id),
 FOREIGN KEY(profile_id,application_id) REFERENCES applications(profile_id,id) ON DELETE CASCADE,
 FOREIGN KEY(profile_id,preference_id) REFERENCES application_preferences(profile_id,id) ON DELETE CASCADE
);
