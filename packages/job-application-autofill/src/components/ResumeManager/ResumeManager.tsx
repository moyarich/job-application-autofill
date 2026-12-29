import { Pagination } from "../Pagination/Pagination";
import { useListPagination } from "../../hooks/useListPagination";
import type { ResumeLibraryData } from "../../types/feature-props";
import {
  resumeExportFormats,
  type ResumeExportFormat,
} from "../../utils/files/export-resume";
import { useState, type SubmitEvent } from "react";
import {
  Copy,
  FilePenLine,
  FilePlus2,
  Pencil,
  Trash2,
  X,
  Search,
  Files,
  Link2, Eye } from "lucide-react";

import { changeResumeContact } from "../../api/client";
import "./ResumeManager.css";

type FormMode = { action: "new" | "copy" | "rename"; resumeId?: string };

export function ResumeManager({
  controller,
}: {
  controller: ResumeLibraryData;
}) {
  const {
    resumeVersions,
    activeProfileId,
    flushPending,
    contacts,
    activeResumeId,
    createResume,
    renameResume,
    removeResume,
    openResume,
    exportResumeVersion,
    applicationId,
  } = controller;
  const locked = Boolean(applicationId);
  const [association, setAssociation] = useState<{ resumeId: string; contactId: string } | null>(null);
  async function saveAssociation(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!association || locked) return;
    setPending(true);
    setError("");
    try {
      await flushPending();
      await changeResumeContact(activeProfileId, association.resumeId, association.contactId || null);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change contact.");
      setPending(false);
    }
  }
  const [search, setSearch] = useState("");
  const visibleResumes = resumeVersions.filter((resume) =>
    resume.name.toLowerCase().includes(search.toLowerCase()),
  );
  const pagination = useListPagination(visibleResumes);
  const [form, setForm] = useState<FormMode | null>(null);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function showForm(action: FormMode["action"], resumeId?: string) {
    const source = resumeVersions.find((item) => item.id === resumeId);
    setAssociation(null);
    setForm({ action, resumeId });
    setName(
      action === "new"
        ? ""
        : action === "copy"
          ? (source?.name ?? "Resume") + " (copy)"
          : (source?.name ?? ""),
    );
    setError("");
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const title = name.trim();
    if (!title || title.length > 80) {
      setError("Resume name must be between 1 and 80 characters.");
      return;
    }
    setPending(true);
    setError("");
    try {
      if (form.action === "rename" && form.resumeId) {
        await renameResume(form.resumeId, title);
        setForm(null);
      } else {
        await createResume(
          title,
          form.action === "copy" ? form.resumeId : undefined,
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save resume.",
      );
    } finally {
      setPending(false);
    }
  }
  async function deleteRow(id: string, title: string) {
    if (
      !window.confirm(
        'Permanently delete resume "' + title + '"? This cannot be undone.',
      )
    )
      return;
    setPending(true);
    setError("");
    try {
      await removeResume(id);
      if (form?.resumeId === id) setForm(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not delete resume.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel resume-management" aria-label="Resume versions">
      <div className="panel-title horizontal">
        <div>
          <h2>Resumes</h2>
        </div>
        <button
          className="primary"
          type="button"
          onClick={() => showForm("new")}
          disabled={locked || pending}
        >
          <FilePlus2 size={16} /> New resume
        </button>
      </div>
      {error && (
        <p className="resume-management-error" role="alert">
          {error}
        </p>
      )}
      <div className="resume-library-overview">
        <div>
          <Files size={18} />
          <strong>{resumeVersions.length}</strong>
          <span>Resume versions</span>
        </div>
        <div>
          <Link2 size={18} />
          <strong>
            {resumeVersions.filter((resume) => resume.contactId).length}
          </strong>
          <span>Linked to a contact</span>
        </div>
      </div>
      <div className="resume-library-filter">
        <label>
          <Search size={17} />
          <span className="resume-search-label">Search resumes</span>
          <input
            aria-label="Search resumes"
            placeholder="Search your resumes…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              pagination.reset();
            }}
          />
        </label>
        <span>
          {visibleResumes.length}{" "}
          {visibleResumes.length === 1 ? "resume" : "resumes"}
        </span>
      </div>
      <div className="resume-management-list">
        {pagination.rows.map((resume) => {
          const linked = contacts.find(
            (contact) => contact.id === resume.contactId,
          );
          const selected = resume.id === activeResumeId;
          return (
            <article
              key={resume.id}
              className={
                selected
                  ? "resume-management-row selected"
                  : "resume-management-row"
              }
            >
              <div className="resume-management-file" aria-hidden="true">
                <FilePenLine size={20} />
              </div>
              <div className="resume-management-info">
                <div className="resume-management-name">
                  <strong>{resume.name}</strong>
                  {selected && (
                    <span className="resume-management-current">Current</span>
                  )}
                </div>
                <span>
                  {linked
                    ? "Contact: " + linked.name
                    : "Draft · no saved contact"}
                </span>
                <small>
                  Updated {new Date(resume.updatedAt).toLocaleDateString()}
                </small>
              </div>
              <div className="resume-management-actions">
                <button aria-label="View" title="View"
                  className="secondary management-icon-action"
                  type="button"
                  disabled={locked || pending}
                  onClick={() => void openResume(resume.id, "view")}
                >
                  <Eye size={16} aria-hidden="true" />
                </button>
                <button aria-label="Edit" title="Edit"
                  className={selected ? "secondary management-icon-action" : "primary management-icon-action"}
                  type="button"
                  disabled={locked || pending}
                  onClick={() => void openResume(resume.id)}
                >
                  <FilePenLine size={16} aria-hidden="true" />
                </button>
                <button aria-label="Change contact" title="Change contact"
                  className="secondary management-icon-action"
                  type="button"
                  disabled={locked || pending}
                  onClick={() => {
                    setForm(null);
                    setError("");
                    setAssociation({ resumeId: resume.id, contactId: resume.contactId ?? "" });
                  }}
                >
                  <Link2 size={16} aria-hidden="true" />
                </button>
                <button aria-label="Copy" title="Copy"
                  className="secondary management-icon-action"
                  type="button"
                  disabled={locked || pending}
                  onClick={() => showForm("copy", resume.id)}
                >
                  <Copy size={16} aria-hidden="true" />
                </button>
                <button aria-label="Rename" title="Rename"
                  className="secondary management-icon-action"
                  type="button"
                  disabled={locked || pending}
                  onClick={() => showForm("rename", resume.id)}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                <select
                  aria-label={"Export " + resume.name}
                  disabled={locked || pending}
                  value=""
                  onChange={(event) =>
                    void exportResumeVersion(
                      resume.id,
                      event.target.value as ResumeExportFormat,
                    )
                  }
                >
                  <option value="" disabled>
                    Export
                  </option>
                  {resumeExportFormats.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <button aria-label="Delete resume"
                  className="secondary resume-management-delete management-icon-action"
                  type="button"
                  disabled={locked || pending}
                  title="Delete resume"
                  onClick={() => void deleteRow(resume.id, resume.name)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
      {association?.resumeId === resume.id && (
        <form className="resume-management-form association-editor" onSubmit={saveAssociation}>
          <div className="resume-management-form-heading">
            <h3>Change contact · {resume.name}</h3>
            <button type="button" className="secondary" aria-label="Cancel association changes" disabled={pending} onClick={() => setAssociation(null)}><X size={16} /></button>
          </div>
          <p>Current contact: {linked?.name ?? "No saved contact"}. Choose a new contact or unlink this resume.</p>
          <label>
            Associated contact
            <select value={association.contactId} disabled={pending} onChange={(event) => setAssociation({ ...association, contactId: event.target.value })}>
              <option value="">Draft — no saved contact</option>
              {contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={pending}>{pending ? "Saving…" : "Save association"}</button>
            <button type="button" className="secondary" disabled={pending} onClick={() => setAssociation(null)}>Cancel</button>
          </div>
        </form>
      )}
            </article>
          );
        })}
      </div>
      {visibleResumes.length > 0 && (
        <Pagination {...pagination.props} itemLabel="resume" itemLabelPlural="resumes" />
      )}
      {!visibleResumes.length && (
        <div className="resume-library-empty">
          <Search size={25} />
          <h3>
            {resumeVersions.length === 0
              ? "No resumes yet"
              : "No resumes found"}
          </h3>
        </div>
      )}
      {form && (
        <form
          className="resume-management-form"
          onSubmit={(event) => void submit(event)}
        >
          <div className="resume-management-form-heading">
            <h3>
              {form.action === "new"
                ? "Create resume"
                : form.action === "copy"
                  ? "Duplicate resume"
                  : "Rename resume"}
            </h3>
            <button
              className="secondary"
              type="button"
              onClick={() => setForm(null)}
              aria-label="Cancel resume changes"
              disabled={pending}
            >
              <X size={16} />
            </button>
          </div>
          <p>
            {form.action === "new"
              ? "Start with a blank resume. If this profile has a default contact, it will be linked automatically."
              : form.action === "copy"
                ? "Create a separate resume version with the source resume's content and contact link."
                : "Change the name without changing this resume's contents."}
          </p>
          <label htmlFor="resume-management-name">
            Resume name
            <input
              id="resume-management-name"
              required
              maxLength={80}
              value={name}
              placeholder="e.g. Platform Engineer"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="actions">
            <button className="primary" type="submit" disabled={pending}>
              {pending
                ? "Saving..."
                : form.action === "rename"
                  ? "Save name"
                  : "Create resume"}
            </button>
            <button
              className="secondary"
              type="button"
              disabled={pending}
              onClick={() => setForm(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
