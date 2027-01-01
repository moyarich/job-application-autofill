import type { Store } from "../types/types.ts";
import { validateResume } from "@moyarich/resume/validate";
import { decodePdfAttachment } from "./attachment.ts";
import { employerAccountIdentity } from "@moyarich/job-boards/employer-account";
import { prepareApplication } from "@moyarich/job-boards/automation";

export function accountForJob(store: Store, profileId: string, jobId: string) {
  const job = store
    .getJobList(profileId)
    .jobs.find((item) => item.id === jobId);
  if (!job) return null;
  const identity = employerAccountIdentity(job.url, job.company);
  return identity
    ? (store
        .listAccounts(profileId)
        .find(
          (account) =>
            account.provider === identity.provider &&
            account.employerKey === identity.employerKey,
        ) ?? null)
    : null;
}

export type PrepareResult =
  | { ok: false; error: string }
  | {
      ok: true;
      data: Awaited<ReturnType<typeof prepareApplication>> & {
        employerAccount: ReturnType<Store["getOrCreateEmployerAccount"]> | null;
      };
    };

export async function prepareSavedApplication(
  store: Store,
  profileId: string,
  resumeId: string | undefined,
  payload: Record<string, unknown>,
): Promise<PrepareResult> {
  const savedJob = store
    .getJobList(profileId)
    .jobs.find((job) => job.id === payload.jobId);
  if (!savedJob || savedJob.url !== payload.jobUrl)
    throw new Error("Application does not belong to the selected profile.");
  if (savedJob.resumeId && savedJob.resumeId !== resumeId)
    throw new Error(
      "The selected resume does not match this application. Reopen it with the assigned resume.",
    );
  const profile = validateResume(payload.profile);
  // The contact may have been edited after this browser tab loaded the resume.
  if (resumeId && savedJob.resumeId === resumeId) {
    const linked = store.getResumeContent(profileId, resumeId);
    if (linked.contactId && linked.profile?.contact)
      profile.contact = linked.profile.contact;
  }
  const contact = profile.contact;
  if (
    !contact.firstName.trim() ||
    !contact.lastName.trim() ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact.email)
  )
    return {
      ok: false,
      error:
        "Complete first name, last name and valid email in the resume JSON.",
    };
  if (!payload.resume)
    return {
      ok: false,
      error:
        "A PDF resume attachment is required alongside the structured resume JSON.",
    };
  if (typeof payload.resume !== "object" || Array.isArray(payload.resume))
    throw new Error("Expected a JSON object.");
  const attachment = payload.resume as Record<string, unknown>;
  if (
    typeof attachment.fileName !== "string" ||
    typeof attachment.base64 !== "string"
  )
    throw new Error("Invalid resume attachment.");
  const resume = decodePdfAttachment({
    fileName: attachment.fileName,
    base64: attachment.base64,
  });
  if (typeof payload.jobUrl !== "string" || typeof payload.jobId !== "string")
    throw new Error("Invalid application identifiers.");
  const identity = employerAccountIdentity(savedJob.url, savedJob.company);
  const employerAccount = identity
    ? store.getOrCreateEmployerAccount(profileId, identity)
    : null;
  const preference = store.getApplicationPreference(
    profileId,
    payload.jobId,
  ).preference;
  const prepared = await prepareApplication({
    applicationPreference: preference?.jobBoard
      ? { jobBoard: preference.jobBoard, data: preference.data }
      : undefined,
    jobUrl: payload.jobUrl,
    jobId: payload.jobId,
    profileId,
    profile,
    resume,
    company: savedJob.company,
    accountSetupRequired: employerAccount?.status === "setup_required",
    accountAction: savedJob.accountAction ?? "signup",
  });
  return { ok: true, data: { ...prepared, employerAccount } };
}
