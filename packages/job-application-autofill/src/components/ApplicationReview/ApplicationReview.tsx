import { statusLabels } from "../../constants/fields";
import { ApplicationPreferences } from "../ApplicationPreferences/ApplicationPreferences";
import { useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  LoaderCircle,
} from "lucide-react";

import { type ApplicationBrowserHandle } from "./ApplicationBrowser";
import { JobDescription } from "../JobDescription/JobDescription";
import type { ApplicationReviewData } from "../../types/feature-props";
import "./ApplicationReview.css";
import { useApplicationAnswers } from "../../hooks/useApplicationAnswers";
import { SavedAnswers } from "./SavedAnswers";
import { ActiveSessionView, withQuery } from "./ActiveSessionView";
import { routes } from "../../routes";
import { ApplicationStart } from "./ApplicationStart";
import { JobApplication } from "../../types/job-application";
/* -------------------------------------------------------------------------
 * Types
 * ---------------------------------------------------------------------- */

interface ApplicationReviewProps {
  controller: ApplicationReviewData;
  onChooseResume: (resumeId: string) => Promise<void>;
  resumeBusy?: boolean;
}

/* -------------------------------------------------------------------------
 * Helpers
 * ---------------------------------------------------------------------- */

const DEFAULT_EMPLOYER_HOST = "Employer website";

function getEmployerHost(...urls: Array<string | undefined>): string {
  try {
    return new URL(urls.find(Boolean) ?? "").hostname;
  } catch {
    return DEFAULT_EMPLOYER_HOST; // No employer URL yet.
  }
}

/* -------------------------------------------------------------------------
 * Presentational pieces
 * ---------------------------------------------------------------------- */

function ApplicationHeading({
  job,
  backHref,
}: {
  job?: JobApplication;
  backHref: string;
}) {

  return (
    <header className="application-page-heading">
      <a className="application-back" href={backHref}>
        <ArrowLeft size={15} /> Applications
      </a>

      <div className="application-title-row">
        <span className="application-company-icon">
          <BriefcaseBusiness size={24} aria-hidden="true" />
        </span>
        <div>
          <p className="application-company-name">
            {job?.company || "Employer application"}
          </p>
          <h1>{job?.role || "Application"}</h1>
        </div>
      </div>

      <div className="application-context">
        {job && (
          <span>
            Application status:
            <span className="application-state" data-state={job.status}>
              {statusLabels[job.status]}
            </span>
          </span>
        )}
        {job?.url && (
          <a href={job.url} target="_blank" rel="noopener noreferrer">
            View job posting <ArrowUpRight size={14} />
          </a>
        )}
      </div>
    </header>
  );
}

function ApplicationLoading() {
  return (
    <div className="application-loading" role="status">
      <LoaderCircle
        size={28}
        className="application-spinner"
        aria-hidden="true"
      />
      <div>
        <h3>Opening your application…</h3>
        <p>Preparing your resume and connecting to the employer.</p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * Main component
 * ---------------------------------------------------------------------- */

export function ApplicationReview({
  controller,
  onChooseResume,
  resumeBusy = false,
}: ApplicationReviewProps) {
  const {
    applicationId,
    activeProfileId,
    activeResumeId,
    resumeVersions,
    jobs,
    session,
    applyBusy,
  } = controller;

  const browser = useRef<ApplicationBrowserHandle>(null);
  const answers = useApplicationAnswers(
    applicationId,
    activeProfileId,
    activeResumeId,
  );

  // Keep the in-browser menu in sync with session changes.
  useEffect(() => {
    browser.current?.refreshMenu();
  }, [session?.id, session?.state, session?.running, applyBusy]);

  const job = jobs.find((item) => item.id === applicationId);
  const employerHost = getEmployerHost(session?.url, job?.url);
  const applicationsHref = withQuery(routes.applications, {
    profile: activeProfileId,
    resume: activeResumeId,
  });

  return (
    <>
      {applicationId && (
        <ApplicationHeading
          job={job}
          backHref={applicationsHref}
        />
      )}

      {applicationId && !session && !applyBusy && (
        <ApplicationStart
          job={job}
          resumeVersions={resumeVersions}
          activeResumeId={activeResumeId}
          resumeBusy={resumeBusy}
          onChooseResume={onChooseResume}
          onOpen={() => job && void controller.prepareJob(job)}
        />
      )}

      {applicationId && (session || applyBusy) && (
        <div className="application-workspace">
          <section className="panel review-panel">
            {session ? (
              <ActiveSessionView
                session={session}
                applicationId={applicationId}
                employerHost={employerHost}
                controller={controller}
                answers={answers}
                browserRef={browser}
              />
            ) : (
              <ApplicationLoading />
            )}
          </section>
        </div>
      )}
      {applicationId && job && (
        <details className="application-support">
          <summary>Application settings and preferences</summary>
          <ApplicationPreferences
            key={activeProfileId + applicationId}
            profileId={activeProfileId}
            applicationId={applicationId}
            applicationUrl={job.url}
          />
        </details>
      )}
      {job?.details?.description && (
        <details className="application-support">
          <summary>Job description</summary>
          <JobDescription content={job.details.description} />
        </details>
      )}
      {!session && answers.savedAnswers && (
        <details className="application-support">
          <summary>Saved screening responses</summary>
          <SavedAnswers answers={answers.savedAnswers} label="Saved screening responses" className="saved-application-answers" />
        </details>
      )}
    </>
  );
}
