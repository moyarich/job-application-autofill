import { readActiveApplication } from "../api/applications";
import { useState, useEffect } from "react";
import type { ApplySession } from "../types/types";
import type { ApplicationReviewData } from "../types/application-review-data";
import { createPrepareJob } from "../utils/application/prepareJob";
import { createPrepareAccountSignUp } from "../utils/application/prepareAccountSignUp";
import { createContinueAfterChallenge } from "../utils/application/continueAfterChallenge";
import { createFinalizeApplication } from "../utils/application/finalizeApplication";
import { createChooseEmployerCredentialSave } from "../utils/application/chooseEmployerCredentialSave";
export function useApplicationReview(workspace: ApplicationReviewData) {
  const {
    applicationId,
    activeProfileId,
    activeResumeId,
    profile,
    contactId,
    errors,
    setTab,
    setMessage,
  } = workspace;
  const { changeJob } = workspace;
  const [activeLoaded, setActiveLoaded] = useState(!applicationId);
  const [applyBusy, setApplyBusy] = useState(false);

  const [session, setSession] = useState<ApplySession | null>(null);
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => {
    if (!applicationId || !session) return;
    let cancelled = false;
    const timer = setInterval(() => {
      readActiveApplication(applicationId, activeProfileId)
        .then((result) => {
          if (cancelled) return;
          setSession(result.session ?? null);
          if (!result.session) {
            setReviewed(false);
            setMessage(
              "Browser session ended. Your application has not been marked submitted. Reopen it to continue.",
            );
          }
        })
        .catch((error) => {
          if (!cancelled) setMessage(String(error));
        });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [applicationId, session?.id, activeProfileId]);
  useEffect(() => {
    let cancelled = false;
    if (!applicationId) return;
    readActiveApplication(applicationId, activeProfileId)
      .then((result) => {
        if (!cancelled && result?.session)
          setSession(result.session as ApplySession);
      })
      .catch(() => {
        /* Local API might not be running. */
      })
      .finally(() => {
        if (!cancelled) setActiveLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const reviewContext = {
    applicationId,
    activeProfileId,
    activeResumeId,
    profile,
    contactId,
    errors,
    session,
    reviewed,
    setTab,
    changeJob,
    setMessage,
    setApplyBusy,
    setSession,
    setReviewed,
  };
  const prepareJob = createPrepareJob(reviewContext);
  const prepareAccountSignUp = createPrepareAccountSignUp(reviewContext);
  const chooseEmployerCredentialSave = createChooseEmployerCredentialSave(reviewContext);
  const continueAfterChallenge = createContinueAfterChallenge(
    reviewContext,
    async () => {
      const job = workspace.jobs.find((item) => item.id === applicationId);
      if (!job) return;
      await createPrepareJob({ ...reviewContext, session: null })(job);
    },
  );
  const finalizeApplication = createFinalizeApplication(reviewContext);

  return {
    applicationId,
    activeLoaded,
    setActiveLoaded,
    session,
    setSession,
    applyBusy,
    setApplyBusy,
    reviewed,
    setReviewed,
    prepareJob,
    prepareAccountSignUp,
    chooseEmployerCredentialSave,
    continueAfterChallenge,
    finalizeApplication,
  };
}
