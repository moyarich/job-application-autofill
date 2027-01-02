export { checkVault, clearVaultSession, vaultMode, VaultError, configureVaultConnectionResolver, setTemporaryVaultConnection, validateVaultConnection, verifyVaultConnection } from "./credential-store.ts";
import {
  workdayOptions,
  acceptWorkdayCookies,
  advanceWorkday,
} from "./boards/workday/automatic.ts";
import {
  chooseRegistrationCredentialSave,
  flushRegistrationCredentials,
  observeRegistration,
  registrationVaultState,
} from "./registration-observer.ts";
import { employerAccountIdentity } from "./employer-account.ts";
import { credentialKey, workdayAccountAction, vaultEnabled } from "./credential-store.ts";
import { captureEmployerAnswers } from "./answer-capture.ts";
import { resumeToPlainText } from "./resume-text.ts";
import { chromium } from "playwright";
import { openSessionDisplay } from "./session-display.ts";
import type { Browser, BrowserContext, Page } from "playwright";
import type { Resume } from "@moyarich/resume";
import type { ApplicationQuestion } from "./index.ts";
import { prepareRegistration } from "./handlers/registration.ts";
import { prepareSignIn } from "./handlers/sign-in.ts";
import {
  automateCurrentStep,
  listJobSiteMenu,
  executeJobSiteMenuItem,
} from "./core/orchestrator.ts";
import { detectCurrentPage } from "./core/state-machine.ts";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { adapterForUrl, formState } from "./index.ts";
import {
  prepareEmployerSignUp,
  type AccountSetupResult,
} from "./account-sign-up.ts";

type ResumeAttachment = { fileName: string; buffer: Buffer };
type ApplicationSession = {
  id: string;
  jobId: string;
  profileId: string;
  accountId?: string;
  url: string;
  browser: Browser;
  display?: Awaited<ReturnType<typeof openSessionDisplay>>;
  context: BrowserContext;
  page: Page;
  directory: string;
  state: string;
  message: string;
  screenshot: string | null;
  filled: string[];
  missing: string[];
  profile: Resume;
  applicationPreference?: import("./types.ts").JobSiteStepContext["applicationPreference"];
  pendingResume: ResumeAttachment | null;
  resumeFile?: string;
  resumeUploadUrls?: string[];
  ats: string;
  questions: ApplicationQuestion[];
  loginAttempted?: boolean;
  signupPrepared?: AccountSetupResult;
  pauseRequested?: boolean;
  running?: boolean;
  currentAction?: string | null;
  processedSteps?: Record<string, "processed" | "needs_review">;
};
type ApplicationPreparation = {
  jobUrl: string;
  jobId: string;
  profileId?: string;
  accountId?: string;
  profile: Resume;
  applicationPreference?: import("./types.ts").JobSiteStepContext["applicationPreference"];
  resume?: ResumeAttachment;
  launchBrowser?: () => Promise<Browser>;
  accountSetupRequired?: boolean;
  accountAction?: "signup" | "login";
  company?: string;
};

const sessions = new Map<string, ApplicationSession>();
const launchingJobs = new Set<string>();
const applicationListeners = new Map<string, Set<() => void>>();

/** Server push: a viewer only listens to its own active application session. */
export function subscribeApplication(
  id: string,
  listener: () => void,
  accountId?: string,
): () => void {
  requireOwnedSession(id, accountId);
  const listeners = applicationListeners.get(id) ?? new Set<() => void>();
  listeners.add(listener);
  applicationListeners.set(id, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) applicationListeners.delete(id);
  };
}

function emitApplication(id: string) {
  for (const listener of applicationListeners.get(id) ?? []) listener();
}

const SUCCESS =
  /(?:thank you for (?:your )?appl(?:y|ication)|application (?:has been )?(?:submitted|received)|successfully (?:submitted|applied)|we(?:'ve| have) received your application)/i;

export function validateUrl(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    !adapterForUrl(url.toString()) ||
    url.username ||
    url.password
  )
    throw new Error("Enter an HTTPS job URL from a supported job board.");
  return url.toString();
}

export function isSubmissionConfirmed(text: string) {
  return SUCCESS.test(text);
}

function status(session: ApplicationSession) {
  return {
    id: session.id,
    jobId: session.jobId,
    profileId: session.profileId,
    state: session.state,
    url: session.url,
    message: session.message,
    screenshot: session.screenshot,
    reviewUrl: process.env.BROWSER_REVIEW_URL || null,
    filled: session.filled,
    missing: session.missing,
    ats: session.ats,
    questions: session.questions || [],
    signupPrepared: session.signupPrepared ?? null,
    vaultState: registrationVaultState(session.page),
    paused: Boolean(session.pauseRequested),
    running: Boolean(session.running),
    currentAction: session.currentAction ?? null,
  };
}

export function getActiveApplication(
  jobId?: string | null,
  profileId = "00000000-0000-4000-8000-000000000001",
  accountId?: string,
) {
  if (!accountId) throw new Error("Authenticated account identifier required.");
  pruneClosedSessions();
  const session = [...sessions.values()].find(
    (item) => item.accountId === accountId && item.profileId === profileId && (!jobId || item.jobId === jobId),
  );
  return session ? status(session) : null;
}

function pruneClosedSessions() {
  for (const session of sessions.values()) {
    if (
      (typeof session.page.isClosed === "function" &&
        session.page.isClosed()) ||
      (typeof session.browser.isConnected === "function" &&
        !session.browser.isConnected())
    )
      void closeApplication(session.id, session.accountId);
  }
}

async function populateSession(session: ApplicationSession) {
  const adapter = adapterForUrl(session.page.url());
  if (!adapter)
    throw new Error("Return to the supported employer application.");
  const outcome = await automateCurrentStep(
    {
      page: session.page,
      profile: session.profile,
      applicationPreference: session.applicationPreference,
      expectedHost: new URL(session.url).hostname,
      directory: session.directory,
      pendingResume: session.pendingResume,
      resumeFile: session.resumeFile,
      resumeUploadUrls: session.resumeUploadUrls,
      onStep: (stepId) => {
        session.currentAction =
          adapter.menuItems?.find((item) => item.stepId === stepId)?.label ??
          stepId;
        emitApplication(session.id);
      },
      onStepResult: (stepId, missing) => {
        (session.processedSteps ??= {})[stepId] = missing.length
          ? "needs_review"
          : "processed";
        emitApplication(session.id);
      },
    },
    adapter,
  );
  if (outcome.detection.kind !== "application") {
    throw new Error("The employer application is not ready for autofill.");
  }
  session.filled = outcome.filled;
  session.missing = outcome.missing;
  session.pendingResume = outcome.pendingResume;
  session.resumeFile = outcome.resumeFile;
  session.resumeUploadUrls = outcome.resumeUploadUrls;
  session.questions = outcome.questions;
  emitApplication(session.id);
}

/** Pause at the next safe automation boundary without closing the employer browser. */
export function pauseApplication(id: string, accountId?: string) {
  const session = requireOwnedSession(id, accountId);
  if (["submitted", "submission_unverified"].includes(session.state))
    throw new Error("Application submission has already been attempted.");
  session.pauseRequested = true;
  session.state = "paused";
  session.message =
    "Automation paused. Make changes in the employer browser, then continue.";
  emitApplication(id);
  return status(session);
}

/** Only actions explicitly declared by the current site's adapter are visible. */
export async function getApplicationMenu(id: string, accountId?: string) {
  const session = requireOwnedSession(id, accountId);
  const adapter = adapterForUrl(session.page.url());
  if (!adapter) return [];
  return listJobSiteMenu(
    {
      page: session.page,
      profile: session.profile,
      applicationPreference: session.applicationPreference,
      expectedHost: new URL(session.url).hostname,
      directory: session.directory,
      pendingResume: session.pendingResume,
      processedSteps: session.processedSteps,
      resumeFile: session.resumeFile,
      resumeUploadUrls: session.resumeUploadUrls,
    },
    adapter,
  );
}

/** A menu click invokes exactly one site-owned step; it never submits. */
export async function runApplicationMenuItem(id: string, itemId: string, accountId?: string) {
  requireOwnedSession(id, accountId);
  return withRunningSession(id, () =>
    runApplicationMenuItemInternal(id, itemId),
  );
}

async function runApplicationMenuItemInternal(id: string, itemId: string) {
  const session = sessions.get(id);
  if (
    !session ||
    !["ready_for_review", "login_required", "manual_intervention"].includes(
      session.state,
    )
  )
    throw new Error("Application session is not ready for this action.");
  const adapter = adapterForUrl(session.page.url());
  if (!adapter) throw new Error("Return to the employer application first.");
  session.currentAction = adapter.menuItems?.find(
    (item) => item.id === itemId,
  )?.label;
  emitApplication(id);
  const outcome = await executeJobSiteMenuItem(
    {
      page: session.page,
      profile: session.profile,
      applicationPreference: session.applicationPreference,
      expectedHost: new URL(session.url).hostname,
      directory: session.directory,
      pendingResume: session.pendingResume,
      onStepResult: (stepId, missing) => {
        (session.processedSteps ??= {})[stepId] = missing.length
          ? "needs_review"
          : "processed";
      },
      resumeFile: session.resumeFile,
      resumeUploadUrls: session.resumeUploadUrls,
    },
    adapter,
    itemId,
  );
  session.filled = [...new Set([...session.filled, ...outcome.filled])];
  session.missing = [...new Set([...session.missing, ...outcome.missing])];
  session.questions = outcome.questions.length
    ? outcome.questions
    : session.questions;
  session.pendingResume = outcome.pendingResume;
  session.resumeFile = outcome.resumeFile;
  session.resumeUploadUrls = outcome.resumeUploadUrls;
  session.state = session.pauseRequested ? "paused" : "ready_for_review";
  session.message =
    "Selected employer step processed. Review the fields before submitting.";
  return status(session);
}

async function automaticSteps(session: ApplicationSession) {
  if (
    session.ats !== "workday" ||
    !workdayOptions(session.applicationPreference, session.url).apply
  )
    return false;
  const page = session.page;
  try {
    await flushRegistrationCredentials(page);
    if (registrationVaultState(page) === "pending") {
      session.state = "login_required";
      session.message =
        "Waiting for confirmation of the signed-in Workday account before saving to the vault.";
      return true;
    }
    const result = await advanceWorkday(
      session,
      () => populateSession(session),
      () => flushRegistrationCredentials(page),
    );
    if (result !== "attempted") return false;
    const text = await page
      .locator("body")
      .innerText()
      .catch(() => "");
    session.state =
      new URL(page.url()).origin === new URL(session.url).origin &&
      isSubmissionConfirmed(text)
        ? "submitted"
        : "submission_unverified";
    session.message =
      session.state === "submitted"
        ? "Workday confirmed the application."
        : "Verify submission in Candidate Home before retrying.";
  } catch (error) {
    session.state =
      (error as NodeJS.ErrnoException).code === "EEXIST"
        ? "submission_unverified"
        : "paused";
    session.message =
      session.state === "paused"
        ? "Workday automation paused. Check the form and vault, then resume."
        : "Submission was already attempted. Check Candidate Home.";
  }
  emitApplication(session.id);
  return true;
}

export async function continueApplication(
  id: string,
  profile?: Resume,
  preference?: ApplicationSession["applicationPreference"] | null,
  accountId?: string,
) {
  requireOwnedSession(id, accountId);
  return withRunningSession(id, () => {
    if (preference !== undefined)
      sessions.get(id)!.applicationPreference = preference ?? undefined;
    return continueApplicationInternal(id, profile);
  });
}

async function withRunningSession(
  id: string,
  run: () => Promise<ReturnType<typeof status>>,
) {
  const session = sessions.get(id);
  if (!session) throw new Error("Unknown or expired application session.");
  if (session.running)
    throw new Error("Automation is already running for this application.");
  session.running = true;
  emitApplication(id);
  try {
    await run();
  } finally {
    session.running = false;
    session.currentAction = null;
    emitApplication(id);
  }
  return status(session);
}

async function continueApplicationInternal(id: string, profile?: Resume) {
  const session = sessions.get(id);
  if (
    !session ||
    ![
      "paused",
      "manual_intervention",
      "login_required",
      "ready_for_review",
    ].includes(session.state)
  )
    throw new Error("This session cannot be resumed.");
  await flushRegistrationCredentials(session.page);
  session.pauseRequested = false;
  emitApplication(id);
  if (profile) session.profile = resumeToPlainText(profile);
  if (!adapterForUrl(session.page.url())) {
    session.state = "login_required";
    session.message =
      "Complete login in the browser viewer and return to the employer application before continuing.";
    return status(session);
  }
  const adapter = adapterForUrl(session.page.url());
  if (adapter) await prepareSignIn(adapter, session).catch(() => {});
  const text = (
    await session.page
      .locator("body")
      .innerText()
      .catch(() => "")
  ).slice(0, 20000);
  const pageDetection = adapter
    ? await detectCurrentPage(
        session.page,
        adapter,
        new URL(session.url).hostname,
      )
    : null;
  const detected =
    pageDetection?.kind === "challenge"
      ? "manual_intervention"
      : pageDetection?.kind === "external" ||
          pageDetection?.kind === "registration" ||
          pageDetection?.kind === "sign_in"
        ? "login_required"
        : formState(text, session.page.url());
  if (detected !== "ready_for_review") {
    session.state = detected;
    const providerError = adapter?.loginFailureMessage?.(text);
    session.message =
      detected === "login_required"
        ? (providerError ??
          "Complete employer sign-in, email verification, or SSO in the browser viewer; registration credentials are saved only after confirmed account creation when the vault is enabled.")
        : "Complete the security challenge manually in the browser viewer.";
    return status(session);
  }
  await flushRegistrationCredentials(session.page);
  await populateSession(session);
  if (await automaticSteps(session)) return status(session);
  if (adapter?.missingRequiredFields) {
    const required = await adapter.missingRequiredFields(session.page);
    session.missing = [
      ...new Set([
        ...session.missing,
        ...required.map((name) => "required: " + name),
      ]),
    ];
  }
  session.state = session.pauseRequested ? "paused" : "ready_for_review";
  session.message = session.pauseRequested
    ? "Automation paused. Resume autofill when ready."
    : session.missing.some((name) => name.startsWith("required:"))
      ? `${adapter?.label ?? "The employer"} requires additional information. Complete the listed fields in the employer viewer.`
      : "Current page autofill finished. Review the fields, then continue in the employer viewer when ready.";
  await refreshScreenshot(id, {}, session.accountId);
  return status(session);
}

export async function prepareApplicationAccount(
  id: string,
  company: string,
  password?: string,
  accountId?: string,
) {
  const session = requireOwnedSession(id, accountId);
  if (!adapterForUrl(session.page.url()))
    throw new Error("Open the supported employer application first.");
  if (
    password !== undefined &&
    (typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128)
  )
    throw new Error("Account password must contain 8–128 characters.");
  const adapter = adapterForUrl(session.url);
  if (adapter?.id === "workday") {
    const current = await detectCurrentPage(session.page, adapter, new URL(session.url).hostname);
    if (current.kind === "challenge") {
      session.state = "manual_intervention";
      session.message = "Complete the Workday security check in the browser viewer, then retry account setup.";
      return status(session);
    }
    if (current.kind !== "external" && /\/details\//i.test(new URL(current.url).pathname))
      await adapter.openApplication?.(session.page);
  }
  // The destination is compared to the original employer's exact tenant host.
  const result = await prepareRegistration(
    session.page,
    session.url,
    company,
    session.profile,
    {
      communications: workdayOptions(session.applicationPreference, session.url)
        .communications,
      openRegistration: true,
      password,
      submitConfigured: true,
      profileId: session.profileId,
      accountId: session.accountId,
    },
  );
  session.signupPrepared = result;
  emitApplication(id);
  if (result.state === "manual_required") {
    session.state = "login_required";
    session.message =
      "Account fields prepared. Review the signup form and finish terms, verification, and submission in the employer browser.";
  } else if (result.state === "unavailable") {
    session.message =
      "Account automation was stopped because the browser is no longer on the employer's application host.";
  } else {
    session.message =
      "No registration form was found. Continue in the employer browser or sign in to an existing account.";
  }
  await refreshScreenshot(id, {}, session.accountId).catch(() => {});
  return status(session);
}

export async function saveApplicationRegistrationCredentials(
  id: string,
  save: boolean,
  accountId?: string,
) {
  const session = requireOwnedSession(id, accountId);
  await chooseRegistrationCredentialSave(session.page, save);
  emitApplication(id);
  return status(session);
}

/** Read application-specific text answers directly from the employer's form. */
export async function snapshotEmployerAnswers(id: string, accountId?: string) {
  const session = requireOwnedSession(id, accountId);
  if (
    !adapterForUrl(session.page.url()) ||
    new URL(session.page.url()).hostname !== new URL(session.url).hostname
  )
    throw new Error(
      "Return to the employer application before saving answers.",
    );
  return captureEmployerAnswers(session.page);
}

export async function answerApplicationQuestions(
  id: string,
  answers: Record<string, string>,
  accountId?: string,
) {
  const session = requireOwnedSession(id, accountId);
  if (!session || session.state !== "ready_for_review")
    throw new Error(
      "Finish sign-in and prepare the application before answering questions.",
    );
  validateUrl(session.page.url());
  const adapter = adapterForUrl(session.page.url());
  if (!adapter?.answerQuestions || !adapter.discoverQuestions) {
    throw new Error(
      "This job site has no configured screening-answer handler.",
    );
  }
  const result = await adapter.answerQuestions(session.page, answers);
  session.questions = await adapter.discoverQuestions(session.page);
  emitApplication(id);
  session.message = result.unresolved.length
    ? "Some answers need manual attention in the browser viewer."
    : "Supplied answers were filled. Review their exact selections in the browser viewer.";
  await refreshScreenshot(id, {}, session.accountId).catch(() => {});
  return { ...status(session), answerResult: result };
}

export async function prepareApplication({
  jobUrl,
  jobId,
  profileId = "00000000-0000-4000-8000-000000000001",
  accountId,
  profile,
  applicationPreference,
  resume,
  launchBrowser,
  accountSetupRequired = false,
  accountAction,
  company = "",
}: ApplicationPreparation) {
  const url = validateUrl(jobUrl);
  const adapter = adapterForUrl(url);
  if (typeof jobId !== "string" || !jobId.trim())
    throw new Error("A job identifier is required.");
  const identity = employerAccountIdentity(url, company);
  if (vaultEnabled(accountId) && identity) credentialKey(profileId, identity, accountId);
  if (!accountId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(accountId))
    throw new Error("Authenticated account identifier required.");
  const sessionKey = JSON.stringify([accountId, profileId, jobId]);
  pruneClosedSessions();
  if (
    launchingJobs.has(sessionKey) ||
    [...sessions.values()].some(
      (item) => item.accountId === accountId && item.profileId === profileId && item.jobId === jobId,
    )
  )
    throw new Error("This application already has an open browser session.");
  launchingJobs.add(sessionKey);
  let browser: Browser | undefined;
  let display: Awaited<ReturnType<typeof openSessionDisplay>> | undefined;
  let directory: string | undefined;
  let id: string | undefined;
  try {
    id = randomUUID();
    directory = await mkdtemp(join(tmpdir(), "moya-apply-"));
    if (launchBrowser) browser = await launchBrowser();
    else if (process.env.JAA_PRIVATE_DISPLAY === "true") {
      display = await openSessionDisplay();
      browser = await chromium.launch({
        headless: false,
        env: { ...process.env, DISPLAY: display.display, XAUTHORITY: display.authority },
      });
    } else browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: false,
    });
    const page = await context.newPage();
    const session: ApplicationSession = {
      id,
      jobId,
      profileId,
      accountId,
      url,
      browser,
      display,
      context,
      page,
      directory,
      state: "preparing",
      message: "",
      screenshot: null,
      filled: [],
      missing: [],
      profile: resumeToPlainText(profile),
      applicationPreference,
      pendingResume: resume ?? null,
      ats: adapter?.id || "unknown",
      questions: [],
    };
    sessions.set(id, session);
    emitApplication(id);
    if (typeof page.on === "function") {
      // Browser navigation (including same-document navigation) updates the
      // React steps menu without a one-second status polling loop.
      page.on("framenavigated", (frame) => {
        if (frame === page.mainFrame()) emitApplication(session.id);
      });
      page.on("close", () => {
        void closeApplication(session.id, session.accountId);
      });
    }
    if (typeof browser.on === "function")
      browser.on("disconnected", () => {
        void closeApplication(session.id, session.accountId);
      });

    if (identity && vaultEnabled(accountId)) {
      await observeRegistration(page, profileId, identity, accountId);
    }
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    // Account sign-in/SSO may redirect to an identity provider. Do not
    // autofill anything outside the supported ATS domain.
    await page.waitForTimeout(1000);
    if (!adapterForUrl(page.url())) {
      session.state = "login_required";
      session.message =
        "Sign in manually in the viewer and return to the supported employer application; never provide passwords to the dashboard.";
      return status(session);
    }
    if (
      identity?.provider === "workday" &&
      workdayOptions(applicationPreference, url).acceptCookies
    )
      await acceptWorkdayCookies(page, url);
    if (adapter?.id === "workday" &&
        (await detectCurrentPage(page, adapter, new URL(url).hostname)).kind === "challenge") {
      session.state = "manual_intervention";
      session.message = "Complete the Workday security check in the browser viewer, then retry account setup or resume autofill.";
      return status(session);
    }
    if (adapter?.openApplication)
      await adapter.openApplication(page).catch(() => {});
    const vaultSignup = identity?.provider === "workday" && vaultEnabled(accountId);
    if (vaultSignup) {
      accountAction = await workdayAccountAction(profileId, identity, accountAction, accountId);
    }
    if (accountAction !== "signup" && adapter?.helpSignIn) {
      try {
        await prepareSignIn(adapter, session);
      } catch (error) {
        if (vaultSignup) {
          session.state = "login_required";
          session.message =
            error instanceof Error && error.message.includes("vault")
              ? "Check Vaultwarden in Connections and resume autofill."
              : "Workday sign-in did not finish. Check the employer browser before retrying.";
          return status(session);
        }
      }
    }
    if (
      (accountAction === "signup" ||
        (!accountAction && accountSetupRequired)) &&
      company
    ) {
      session.signupPrepared = await prepareEmployerSignUp(
        page,
        url,
        company,
        profile,
        {
          openRegistration:
            accountAction === "signup" ||
            (Boolean(adapter?.accountCredentials?.(page.url())) &&
              formState(
                await page
                  .locator("body")
                  .innerText()
                  .catch(() => ""),
                page.url(),
              ) === "login_required"),
          communications: workdayOptions(applicationPreference, url)
            .communications,
          submitConfigured: true,
          profileId,
          accountId,
        },
      ).catch((error) => {
        if (vaultSignup) throw error;
        return { state: "not_required" as const, filled: [], missing: [] };
      });
    }
    if (session.signupPrepared?.submitted && adapter?.helpSignIn) {
      await prepareSignIn(adapter, session).catch(() => {});
    }
    const text = (
      await page
        .locator("body")
        .innerText()
        .catch(() => "")
    ).slice(0, 20000);
    const state = formState(text, page.url());
    if (state !== "ready_for_review") {
      session.state = state;
      session.message =
        state === "login_required"
          ? session.signupPrepared?.state === "manual_required"
            ? session.signupPrepared.credentialSource === "none"
              ? "Email filled. No usable configured password was available for this employer."
              : "Account details filled. Complete any verification shown in the employer browser."
            : "Complete employer account sign-in or verification manually in the interactive browser viewer."
          : "Complete the security challenge manually in the interactive browser viewer.";
      return status(session);
    }

    try {
      await flushRegistrationCredentials(page);
    } catch {
      session.state = "login_required";
      session.message =
        "Vault save failed. Check Bitwarden and resume autofill in this session.";
      return status(session);
    }
    await populateSession(session);
    if (await automaticSteps(session)) return status(session);
    session.state = "ready_for_review";
    emitApplication(id);
    session.message =
      "Fields prepared. Inspect the real employer form, complete missing questions and verify the destination before submitting.";
    await refreshScreenshot(id, {}, session.accountId);
    return status(session);
  } catch (error) {
    if (id && sessions.has(id)) await closeApplication(id, accountId);
    else {
      if (browser) await browser.close().catch(() => {});
      await display?.close().catch(() => {});
      if (directory)
        await rm(directory, { recursive: true, force: true }).catch(() => {});
    }
    throw error;
  } finally {
    launchingJobs.delete(sessionKey);
  }
}

function requireOwnedSession(id: string, accountId?: string) {
  const session = sessions.get(id);
  if (!accountId || !session || session.accountId !== accountId)
    throw new Error("Unknown or expired application session.");
  return session;
}

export function getApplication(id: string, accountId?: string) {
  pruneClosedSessions();
  return status(requireOwnedSession(id, accountId));
}

/** Observe manual employer navigation without running autofill or submitting. */
export async function refreshApplicationState(id: string, accountId?: string) {
  pruneClosedSessions();
  const session = requireOwnedSession(id, accountId);
  await flushRegistrationCredentials(session.page);
  if (
    session.running ||
    session.pauseRequested ||
    ["preparing", "submitted", "submission_unverified"].includes(session.state)
  )
    return status(session);
  const adapter = adapterForUrl(session.page.url());
  if (!adapter) return status(session);
  const detection = await detectCurrentPage(
    session.page,
    adapter,
    new URL(session.url).hostname,
  );
  const next =
    detection.kind === "application"
      ? "ready_for_review"
      : detection.kind === "challenge"
        ? "manual_intervention"
        : "login_required";
  if (session.state !== next) {
    session.state = next;
    emitApplication(id);
    session.message =
      next === "ready_for_review"
        ? "Employer application is open. Continue automation for the current page."
        : next === "manual_intervention"
          ? "Complete the security challenge in the employer browser."
          : "Complete sign-in on the employer website, then continue.";
  }
  return status(session);
}

/** User-triggered clipboard insertion; text is neither persisted nor included in status. */
export async function pasteApplicationText(id: string, text: unknown, accountId?: string) {
  const session = requireOwnedSession(id, accountId);
  if (typeof text !== "string" || text.length > 100000)
    throw new Error("Invalid clipboard text.");
  if (
    !adapterForUrl(session.page.url()) ||
    new URL(session.page.url()).hostname !== new URL(session.url).hostname
  )
    throw new Error("Return to the employer application before pasting.");
  await session.page.bringToFront();
  const editable = await session.page.evaluate(() => {
    const field = document.activeElement;
    if (!(field instanceof HTMLElement)) return false;
    if (field.isContentEditable) return true;
    if (field instanceof HTMLTextAreaElement)
      return !field.disabled && !field.readOnly;
    if (field instanceof HTMLInputElement)
      return (
        !field.disabled &&
        !field.readOnly &&
        [
          "text",
          "email",
          "password",
          "search",
          "tel",
          "url",
          "number",
        ].includes(field.type)
      );
    return false;
  });
  if (!editable)
    throw new Error(
      "Select an editable field in the employer page, then paste again.",
    );
  await session.page.keyboard.insertText(text);
  return { pasted: true };
}

export async function refreshScreenshot(
  id: string,
  { focus = false }: { focus?: boolean } = {},
  accountId?: string,
) {
  const session = requireOwnedSession(id, accountId);
  if (focus) await session.page.bringToFront();
  const path = join(session.directory, "screenshot.png");
  await session.page.screenshot({ path, fullPage: false });
  session.screenshot = "/api/apply/" + id + "/screenshot";
  return status(session);
}

/** Server-only endpoint lookup. Never serialize the socket path to clients. */
export function getApplicationVncSocket(id: string, accountId: string): string {
  pruneClosedSessions();
  const session = requireOwnedSession(id, accountId);
  const socket = session.display?.vncSocket;
  if (!socket || !session.browser.isConnected())
    throw new Error("Interactive viewer unavailable.");
  return socket;
}

export async function readApplicationScreenshot(id: string, accountId: string) {
  const session = requireOwnedSession(id, accountId);
  return readFile(join(session.directory, "screenshot.png"));
}

export async function submitApplication(id: string, accountId?: string) {
  const session = requireOwnedSession(id, accountId);
  // No session-owned interactive desktop is provisioned yet.
  if (process.env.CONTAINER_MODE === "true")
    throw new Error("Final submission requires an isolated interactive browser viewer.");
  if (session.state !== "ready_for_review")
    throw new Error("Application is not ready for submission.");
  const page = session.page;
  await flushRegistrationCredentials(page);
  const pageText = (
    await page
      .locator("body")
      .innerText()
      .catch(() => "")
  ).slice(0, 16000);
  if (formState(pageText, page.url()) !== "ready_for_review")
    throw new Error("Sign-in or security verification is still pending.");
  // VNC allows manual navigation. Never click Submit on an unrelated page.
  validateUrl(page.url());
  const button = page
    .getByRole("button", {
      name: /^(submit application|submit|send application|apply)$/i,
    })
    .first();
  if (!(await button.isVisible()) || !(await button.isEnabled()))
    throw new Error(
      "No enabled final submission button found. Complete site-specific questions manually.",
    );
  await button.click({ timeout: 5000 });
  await page
    .waitForLoadState("domcontentloaded", { timeout: 7000 })
    .catch(() => {});
  const text = (
    await page
      .locator("body")
      .innerText({ timeout: 5000 })
      .catch(() => "")
  ).slice(0, 12000);
  session.state = isSubmissionConfirmed(text)
    ? "submitted"
    : "submission_unverified";
  emitApplication(id);
  session.message =
    session.state === "submitted"
      ? "The employer page displays an application confirmation. Verify any follow-up steps."
      : "Submit was clicked but no employer confirmation was detected. Check the employer website; do not assume submission succeeded or retry blindly.";
  await refreshScreenshot(id, {}, session.accountId).catch(() => {});
  return status(session);
}

export async function closeApplication(id: string, accountId?: string) {
  if (!sessions.has(id)) return;
  const session = requireOwnedSession(id, accountId);
  sessions.delete(id);
  emitApplication(id);
  applicationListeners.delete(id);
  await session.browser.close().catch(() => {});
  await session.display?.close().catch(() => {});
  await rm(session.directory, { recursive: true, force: true }).catch(() => {});

}
