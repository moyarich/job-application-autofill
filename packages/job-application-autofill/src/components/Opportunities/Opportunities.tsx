import { JobDescription } from "../JobDescription/JobDescription";
import { RichTextEditor } from "../RichTextEditor/RichTextEditor";
import { applicationReviewPath } from "../../routes";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TrackerData } from "../../types/feature-props";
import { Pagination } from "../Pagination/Pagination";
import { SearchInput } from "../SearchInput/SearchInput";
import { ApplicationFilters } from "../ApplicationFilters/ApplicationFilters";
import {
  paginateApplications,
  searchApplications,
  type ApplicationFilter,
  type ApplicationSort,
} from "../../utils/application/application-list";
import "./Opportunities.css";
import {
  Download,
  FilePlus2,
  Trash2,
  Link2,
  MapPin,
  LoaderCircle,
  ChevronDown,
  ExternalLink,
  FileText,
  Pencil,
  StickyNote,
  X,
  ChevronRight,
} from "lucide-react";

import { statusLabels } from "../../constants/fields";
import { downloadJson } from "../../utils/files/resume-files";
import { STATUSES } from "../../constants";
import { ApplicationStatus } from "../../types/job-application";

export function Opportunities({
  controller,
  showAddForm,
  onCloseAddForm,
}: {
  controller: TrackerData;
  showAddForm: boolean;
  onCloseAddForm: () => void;
}) {
  const {
    addJob,
    newJob,
    setNewJob,
    jobDetails,
    setJobDetails,
    metadataBusy,
    metadataError,
    jobs,
    resumeVersions,
    search,
    setSearch,
    prepareJob,
    changeJob,
    setNotesJobId,
    notesJobId,
    setJobs,
    removeJob: deleteApplication,
    setMessage,
  } = controller;
  const previousJobCount = useRef(jobs.length);
  useEffect(() => {
    if (jobs.length > previousJobCount.current) onCloseAddForm();
    previousJobCount.current = jobs.length;
  }, [jobs.length, onCloseAddForm]);
  const [statusFilter, setStatusFilter] = useState<ApplicationFilter>("all");
  const [sort, setSort] = useState<ApplicationSort>("newest");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [descriptionJobId, setDescriptionJobId] = useState<string | null>(null);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    company: "",
    role: "",
    url: "",
    location: "",
    salary: "",
    employmentType: "",
    requisitionId: "",
    description: "",
    postingUrl: "",
  });
  const [editError, setEditError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  function startEdit(job: (typeof jobs)[number]) {
    setEditingJobId(job.id);
    setEditDraft({
      company: job.company,
      role: job.role,
      url: job.url,
      location: job.details?.location ?? "",
      salary: job.details?.salary ?? "",
      employmentType: job.details?.employmentType ?? "",
      requisitionId: job.details?.requisitionId ?? "",
      description: job.details?.description ?? "",
      postingUrl: job.details?.postingUrl ?? "",
    });
    setEditError("");
  }
  function saveEdit(jobId: string) {
    const company = editDraft.company.trim(),
      role = editDraft.role.trim(),
      url = editDraft.url.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) {
      setEditError("A valid job posting URL is required.");
      return;
    }
    if (editDraft.postingUrl.trim() && !/^https?:\/\/\S+$/i.test(editDraft.postingUrl.trim())) {
      setEditError("Canonical posting URL must be a valid HTTP or HTTPS URL.");
      return;
    }
    setJobs((items) =>
      items.map((job) =>
        job.id === jobId
          ? {
              ...job,
              company,
              role,
              url,
              details: {
                ...job.details,
                location: editDraft.location.trim() || undefined,
                salary: editDraft.salary.trim() || undefined,
                employmentType: editDraft.employmentType.trim() || undefined,
                requisitionId: editDraft.requisitionId.trim() || undefined,
                description: editDraft.description.trim() || undefined,
                postingUrl: editDraft.postingUrl.trim() || undefined,
              },
            }
          : job,
      ),
    );
    setEditingJobId(null);
    setEditError("");
  }
  async function removeJob(job: (typeof jobs)[number]) {
    if (deletingId) return;
    if (
      !window.confirm(
        "Delete the application for " +
          job.role +
          " at " +
          job.company +
          "? Its saved screening answers will also be deleted.",
      )
    )
      return;
    setDeletingId(job.id);
    try {
      await deleteApplication(job.id);
      setMessage("Application deleted.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not delete application.",
      );
    } finally {
      setDeletingId(null);
    }
  }
  const filtered = useMemo(
    () => searchApplications(jobs, search, statusFilter, sort),
    [jobs, search, statusFilter, sort],
  );
  const paginated = paginateApplications(filtered, page, pageSize);
  const updateSearch = (value: string) => {
    setSearch(value);
    setPage(1);
  };
  return (
    <>
      {showAddForm && (
        <section
          className="panel application-create-panel"
          id="add-application"
        >
          <div className="panel-title horizontal">
            <h2>Add application</h2>
            <button
              type="button"
              className="application-icon-button"
              onClick={onCloseAddForm}
              aria-label="Close add application form"
            >
              <X size={18} />
            </button>
          </div>
          <form className="add-form job-intake" onSubmit={addJob}>
            <label className="job-url-field">
              <span>
                <Link2 size={14} aria-hidden="true" /> Job posting URL
              </span>
              <input
                type="url"
                required
                value={newJob.url}
                onChange={(e) =>
                  setNewJob((x) => ({ ...x, url: e.target.value }))
                }
                placeholder="https://company.example/jobs/..."
              />
            </label>
            <label>
              Company {!metadataBusy && newJob.url && !newJob.company.trim() && <small>Not detected</small>}
              <input
                value={newJob.company}
                onChange={(e) =>
                  setNewJob((x) => ({ ...x, company: e.target.value }))
                }
                placeholder="Detected from job posting"
              />
            </label>
            <label>
              Role {!metadataBusy && newJob.url && !newJob.role.trim() && <small>Not detected</small>}
              <input
                value={newJob.role}
                onChange={(e) =>
                  setNewJob((x) => ({ ...x, role: e.target.value }))
                }
                placeholder="Detected from job posting"
              />
            </label>
            <button className="primary" type="submit" disabled={metadataBusy}>
              {metadataBusy ? (
                <LoaderCircle size={15} className="application-spinner" />
              ) : (
                <FilePlus2 size={15} />
              )}{" "}
              {metadataBusy ? "Reading posting…" : "Add application"}
            </button>
            {newJob.url && !metadataBusy && (
              <details className="detected-job-summary">
                <summary>
                  <span className="detected-job-heading">
                    <ChevronRight size={17} aria-hidden="true" />
                    <span>Review job details</span>
                  </span>
                  <span className="detected-job-hint">Location, salary, employment type and description</span>
                </summary>
                <div className="detected-job-content">
                  <div className="application-edit-fields">
                    {([
                      ["location", "Location"],
                      ["employmentType", "Employment type"],
                      ["requisitionId", "Requisition ID"],
                      ["salary", "Salary"],
                    ] as const).map(([key, label]) => (
                      <label key={key}>
                        {label}
                        <input
                          value={jobDetails?.[key] ?? ""}
                          placeholder="Not detected"
                          onChange={(event) => {
                            const value = event.target.value;
                            setJobDetails((old) => ({ ...old, [key]: value }));
                          }}
                        />
                      </label>
                    ))}
                  </div>
                  <details className="detected-description">
                    <summary>
                      <span className="detected-job-heading">
                        <ChevronRight size={16} aria-hidden="true" />
                        Job description
                      </span>
                      <span className="detected-job-hint">
                        {jobDetails?.description ? "Detected · review or edit" : "Not detected · add manually"}
                      </span>
                    </summary>
                    <div className="detected-description-editor">
                      <RichTextEditor
                        label="Job description"
                        value={jobDetails?.description ?? ""}
                        onChange={(description) =>
                          setJobDetails((old) => ({ ...old, description }))
                        }
                        placeholder="Paste or write the job description"
                      />
                    </div>
                  </details>
                </div>
              </details>
            )}
          </form>
          {metadataBusy && (
            <p className="job-metadata-status" role="status">
              Reading job posting…
            </p>
          )}
          {!metadataBusy && metadataError && (
            <p className="job-metadata-status" role="status">
              {metadataError}
            </p>
          )}
        </section>
      )}
      <section className="panel applications-panel" id="applications-list">
        <div className="panel-title applications-heading">
          <div>
            <h2>
              Applications{" "}
              <span className="application-count">{jobs.length}</span>
            </h2>
          </div>
          <div className="opportunity-controls">
            <SearchInput
              label="Search applications"
              value={search}
              onChange={updateSearch}
              placeholder="Search company, role, notes…"
            />
            <ApplicationFilters
              status={statusFilter}
              sort={sort}
              onStatusChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              onSortChange={(value) => {
                setSort(value);
                setPage(1);
              }}
            />
            <button
              type="button"
              className="secondary"
              onClick={() => downloadJson("job-applications.json", jobs)}
            >
              <Download size={15} /> Export
            </button>
          </div>
        </div>
        <div className="job-list">
          {filtered.length === 0 ? (
            <div className="empty">
              {jobs.length === 0
                ? "No applications yet."
                : "No matching applications."}
            </div>
          ) : (
            paginated.items.map((job) => (
              <article className="job" key={job.id}>
                <div className="job-icon">
                  {job.company.slice(0, 1).toUpperCase()}
                </div>
                <div className="job-info">
                  <strong>{job.role || "Role not detected"}</strong>
                  <span>Status: {statusLabels[job.status]}</span>
                  <span>
                    {job.company || "Company not detected"} ·{" "}
                    {new Date(job.createdAt).toLocaleDateString()}
                  </span>
                  {job.details?.location && (
                    <span className="job-location">
                      <MapPin size={12} aria-hidden="true" />
                      {job.details.location}
                    </span>
                  )}
                  {job.details?.salary && (
                    <span className="job-salary">{job.details.salary}</span>
                  )}
                </div>
                <div className="job-actions">
                  <div className="job-apply-card">
                    <label className="application-resume-selector">
                      Resume
                      <select
                        aria-label={`Resume for ${job.role} at ${job.company}`}
                        value={job.resumeId ?? ""}
                        onChange={(event) =>
                          setJobs((items) =>
                            items.map((item) =>
                              item.id === job.id
                                ? {
                                    ...item,
                                    resumeId: event.target.value || null,
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">Select resume</option>
                        {resumeVersions.map((resume) => (
                          <option key={resume.id} value={resume.id}>
                            {resume.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="application-resume-selector application-account-selector">
                      Account
                      <select
                        aria-label={`Account action for ${job.role} at ${job.company}`}
                        value={job.accountAction ?? ""}
                        onChange={(event) =>
                          setJobs((items) =>
                            items.map((item) =>
                              item.id === job.id
                                ? {
                                    ...item,
                                    accountAction: (event.target.value || undefined) as
                                      "signup" | "login" | undefined,
                                  }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">Auto</option>
                        <option value="signup">Sign up</option>
                        <option value="login">Log in</option>
                      </select>
                    </label>
                    <button
                      className="primary"
                      disabled={
                        !job.url ||
                        (job.status !== "in_progress" &&
                          (!job.resumeId ||
                            !resumeVersions.some(
                              (resume) => resume.id === job.resumeId,
                            )))
                      }
                      onClick={() => void prepareJob(job)}
                    >
                      {job.status === "in_progress"
                        ? "Continue application"
                        : "Apply"}
                    </button>
                  </div>
                  <details className="job-action-menu">
                    <summary
                      aria-label={`Actions for ${job.role} at ${job.company}`}
                    >
                      Actions <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    <div className="job-action-menu-content">
                      <label className="job-status-control">
                        Status
                        <select
                          aria-label={`Status for ${job.company} ${job.role}`}
                          value={job.status}
                          onChange={(event) => {
                            changeJob(
                              job.id,
                              event.target.value as ApplicationStatus,
                            );
                            event.currentTarget
                              .closest(".job-action-menu")
                              ?.removeAttribute("open");
                          }}
                        >
                          {STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {statusLabels[status]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <a
                        className="job-menu-item"
                        href={applicationReviewPath(job.id)}
                      >
                        <FileText size={16} aria-hidden="true" /> View
                        application
                      </a>
                      {job.details?.description && (
                        <button
                          type="button"
                          className="job-menu-item"
                          onClick={(event) => {
                            setDescriptionJobId(
                              descriptionJobId === job.id ? null : job.id,
                            );
                            event.currentTarget
                              .closest(".job-action-menu")
                              ?.removeAttribute("open");
                          }}
                        >
                          <FileText size={16} aria-hidden="true" /> Job
                          description
                        </button>
                      )}
                      {job.url && (
                        <a
                          className="job-menu-item"
                          href={job.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={16} aria-hidden="true" /> View job
                          posting
                        </a>
                      )}
                      <button
                        type="button"
                        className="job-menu-item"
                        onClick={(event) => {
                          setNotesJobId(notesJobId === job.id ? null : job.id);
                          event.currentTarget
                            .closest(".job-action-menu")
                            ?.removeAttribute("open");
                        }}
                      >
                        <StickyNote size={16} aria-hidden="true" /> Notes
                      </button>
                      <button
                        type="button"
                        className="job-menu-item"
                        onClick={(event) => {
                          startEdit(job);
                          event.currentTarget
                            .closest(".job-action-menu")
                            ?.removeAttribute("open");
                        }}
                      >
                        <Pencil size={16} aria-hidden="true" /> Edit application
                      </button>
                      <button
                        type="button"
                        className="job-menu-item job-menu-danger"
                        aria-label={`Remove ${job.role} at ${job.company}`}
                        disabled={deletingId !== null}
                        onClick={() => void removeJob(job)}
                      >
                        <Trash2 size={16} aria-hidden="true" />{" "}
                        {deletingId === job.id ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </details>
                </div>
                {editingJobId === job.id && (
                  <form
                    className="application-edit-form"
                    aria-label={"Edit " + job.role + " application"}
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveEdit(job.id);
                    }}
                  >
                    <h3>Edit application</h3>
                    <div className="application-edit-fields">
                      <label>
                        Company
                        <input
                          maxLength={500}
                          value={editDraft.company}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              company: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Role
                        <input
                          maxLength={500}
                          value={editDraft.role}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              role: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Job posting URL
                        <input
                          required
                          type="url"
                          maxLength={4000}
                          value={editDraft.url}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              url: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Canonical posting URL (optional)
                        <input type="url" maxLength={4000} value={editDraft.postingUrl} onChange={(event) => setEditDraft((old) => ({ ...old, postingUrl: event.target.value }))} />
                      </label>
                      <label>
                        Location
                        <input
                          value={editDraft.location}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              location: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Salary
                        <input
                          value={editDraft.salary}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              salary: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Employment type
                        <input
                          value={editDraft.employmentType}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              employmentType: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Requisition ID
                        <input
                          value={editDraft.requisitionId}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              requisitionId: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <label>
                        Job description
                        <textarea
                          value={editDraft.description}
                          onChange={(event) =>
                            setEditDraft((old) => ({
                              ...old,
                              description: event.target.value,
                            }))
                          }
                        />
                      </label>
                    </div>
                    {editError && <p role="alert">{editError}</p>}
                    <div className="actions">
                      <button type="submit" className="primary">
                        Save changes
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setEditingJobId(null);
                          setEditError("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
                {descriptionJobId === job.id && job.details?.description && (
                  <div className="job-description-expanded">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setDescriptionJobId(null)}
                    >
                      Close description
                    </button>
                    <JobDescription content={job.details.description} />
                  </div>
                )}
                {notesJobId === job.id && (
                  <label className="job-notes">
                    Application notes
                    <textarea
                      rows={3}
                      value={job.notes || ""}
                      onChange={(e) =>
                        setJobs((items) =>
                          items.map((item) =>
                            item.id === job.id
                              ? { ...item, notes: e.target.value }
                              : item,
                          ),
                        )
                      }
                      placeholder="Recruiter, interview date, follow-up details..."
                    />
                  </label>
                )}
              </article>
            ))
          )}
        </div>
        {filtered.length > 0 && (
          <Pagination
          itemLabel="application"
          itemLabelPlural="applications"
            page={paginated.page}
            pageCount={paginated.pageCount}
            start={paginated.start}
            end={paginated.end}
            total={paginated.total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </section>
    </>
  );
}
