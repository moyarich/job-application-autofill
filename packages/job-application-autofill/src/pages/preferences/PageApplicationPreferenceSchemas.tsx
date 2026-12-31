import { useProfileSelection } from "../../hooks/useProfileSelection";
import { WorkspaceHeader } from "../../components/WorkspaceHeader/WorkspaceHeader";
import { ApplicationPreferenceSchemas } from "../../components/ApplicationPreferences/ApplicationPreferenceSchemas";

export function PageApplicationPreferenceSchemas() {
  const selection = useProfileSelection();
  return <>
    <WorkspaceHeader title="Application preference schemas" />
    {selection.hydrated && <ApplicationPreferenceSchemas key={selection.activeProfileId} profileId={selection.activeProfileId} />}
  </>;
}
