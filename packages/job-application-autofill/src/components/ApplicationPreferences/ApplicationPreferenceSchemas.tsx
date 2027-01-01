import { useEffect, useState } from "react";
import type { RJSFSchema } from "@rjsf/utils";
import { preferenceRequest, type BoardPreferenceSchema } from "../../api/application-preferences";
import "./ApplicationPreferences.css";

export function ApplicationPreferenceSchemas({profileId}: {profileId: string}) {
  const [schemaEditing, setSchemaEditing] = useState<BoardPreferenceSchema | null>(null);
  const [schemaDraft, setSchemaDraft] = useState("");
  const [schemaVersions, setSchemaVersions] = useState<{revision: number; schema: RJSFSchema | null}[]>([]);
  const [availableBoards, setAvailableBoards] = useState<{jobBoard: string; label: string}[]>([]);
  const [schemas, setSchemas] = useState<BoardPreferenceSchema[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  async function load() {
    const result = await preferenceRequest<{schemas: BoardPreferenceSchema[]; availableBoards: {jobBoard:string; label:string}[]}>(profileId,"application-preference-schemas");
    setSchemas(result.schemas);
    setAvailableBoards(result.availableBoards ?? []);
  }
  useEffect(() => { void load().catch(err => setError(String(err))).finally(() => setBusy(false)); }, [profileId]);
  return <section className="panel" aria-label="Application preference schemas">
    <div className="panel-title"><h2>Application preference schemas</h2></div>
    {busy && !availableBoards.length && <p role="status">Loading schemas…</p>}
      {(
        <div className="preference-schema-workspace">
          <nav aria-label="Job board schemas" className="preference-schema-list">

            {availableBoards.map(board => {
              const entry = schemas.find(schema => schema.jobBoard === board.jobBoard);
              return (
                <button key={board.jobBoard} type="button" className="preference-schema-row secondary" aria-pressed={schemaEditing?.jobBoard === board.jobBoard} disabled={busy} onClick={async () => {
                    if (schemaEditing && schemaDraft !== JSON.stringify(schemaEditing.schema,null,2) && !window.confirm("Discard unsaved schema changes?")) return;
                    setBusy(true);
                    setError("");
                    try {
                      const result = await preferenceRequest<{versions: {revision: number; schema: RJSFSchema | null}[]}>(profileId, "application-preference-schemas/" + board.jobBoard);
                      const schema: RJSFSchema = entry?.schema ?? {type:"object", properties:{}, additionalProperties:false};
                      setSchemaEditing({...board, schema, revision: result.versions[0]?.revision ?? 0});
                      setSchemaVersions(result.versions);
                      setSchemaDraft(JSON.stringify(schema,null,2));
                    } catch (err) { setError(String(err)); } finally { setBusy(false); }
                  }}><strong>{board.label}</strong><small>{entry ? "Revision " + entry.revision : "No active schema"}</small></button>
              );
            })}
          </nav>
          {!schemaEditing && <p>Select a job board to manage its schema.</p>}
      {schemaEditing && (
        <div className="preference-schema-content">
          <h3>{schemaEditing.label}</h3>
          <div className="preference-schema-editor">
            <p className="preference-schema-hint">Editing revision {schemaEditing.revision}. Saving creates a new revision.</p>
            <div className="preference-schema-toolbar">
              <label>Import JSON Schema<input type="file" disabled={busy} accept=".json,application/json" onChange={async event => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  const parsed = JSON.parse(await file.text());
                  if (!parsed || parsed.type !== "object") throw new Error("Expected an object JSON Schema.");
                  setSchemaDraft(JSON.stringify(parsed,null,2)); setError("");
                } catch (err) { setError(String(err)); }
              }} /></label>
              <label>Load previous revision<select disabled={busy} value="" onChange={event => {
                const version = schemaVersions.find(v => v.revision === Number(event.target.value));
                if (version?.schema) { setSchemaDraft(JSON.stringify(version.schema, null, 2)); setError(""); }
              }}><option value="">Select revision</option>{schemaVersions.filter(v => v.schema).map(v => <option key={v.revision} value={v.revision}>Revision {v.revision}</option>)}</select></label>
            </div>
            <label>JSON Schema<textarea spellCheck={false} disabled={busy} rows={18} value={schemaDraft} onChange={event => setSchemaDraft(event.target.value)} /></label>
            {error && <p role="alert">{error}</p>}
            <div className="preference-schema-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => {
                try {
                  const json = JSON.stringify(JSON.parse(schemaDraft),null,2);
                  const url = URL.createObjectURL(new Blob([json], {type:"application/json"}));
                  const link = document.createElement("a");
                  link.href = url; link.download = schemaEditing.jobBoard + "-schema.json"; link.click(); URL.revokeObjectURL(url);
                } catch (err) { setError(String(err)); }
              }}>Export JSON</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setSchemaEditing(null); setError(""); }}>Cancel</button>
              <button type="button" className="primary" disabled={busy} onClick={async () => {
                setBusy(true); setError("");
                try {
                  await preferenceRequest(profileId, "application-preference-schemas/" + schemaEditing.jobBoard, "PUT", { schema: JSON.parse(schemaDraft), revision: schemaEditing.revision });
                  await load(); setSchemaEditing(null);
                } catch (err) { setError(String(err)); } finally { setBusy(false); }
              }}>Save schema</button>
            </div>
            <div className="preference-schema-maintenance">
              <button type="button" className="secondary" disabled={busy} onClick={async () => {
                if (!window.confirm("Reset this schema to the bundled default? Saved preferences and revision history will be preserved.")) return;
                setBusy(true); setError("");
                try {
                  await preferenceRequest(profileId, "application-preference-schemas/" + schemaEditing.jobBoard + "/reset", "POST", {revision: schemaEditing.revision});
                  await load(); setSchemaEditing(null);
                } catch (err) { setError(String(err)); } finally { setBusy(false); }
              }}>Reset to default</button>
              {schemas.some(entry => entry.jobBoard === schemaEditing.jobBoard) && <button type="button" className="secondary" disabled={busy} onClick={async () => {
                if (!window.confirm("Delete this schema? Existing preferences must be removed first.")) return;
                setBusy(true); setError("");
                try {
                  await preferenceRequest(profileId, "application-preference-schemas/" + schemaEditing.jobBoard, "DELETE", {revision: schemaEditing.revision});
                  await load(); setSchemaEditing(null);
                } catch (err) { setError(String(err)); } finally { setBusy(false); }
              }}>Delete schema</button>}
            </div>
          </div>
        </div>
      )}
        </div>
      )}

    {error && !schemaEditing && <p role="alert">{error}</p>}
  </section>;
}
