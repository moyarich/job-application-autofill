import { EmployerAccountManager } from "../../components/EmployerAccountSetup/EmployerAccountManager";
import { WorkspaceHeader } from "../../components/WorkspaceHeader/WorkspaceHeader";
import { useProfileSelection } from "../../hooks/useProfileSelection";
import { PageStatus } from "../../components/PageStatus/PageStatus";

export function PageEmployerAccounts() {
  const selection = useProfileSelection();
  return (
    <PageStatus hydrated={selection.hydrated} message={selection.message} setMessage={selection.setMessage}>
      <>
        <WorkspaceHeader title="Employer accounts" />
        <EmployerAccountManager key={selection.activeProfileId} profileId={selection.activeProfileId} />
      </>
    </PageStatus>
  );
}
