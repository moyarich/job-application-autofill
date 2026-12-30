import { handleLlm } from "./llm.ts";
import { handleChat } from "./chat.ts";
import { handleConnections } from "./connections.ts";
import { handleApplicationPreferences } from "./application-preferences.ts";
import { handleProfiles } from "./profiles.ts";
import { handleEmployerAccounts } from "./employer-accounts.ts";
import { handleContacts } from "./contacts.ts";
import { handleResumes } from "./resumes.ts";
import { handleJobs } from "./jobs.ts";
import { handleResumeProcessing } from "./resume-processing.ts";
import { handleApplications } from "./applications.ts";
import type { RouteHandler } from "../types/types.ts";
export const routes: readonly RouteHandler[] = [
  handleConnections,
  handleApplicationPreferences,
  handleProfiles,
  handleEmployerAccounts,
  handleContacts,
  handleResumes,
  handleJobs,
  handleLlm,
  handleChat,
  handleResumeProcessing,
  handleApplications,
];
