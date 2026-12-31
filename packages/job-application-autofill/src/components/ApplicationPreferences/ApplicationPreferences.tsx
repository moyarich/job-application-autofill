import { SchemaForm } from "../SchemaForm/SchemaForm";
import { Pagination } from "../Pagination/Pagination";
import { useListPagination } from "../../hooks/useListPagination";
import type { RJSFSchema, UiSchema } from "@rjsf/utils";
import type { IChangeEvent } from "@rjsf/core";
import { customizeValidator } from "@rjsf/validator-ajv8";
import {
  Eye,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { FloatingDialog } from "../FloatingDialog/FloatingDialog";
import {
  preferenceRequest,
  type ApplicationPreference,
  type BoardPreferenceSchema,
  type PreferenceData,
  type PreferenceSelection,
} from "../../api/application-preferences";
import "./ApplicationPreferences.css";

// RJSF expands form-data types recursively; keep its generic shallow while
// retaining the recursive JSON contract at the persistence boundary.
type PreferenceFormData = Record<string, unknown>;

const validator = customizeValidator<PreferenceFormData>({ ajvOptionsOverrides: { keywords: [{ keyword: "x-autofill", valid: true }, { keyword: "x-ui", valid: true }] } });


type SchemaPresentation = {
  groups?: {
    title: string;
    fields: string[];
    when?: { field: string; equals: string };
  }[];
  widget?: string;
};

function boardUiSchema(schema: RJSFSchema): UiSchema {
  const presentation = (schema as RJSFSchema & { "x-ui"?: SchemaPresentation })["x-ui"];
  const ui: UiSchema = { "ui:options": { groups: presentation?.groups ?? [] } };
  if (schema.enum) ui["ui:placeholder"] = "Not specified";
  if (schema.type === "array" && schema.uniqueItems && schema.items && !Array.isArray(schema.items) && typeof schema.items === "object" && schema.items.enum)
    ui["ui:widget"] = "checkboxes";
  if (schema.type === "number") ui["ui:options"] = { ...ui["ui:options"], step: "any" };
  if (presentation?.widget) ui["ui:widget"] = presentation.widget;
  for (const [key, field] of Object.entries(schema.properties ?? {})) {
    if (typeof field === "object") ui[key] = boardUiSchema(field);
  }
  return ui;
}

function PreferenceDetails({
  preference,
  boardSchema,
}: {
  preference: ApplicationPreference;
  boardSchema?: BoardPreferenceSchema;
}) {
  const groups = (boardSchema?.schema as (RJSFSchema & { "x-ui"?: SchemaPresentation }) | undefined)?.["x-ui"]?.groups ?? [];
  const hidden = new Set(
    groups
      .filter(({ when }) => when && preference.data[when.field] !== when.equals)
      .flatMap(({ fields }) => fields),
  );
  const labels = boardSchema
    ? Object.entries(boardSchema.schema.properties ?? {})
        .filter(([key]) => !hidden.has(key) && (preference.jobBoard !== "workday" || preference.data[key] !== undefined))
        .map(([key, field]) => [
          key,
          typeof field === "object" ? (field.title ?? key) : key,
        ])
    : Object.keys(preference.data).map((key) => [key, key]);
  return (
    <dl className="preference-details">
      {labels.map(([key, label]) => {
        const value = preference.data[key];
        return (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {value === undefined || value === null ? "Not specified" : typeof value === "object" ? JSON.stringify(value) : String(value)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function PreferenceEditor({
  profileId,
  preference,
  onSaved,
  onClose,
  schemas,
  applicationBoard,
}: {
  profileId: string;
  preference: ApplicationPreference | null;
  onSaved: (saved: ApplicationPreference) => Promise<void>;
  schemas: BoardPreferenceSchema[];
  applicationBoard: string | null | undefined;
  onClose: () => void;
}) {
  const formId = useId();
  const [name, setName] = useState(preference?.name ?? "");
  const [jobBoard, setJobBoard] = useState(
    preference ? preference.jobBoard : (applicationBoard ?? null),
  );
  const boardSchema = schemas.find(
    (entry) => entry.jobBoard === jobBoard,
  )?.schema;
  const uiSchema = useMemo(
    () => boardSchema && { ...boardUiSchema(boardSchema), "ui:submitButtonOptions": { norender: true } },
    [boardSchema],
  );
  const [drafts, setDrafts] = useState<Record<string, PreferenceData>>({
    [jobBoard ?? ""]: preference?.data ?? {},
  });
  const data: PreferenceData = drafts[jobBoard ?? ""] ?? {};
  const onFormChange = (event: IChangeEvent<PreferenceFormData>) => {
    setData((event.formData ?? {}) as PreferenceData);
  };
  const onFormSubmit = (event: IChangeEvent<PreferenceFormData>) => {
    const savedData: PreferenceData = { ...((event.formData ?? {}) as PreferenceData) };
    const groups = (boardSchema as (RJSFSchema & { "x-ui"?: SchemaPresentation }) | undefined)?.["x-ui"]?.groups ?? [];
    // Do not persist a previous tenant's answers when the hostname changes.
    for (const { fields, when } of groups) {
      if (when && savedData[when.field] !== when.equals)
        for (const key of fields) delete savedData[key];
    }
    void save(savedData);
  };
  function setData(value: PreferenceData) {
    setDrafts((current) => ({ ...current, [jobBoard ?? ""]: value }));
  }
  const [isDefault, setDefault] = useState(preference?.isDefault ?? false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(formData: PreferenceData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await preferenceRequest<ApplicationPreference>(
        profileId,
        "application-preferences" + (preference ? "/" + preference.id : ""),
        preference ? "PUT" : "POST",
        {
          name,
          data: formData,
          jobBoard,
          isDefault,
          revision: preference?.revision,
        },
      );
      await onSaved(saved);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <FloatingDialog
      title={
        preference
          ? "Edit application preference"
          : "New application preference"
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="primary"
            disabled={busy || !boardSchema}
          >
            <Save size={16} aria-hidden="true" />
            {busy ? "Saving…" : "Save preference"}
          </button>
        </>
      }
    >
      <div className="preference-form">
        <fieldset disabled={busy}>
          <div className="preference-identity">
            <label>
              Name
              <input
                autoFocus
                form={formId}
                required
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              Job board
              <select
                value={jobBoard ?? ""}
                disabled={Boolean(preference)}
                onChange={(event) => {
                  setJobBoard(event.target.value || null);
                }}
              >
                <option value="">Choose a job board</option>
                {schemas
                  .filter(
                    (entry) =>
                      applicationBoard === undefined ||
                      entry.jobBoard === applicationBoard,
                  )
                  .map((entry) => (
                    <option key={entry.jobBoard} value={entry.jobBoard}>
                      {entry.label}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label className="preference-default">
            <input
              type="checkbox"
              checked={isDefault}
              disabled={preference?.isDefault}
              onChange={(event) => setDefault(event.target.checked)}
            />
            Use as default
          </label>
        </fieldset>
        {boardSchema ? (
          <SchemaForm<PreferenceFormData>
            key={jobBoard}
            id={formId}
            idPrefix={formId}
            idSeparator="__"
            schema={boardSchema}
            uiSchema={uiSchema}
            validator={validator}
            formData={data}
            disabled={busy}
            onChange={onFormChange}
            onSubmit={onFormSubmit}
          />
        ) : (
          <p role="status">Choose a supported job board to load its preference schema.</p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </FloatingDialog>
  );
}

export function ApplicationPreferences({
  profileId,
  applicationId,
}: {
  profileId: string;
  applicationId?: string;
  applicationUrl?: string;
}) {
  const [tab, setTab] = useState<"preferences" | "schemas">("preferences");
  const [schemaEditing, setSchemaEditing] = useState<BoardPreferenceSchema | null>(null);
  const [schemaDraft, setSchemaDraft] = useState("");
  const [schemaVersions, setSchemaVersions] = useState<{revision: number; schema: RJSFSchema | null}[]>([]);
  const [availableBoards, setAvailableBoards] = useState<{jobBoard: string; label: string}[]>([]);
  const [schemas, setSchemas] = useState<BoardPreferenceSchema[]>([]);
  const [applicationBoard, setApplicationBoard] = useState<string | null>();
  const [preferences, setPreferences] = useState<ApplicationPreference[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<
    ApplicationPreference | null | undefined
  >(undefined);
  const [viewing, setViewing] = useState<ApplicationPreference | null>(null);
  const [deleting, setDeleting] = useState<ApplicationPreference | null>(null);
  const pagination = useListPagination(preferences);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const selectionPath = `applications/${applicationId}/preference`;
  async function load() {
    const [list, selection] = await Promise.all([
      preferenceRequest<{
        preferences: ApplicationPreference[];
        schemas: BoardPreferenceSchema[];
        availableBoards: {jobBoard: string; label: string}[];
      }>(profileId, "application-preferences"),
      applicationId
        ? preferenceRequest<PreferenceSelection>(profileId, selectionPath)
        : Promise.resolve(null),
    ]);
    if (!Array.isArray(list.preferences))
      throw new Error("Could not load application preferences.");
    setSchemas(list.schemas);
    setAvailableBoards(list.availableBoards ?? []);
    setApplicationBoard(selection?.jobBoard);
    setPreferences(
      selection
        ? list.preferences.filter(
            (item) => item.jobBoard !== null && item.jobBoard === selection.jobBoard,
          )
        : list.preferences,
    );
    if (selection) setSelectedId(selection.selectedId);
    else
      setSelectedId((id) =>
        list.preferences.some((item) => item.id === id) ? id : null,
      );
  }
  useEffect(() => {
    let active = true;
    // Remount on profile/application changes so pending operations cannot update another selection.
    load()
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const defaultPreference =
    preferences.find(
      (item) => item.isDefault && item.jobBoard === applicationBoard,
    );
  async function choose(id: string) {
    setBusy(true);
    setError("");
    try {
      if (applicationId)
        await preferenceRequest(profileId, selectionPath, "PUT", {
          preferenceId: id || null,
        });
      setSelectedId(id || null);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel application-preferences"
      aria-label="Application preferences"
    >
      <div className="panel-title horizontal">
        <h2>Application preferences</h2>
        {(applicationId || tab === "preferences") && <button type="button" className="primary" disabled={busy || applicationBoard === null} onClick={() => setEditing(null)}>
          <Plus size={16} aria-hidden="true" /> New preference
        </button>}
      </div>
      {!applicationId && <nav className="preference-tabs" aria-label="Preference sections">
        <button type="button" className="secondary" aria-pressed={tab === "preferences"} disabled={busy} onClick={() => { if (schemaEditing && schemaDraft !== JSON.stringify(schemaEditing.schema,null,2) && !window.confirm("Discard unsaved schema changes?")) return; setSchemaEditing(null); setError(""); setTab("preferences"); }}>Saved preferences</button>
        <button type="button" className="secondary" aria-pressed={tab === "schemas"} disabled={busy} onClick={() => { setError(""); setTab("schemas"); }}>Preference schemas</button>
      </nav>}
      {!applicationId && tab === "schemas" && (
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
                      const result = await preferenceRequest<{versions: {revision: number; schema: RJSFSchema | null}[]}>(profileId, "application-preferences/schemas/" + board.jobBoard);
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
                  await preferenceRequest(profileId, "application-preferences/schemas/" + schemaEditing.jobBoard, "PUT", { schema: JSON.parse(schemaDraft), revision: schemaEditing.revision });
                  await load(); setSchemaEditing(null);
                } catch (err) { setError(String(err)); } finally { setBusy(false); }
              }}>Save schema</button>
            </div>
            <div className="preference-schema-maintenance">
              <button type="button" className="secondary" disabled={busy} onClick={async () => {
                if (!window.confirm("Reset this schema to the bundled default? Saved preferences and revision history will be preserved.")) return;
                setBusy(true); setError("");
                try {
                  await preferenceRequest(profileId, "application-preferences/schemas/" + schemaEditing.jobBoard + "/reset", "POST", {revision: schemaEditing.revision});
                  await load(); setSchemaEditing(null);
                } catch (err) { setError(String(err)); } finally { setBusy(false); }
              }}>Reset to default</button>
              {schemas.some(entry => entry.jobBoard === schemaEditing.jobBoard) && <button type="button" className="secondary" disabled={busy} onClick={async () => {
                if (!window.confirm("Delete this schema? Existing preferences must be removed first.")) return;
                setBusy(true); setError("");
                try {
                  await preferenceRequest(profileId, "application-preferences/schemas/" + schemaEditing.jobBoard, "DELETE", {revision: schemaEditing.revision});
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
      {(applicationId || tab === "preferences") && <>
      {applicationId && (
        <button type="button" className="secondary" disabled={busy || selectedId === null} onClick={() => void choose("")}>
          Use default{defaultPreference ? " — " + defaultPreference.name : ""}
        </button>
      )}
      <div className="preference-list">
        {pagination.rows.map((item) => {
          const schema = schemas.find((entry) => entry.jobBoard === item.jobBoard);
          const active = Boolean(applicationId && (selectedId ?? defaultPreference?.id) === item.id);
          return (
            <article className="preference-record" key={item.id}>
              <div className="preference-record-details">
                <strong>{item.name}</strong>
                <span>{schema?.label ?? item.jobBoard ?? "Unsupported job board"}{item.isDefault ? " · Default" : ""}{active ? " · In use" : ""}</span>
              </div>
              <div className="preference-record-actions">
                {applicationId && <button type="button" className="secondary" disabled={busy || active || !schema} onClick={() => void choose(item.id)}>{active ? "In use" : "Use preference"}</button>}
                <button type="button" className="secondary management-icon-action" title="View preference" aria-label={"View " + item.name} disabled={busy} onClick={() => setViewing(item)}><Eye size={16} aria-hidden="true" /></button>
                <button type="button" className="secondary management-icon-action" title="Edit preference" aria-label={"Edit " + item.name} disabled={busy || !schema} onClick={() => setEditing(item)}><Pencil size={16} aria-hidden="true" /></button>
                <button type="button" className="secondary management-icon-action" title="Delete preference" aria-label={"Delete " + item.name} disabled={busy} onClick={() => setDeleting(item)}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            </article>
          );
        })}
      </div>
      {!busy && !preferences.length && <p>No saved preferences yet.</p>}
      {preferences.length > 0 && <Pagination {...pagination.props} itemLabel="preference" itemLabelPlural="preferences" />}
      {editing !== undefined && (
        <PreferenceEditor
          profileId={profileId}
          preference={editing}
          schemas={schemas}
          applicationBoard={applicationBoard}
          onSaved={async () => { await load(); }}
          onClose={() => setEditing(undefined)}
        />
      )}
      {viewing && (
        <FloatingDialog title={viewing.name} onClose={() => setViewing(null)}>
          <PreferenceDetails
            preference={viewing}
            boardSchema={schemas.find((entry) => entry.jobBoard === viewing.jobBoard)}
          />
        </FloatingDialog>
      )}
      {deleting && (
        <FloatingDialog
          title="Delete application preference"
          onClose={() => setDeleting(null)}
        >
          <p>
            Delete “{deleting.name}”? Applications using this preference will
            use the default. If you delete the default, another saved preference
            becomes the default.
          </p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await preferenceRequest(
                  profileId,
                  "application-preferences/" + deleting.id,
                  "DELETE",
                  { revision: deleting.revision },
                );
                await load();
                setDeleting(null);
              } catch (err) {
                setError(String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete preference
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setDeleting(null)}
          >
            Cancel
          </button>
          {error && <p role="alert">{error}</p>}
        </FloatingDialog>
      )}
      </>}
    </section>
  );
}
