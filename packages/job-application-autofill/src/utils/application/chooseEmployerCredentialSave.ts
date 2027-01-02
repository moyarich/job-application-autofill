import type { ApplicationReviewActionsContext } from "../../types/application-review-actions-context";
import { chooseEmployerCredentialSave as requestEmployerCredentialSave } from "../../api/applications";

export function createChooseEmployerCredentialSave(
  context: ApplicationReviewActionsContext,
) {
  const {
    activeProfileId,
    activeResumeId,
    session,
    setMessage,
    setApplyBusy,
    setSession,
  } = context;
  return async function chooseEmployerCredentialSave(save: boolean) {
    if (!session) return;
    setApplyBusy(true);
    try {
      const updated = await requestEmployerCredentialSave(
        session.id,
        save,
        activeProfileId,
        activeResumeId ?? undefined,
      );
      setSession(updated);
      setMessage(save ? "Employer login saved to Vaultwarden." : "Employer login was not saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the employer login.");
    } finally {
      setApplyBusy(false);
    }
  };
}
