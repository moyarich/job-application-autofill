/* -------------------------------------------------------------------------
 * Active session view
 * ---------------------------------------------------------------------- */

import { Ref } from "react";
import { ApplicationAnswers } from "../../hooks/useApplicationAnswers";
import { routes } from "../../routes";
import { EmployerAccountSetup } from "../EmployerAccountSetup/EmployerAccountSetup";
import { ApplicationReviewData } from "../../types/feature-props";
import { ScreeningAnswerDock } from "../ScreeningAnswerDock/ScreeningAnswerDock";
import {
  ApplicationBrowserHandle,
  ApplicationBrowser,
} from "./ApplicationBrowser";
import { EmployerQuestions } from "./EmployerQuestions";

type Session = NonNullable<ApplicationReviewData["session"]>;

export function withQuery(
  base: string,
  params: Record<string, string | null | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  return `${base}?${query}`;
}

export function ActiveSessionView({
  session,
  applicationId,
  employerHost,
  controller,
  answers,
  browserRef,
}: {
  session: Session;
  applicationId: string;
  employerHost: string;
  controller: ApplicationReviewData;
  answers: ApplicationAnswers;
  browserRef: Ref<ApplicationBrowserHandle>;
}) {
  const {
    activeProfileId,
    activeResumeId,
    applyBusy,
    reviewed,
    setReviewed,
    continueAfterChallenge,
    finalizeApplication,
    chooseEmployerCredentialSave,
  } = controller;

  const isReady = session.state === "ready_for_review";
  const canSubmit = isReady && !(session.reviewUrl && !reviewed);
  const viewerHref = withQuery(routes.applicationViewer, {
    session: session.id,
    profile: activeProfileId,
  });

  return (
    <>
      <div className="panel-title">
        <h2>Complete application</h2>
        {!isReady && session.state !== "login_required" && (
          <p>{session.message}</p>
        )}
      </div>

      {session.vaultState === "saved" && (
        <p role="status">Login saved to your vault.</p>
      )}
      {(session.vaultState === "pending" || session.vaultState === "prompt" || session.vaultState === "failed") && (
        <section className="panel" aria-labelledby="save-employer-login">
          <h3 id="save-employer-login">Save this employer login to Vaultwarden?</h3>
          <p>Finish signup and any employer verification first. JAA will save the username and password for {session.employerAccount?.host} only if you choose Save login.</p>
          {session.vaultState === "failed" && <p role="alert">Vaultwarden could not save this login. Unlock your vault and try again.</p>}
          <div className="actions">
            <button type="button" className="primary" disabled={applyBusy}
              onClick={() => void chooseEmployerCredentialSave(true)}>Save login</button>
            <button type="button" className="secondary" disabled={applyBusy}
              onClick={() => void chooseEmployerCredentialSave(false)}>Not now</button>
          </div>
        </section>
      )}
      {session.state === "login_required" && (
        <EmployerAccountSetup controller={controller} />
      )}

      {session.state === "manual_intervention" && (
        <div className="validation warning">
          Complete the security check in the browser below.
          <button
            className="primary"
            disabled={applyBusy}
            onClick={continueAfterChallenge}
          >
            Resume autofill
          </button>
        </div>
      )}

      {session.state === "submission_unverified" && (
        <p className="validation warning">
          Submission was attempted but the employer did not show a recognizable
          confirmation. Verify the result manually before updating the job
          status.
        </p>
      )}

      {session.reviewUrl && (
        <div className="browser-review employer-application">
          <div className="browser-review-header">
            <strong>Application preview</strong>
            <a
              className="browser-open"
              href={viewerHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setReviewed(false)}
            >
              Open in new window
            </a>
          </div>

          <p>Complete any missing fields and review before submitting.</p>

          {session.missing?.length > 0 && (
            <p className="validation warning">
              {session.missing.length} fields need manual review. See session
              details below.
            </p>
          )}
          <ApplicationBrowser
            key={session.id}
            ref={browserRef}
            sessionId={session.id}
            profileId={activeProfileId}
          />

          <label className="review-checkbox">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />{" "}
            I have reviewed the application details.
          </label>
        </div>
      )}

      <div className="actions">
        <button
          className="primary"
          disabled={applyBusy || !canSubmit}
          onClick={() => finalizeApplication(true)}
        >
          Confirm &amp; submit
        </button>
        <button
          className="secondary"
          disabled={applyBusy}
          onClick={() => finalizeApplication(false)}
        >
          Close browser session
        </button>
      </div>

      {isReady && (
        <details className="application-support">
          <summary>Screening answers and autofill</summary>
          {isReady && (
            <EmployerQuestions
              busy={applyBusy}
              saving={answers.saving}
              message={answers.message}
              savedAnswers={answers.savedAnswers}
              onSave={() => void answers.saveFromEmployerForm(session.id)}
              onAutofill={continueAfterChallenge}
            />
          )}

          {isReady && session.ats && (
            <ScreeningAnswerDock
              key={session.id}
              sessionId={session.id}
              currentJobId={applicationId}
              onLibraryChanged={answers.refresh}
              profileId={activeProfileId}
              resumeId={activeResumeId ?? undefined}
              questions={session.questions ?? []}
              savedAnswers={answers.savedAnswers}
              ApplicationQnAs={answers.ApplicationQnAs}
              currentAnswerRecords={answers.currentAnswerRecords}
            />
          )}
        </details>
      )}
      <details className="application-support">
        <summary>
          Session details
          {session.missing?.length
            ? " · " + session.missing.length + " fields to review"
            : ""}
        </summary>
        <div className="application-session-meta">
          <span className="application-state" data-state={session.state}>
            {session.state.replaceAll("_", " ")}
          </span>
          <span className="application-employer-host">{employerHost}</span>
          {session.ats && (
            <span className="application-ats">{session.ats}</span>
          )}
        </div>

        {session.filled?.length > 0 && (
          <p>
            <strong>Completed:</strong> {session.filled.join(", ")}
          </p>
        )}
        {session.missing?.length > 0 && (
          <p className="validation warning">
            <strong>Review manually:</strong> {session.missing.join(", ")}
          </p>
        )}
      </details>
      <p className="review-note">
        Your application will only be submitted after you confirm.
      </p>
    </>
  );
}
