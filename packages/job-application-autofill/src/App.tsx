import { PageEmployerAccounts } from "./pages/accounts/PageEmployerAccounts";
import { PageLlmManagement } from "./pages/llm/PageLlmManagement";
import { PageConnections } from "./pages/connections/PageConnections";
import { PageApplicationPreferenceSchemas } from "./pages/preferences/PageApplicationPreferenceSchemas";
import { PageApplicationPreferences } from "./pages/preferences/PageApplicationPreferences";
import "./App.css";
import { GlobalChat } from "./components/GlobalChat/GlobalChat";
import { PendingSaves } from "./hooks/PendingSaves";
import { useLocation, useParams } from "react-router";
import { menuGroups, routes, tabForPath } from "./routes";
import { Sidebar } from "./components/Sidebar/Sidebar";
import { PageApplications } from "./pages/applications/PageApplications";
import { PageApplicationReview } from "./pages/applications/PageApplicationReview";
import { PageResumes } from "./pages/resumes/PageResumes";
import { PageResumeEditor } from "./pages/resumes/PageResumeEditor";
import { PageResumeView } from "./pages/resumes/PageResumeView";
import { PageResumeImport } from "./pages/resumes/PageResumeImport";
import { PageProfile } from "./pages/profile/PageProfile";
import { PageContacts } from "./pages/contacts/PageContacts";

export function App() {
  const location = useLocation();
  const applicationId = useParams().applicationId ?? null;
  const tab = tabForPath(location.pathname);

  return (
    <PendingSaves>
      <div className={applicationId ? "app application-page" : "app"}>
        <Sidebar menuGroups={menuGroups} routes={routes} />
        <main className="main">
          {applicationId ? (
            <PageApplicationReview />
          ) : tab === "employerAccounts" ? (
            <PageEmployerAccounts />
          ) : tab === "llmManagement" ? (
            <PageLlmManagement />
          ) : tab === "connections" ? (
            <PageConnections />
          ) : tab === "preferenceSchemas" ? (
            <PageApplicationPreferenceSchemas />
          ) : tab === "preferences" ? (
            <PageApplicationPreferences />
          ) : tab === "applications" ? (
            <PageApplications />
          ) : tab === "parser" ? (
            <PageResumeImport />
          ) : tab === "view" ? (
            <PageResumeView />
          ) : tab === "resumes" ? (
            <PageResumes />
          ) : tab === "personal" ? (
            <PageProfile />
          ) : tab === "contacts" ? (
            <PageContacts />
          ) : (
            <PageResumeEditor />
          )}
        </main>
        <GlobalChat />
      </div>
    </PendingSaves>
  );
}
