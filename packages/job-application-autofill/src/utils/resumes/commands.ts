import type { ProfileResumeActionsContext } from "../../types/profile-resume-actions-context";
import { createSwitchResume } from "./switchResume";
import { createRenamePerson } from "./renamePerson";
import { createExportResumeVersion } from "./exportResumeVersion";
import { createOpenResume } from "./openResume";
import { createCreateResume } from "./createResume";
import { createRenameResume } from "./renameResume";
import { createRemoveResume } from "./removeResume";

/** Bind independent resume commands to a page-scoped record. */
export function createResumeCommands(
  state: Omit<
    ProfileResumeActionsContext,
    "applyBusy" | "sessionActive" | "pathname"
  >,
) {
  const context: ProfileResumeActionsContext = {
    ...state,
    applyBusy: false,
    sessionActive: false,
    pathname: window.location.pathname,
  };
  return {
    switchResume: createSwitchResume(context),
    renamePerson: createRenamePerson(context),
    exportResumeVersion: createExportResumeVersion(context),
    openResume: createOpenResume(context),
    createResume: createCreateResume(context),
    renameResume: createRenameResume(context),
    removeResume: createRemoveResume(context),
  };
}
