import { Pagination } from "../Pagination/Pagination";
import { ContactAddressFields } from "./ContactAddressFields";
import { useListPagination } from "../../hooks/useListPagination";
import type { Contact } from "@moyarich/resume";
import type { ContactManagerData } from "../../types/feature-props";
import { useState, type SubmitEvent } from "react";
import { Check, Link2, Pencil, Plus, Trash2, X , Star } from "lucide-react";

import {
  addProfileContact,
  updateProfileContact,
  deleteProfileContact,
  chooseDefaultContact,
  changeResumeContact,
} from "../../api/client";
import { fields } from "../../constants/fields";
import "./ContactManager.css";

const blank = (): Contact => ({
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  location: "",
  linkedIn: "",
  github: "",
  website: "",
});
const values = (entry: Contact) =>
  Object.assign(
    blank(),
    Object.fromEntries(fields.map(({ key }) => [key, entry[key] || ""])),
  );

export function ContactManager({
  controller,
}: {
  controller: ContactManagerData;
}) {
  const { contacts, resumeVersions, activeProfileId, flushPending, applicationId } =
    controller;
  const pagination = useListPagination(contacts);
  const [association, setAssociation] = useState<{
    ownerId: string;
    resumeId: string;
    contactId: string;
  } | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [label, setLabel] = useState("");
  const [contact, setContact] = useState<Contact>(blank);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  function startNew() {
    setAssociation(null);
    setLabel("Primary contact");
    setContact(blank());
    setEditing("new");
    setError("");
  }
  function startEdit(id: string) {
    const record = contacts.find((item) => item.id === id);
    if (!record) return;
    setAssociation(null);
    setLabel(record.name);
    setContact(values(record));
    setEditing(id);
    setError("");
  }
  async function action(operation: () => Promise<unknown>) {
    setWorking(true);
    setError("");
    try {
      await flushPending();
      await operation();
      // Reload ensures the editor, resume list, and default contact reflect the same DB state.
      window.location.reload();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save contact changes.",
      );
      setWorking(false);
    }
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !label.trim() ||
      !contact.firstName.trim() ||
      !contact.lastName.trim() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())
    ) {
      setError(
        "Enter a name for this contact, first and last name, and a valid email address.",
      );
      return;
    }
    void action(() =>
      editing === "new"
        ? addProfileContact(activeProfileId, label, contact)
        : updateProfileContact(activeProfileId, editing!, label, contact),
    );
  }
  function remove(id: string, name: string) {
    if (
      !window.confirm('Delete contact "' + name + '"? This cannot be undone.')
    )
      return;
    void action(() => deleteProfileContact(activeProfileId, id));
  }

  return (
    <section className="panel contact-management" aria-label="Saved contacts">
      <div className="panel-title horizontal">
        <div>
          <h2>Saved contacts</h2>
        </div>
        <button
          type="button"
          className="primary"
          onClick={startNew}
          disabled={working}
        >
          <Plus size={16} /> New contact
        </button>
      </div>
      {error && (
        <p className="contact-management-error" role="alert">
          {error}
        </p>
      )}
      {contacts.length === 0 ? (
        <div className="contact-management-empty">No contacts yet.</div>
      ) : (
        <div className="contact-management-list">
          {pagination.rows.map((item) => {
            const linkedResumes = resumeVersions.filter(
              (resume) => resume.contactId === item.id,
            );
            const usages = linkedResumes.length;
            return (
              <article className="contact-management-record" key={item.id}>
                <div className="contact-management-avatar" aria-hidden="true">
                  {item.firstName.slice(0, 1).toUpperCase()}
                  {item.lastName.slice(0, 1).toUpperCase()}
                </div>
                <div className="contact-management-details">
                  <div className="contact-management-label">
                    {item.name}{" "}
                    {item.isDefault && (
                      <span className="contact-management-default">
                        Default
                      </span>
                    )}
                  </div>
                  <strong>
                    {[item.firstName, item.lastName].filter(Boolean).join(" ")}
                  </strong>
                  <span>
                    {item.email}
                    {item.phone ? " · " + item.phone : ""}
                  </span>
                  <small>
                    {usages} {usages === 1 ? "resume" : "resumes"} using this
                    contact
                  </small>
                  {usages > 0 && (
                    <ul className="contact-resume-links" aria-label="Linked resumes">
                      {linkedResumes.map((resume) => (
                        <li key={resume.id}>
                          <button type="button" className="secondary" disabled={working || Boolean(applicationId)} onClick={() => {
                            setEditing(null);
                            setError("");
                            setAssociation({ ownerId: item.id, resumeId: resume.id, contactId: item.id });
                          }}>
                            <Link2 size={12} /> {resume.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="contact-management-actions">
                  <button aria-label="Edit" title="Edit"
                    type="button"
                    className="secondary management-icon-action"
                    onClick={() => startEdit(item.id)}
                    disabled={working}
                  >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                  <button aria-label="Manage resumes" title="Manage resumes"
                    type="button"
                    className="secondary management-icon-action"
                    disabled={working || Boolean(applicationId) || !resumeVersions.length}
                    onClick={() => {
                      setEditing(null);
                      setError("");
                      setAssociation({ ownerId: item.id, resumeId: "", contactId: item.id });
                    }}
                  >
                  <Link2 size={16} aria-hidden="true" />
                </button>
                  {!item.isDefault && (
                    <button aria-label="Make default" title="Make default"
                      type="button"
                      className="secondary management-icon-action"
                      disabled={working}
                      onClick={() =>
                        void action(() =>
                          chooseDefaultContact(activeProfileId, item.id),
                        )
                      }
                    >
                  <Star size={16} aria-hidden="true" />
                </button>
                  )}
                  <button aria-label="Delete contact"
                    type="button"
                    className="secondary contact-management-delete management-icon-action"
                    disabled={working || usages > 0}
                    title={
                      usages > 0
                        ? "Change or unlink this contact on its resumes before deleting."
                        : "Delete contact"
                    }
                    onClick={() => remove(item.id, item.name)}
                  >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
                </div>
      {association?.ownerId === item.id && (
        <form className="contact-management-form association-editor" onSubmit={(event) => {
          event.preventDefault();
          if (!association.resumeId || applicationId) return;
          void action(() => changeResumeContact(activeProfileId, association.resumeId, association.contactId || null));
        }}>
          <div className="contact-management-form-heading">
            <h3>Manage resumes · {item.name}</h3>
            <button type="button" className="secondary" aria-label="Cancel association changes" disabled={working} onClick={() => setAssociation(null)}><X size={16} /></button>
          </div>
          <p>Choose an existing resume and its contact. Resume content will not be replaced.</p>
          <div className="association-fields">
          <label>
            Resume
            <select required value={association.resumeId} disabled={working} onChange={(event) => setAssociation({ ...association, resumeId: event.target.value })}>
              <option value="">Select a resume</option>
              {resumeVersions.map((resume) => <option key={resume.id} value={resume.id}>{resume.name} — {contacts.find((item) => item.id === resume.contactId)?.name ?? "No saved contact"}</option>)}
            </select>
          </label>
          <label>
            Associated contact
            <select value={association.contactId} disabled={working} onChange={(event) => setAssociation({ ...association, contactId: event.target.value })}>
              <option value="">Draft — no saved contact</option>
              {contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          </div>
          <div className="actions">
            <button type="submit" className="primary" disabled={working || !association.resumeId}>{working ? "Saving…" : "Save association"}</button>
            <button type="button" className="secondary" disabled={working} onClick={() => setAssociation(null)}>Cancel</button>
          </div>
        </form>
      )}
              </article>
            );
          })}
        </div>
      )}
      {contacts.length > 0 && (
        <Pagination {...pagination.props} itemLabel="contact" itemLabelPlural="contacts" />
      )}
      {contacts.some((item) =>
        resumeVersions.some((resume) => resume.contactId === item.id),
      ) && (
        <p className="contact-management-help">
          To delete a contact used by a resume, use Manage resumes to select a
          different contact or “Draft — no saved contact” first.
        </p>
      )}
      {editing && (
        <form className="contact-management-form" onSubmit={submit}>
          <div className="contact-management-form-heading">
            <h3>{editing === "new" ? "New contact" : "Edit contact"}</h3>
            <button
              type="button"
              className="secondary"
              disabled={working}
              onClick={() => {
                setEditing(null);
                setError("");
              }}
              aria-label="Cancel contact changes"
            >
              <X size={16} />
            </button>
          </div>
          <label>
            Contact label
            <input
              required
              maxLength={80}
              value={label}
              placeholder="Personal, work, or preferred"
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <div className="contact-management-fields">
            {fields.filter(({ key }) => !["addressLine1", "addressLine2", "country", "state", "city", "postalCode"].includes(key)).map(({ key, label: fieldLabel }) => (
              <label key={key}>
                {fieldLabel}
                <input
                  type={key === "email" ? "email" : "text"}
                  value={contact[key] || ""}
                  placeholder={fieldLabel}
                  required={
                    key === "firstName" || key === "lastName" || key === "email"
                  }
                  onChange={(event) =>
                    setContact((previous) => ({
                      ...previous,
                      [key]: event.target.value,
                    }))
                  }
                />
              </label>
            ))}
          </div>
          <ContactAddressFields
            contact={contact}
            disabled={working}
            onChange={(patch) => setContact((previous) => ({ ...previous, ...patch }))}
          />
          <div className="actions">
            <button type="submit" className="primary" disabled={working}>
              <Check size={15} /> {working ? "Saving..." : "Save contact"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={working}
              onClick={() => setEditing(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
