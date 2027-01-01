import { Building2, Cpu, BriefcaseBusiness, FileText, FileUp, UserRound, ContactRound, SlidersHorizontal, Plug } from "lucide-react";

/** Canonical frontend paths. Define route URLs here, not in components or actions. */
export const routes = {
  home: "/",
  applications: "/applications",
  applicationReview: "/apply/:applicationId",
  applicationViewer: "/application-viewer",
  profile: "/profile",
  contacts: "/contacts",
  resumes: "/resumes",
  resumeEditor: "/resumes/edit",
  resumeView: "/resumes/view",
  resumeImport: "/resumes/import",
  connections: "/connections",
  employerAccounts: "/employer-accounts",
  llmManagement: "/llm",
  applicationPreferences: "/application-preferences",
  applicationPreferenceSchemas: "/application-preference-schemas",
  notFound: "*",
} as const;

export const pageRoutes = [
  routes.applications,
  routes.profile,
  routes.contacts,
  routes.resumes,
  routes.resumeEditor,
  routes.resumeView,
  routes.resumeImport,
  routes.connections,
  routes.employerAccounts,
  routes.llmManagement,
  routes.applicationPreferences,
  routes.applicationPreferenceSchemas,
] as const;

export const tabRoutes: Record<string, string> = {
  applications: routes.applications,
  profile: routes.resumeEditor,
  view: routes.resumeView,
  resumes: routes.resumes,
  personal: routes.profile,
  contacts: routes.contacts,
  parser: routes.resumeImport,
  connections: routes.connections,
  employerAccounts: routes.employerAccounts,
  llmManagement: routes.llmManagement,
  preferences: routes.applicationPreferences,
  preferenceSchemas: routes.applicationPreferenceSchemas,
};

export type WorkspaceTab = keyof typeof tabRoutes;

export function tabForPath(pathname: string): WorkspaceTab {
  const entry = (Object.entries(tabRoutes) as [WorkspaceTab, string][]).find(
    ([, path]) => path === pathname,
  );
  return entry?.[0] ?? "applications";
}

export function applicationReviewPath(applicationId: string): string {
  return routes.applicationReview.replace(
    ":applicationId",
    encodeURIComponent(applicationId),
  );
}

export function resumePath(mode: "view" | "edit"): string {
  return mode === "view" ? routes.resumeView : routes.resumeEditor;
}

export function resumeSwitchPath(pathname: string): string {
  return pathname === routes.resumeEditor ||
    pathname === routes.resumeView ||
    pathname === routes.resumes
    ? pathname
    : routes.resumes;
}


/** Sidebar navigation groups using canonical route paths. */
export const menuGroups = [
  {
    label: "Job search",
    pages: [

      {
        path: routes.applications,
        label: "Applications",
        icon: BriefcaseBusiness,
      },
    ],
  },
  {
    label: "Resumes",
    pages: [
      { path: routes.resumes, label: "Manage resumes", icon: FileText },
      { path: routes.resumeImport, label: "Import resume", icon: FileUp },
    ],
  },
  {
    label: "Profile management",
    pages: [
      { path: routes.profile, label: "Profiles", icon: UserRound },
      { path: routes.contacts, label: "Contacts", icon: ContactRound },

    ],
  },
  {
    label: "Configuration",
    pages: [
      { path: routes.applicationPreferences, label: "Application preferences", icon: SlidersHorizontal },
      { path: routes.applicationPreferenceSchemas, label: "Preference schemas", icon: SlidersHorizontal },
      { path: routes.connections, label: "Connections", icon: Plug },
      { path: routes.employerAccounts, label: "Employer accounts", icon: Building2 },
      { path: routes.llmManagement, label: "LLM management", icon: Cpu },
    ],
  },
] as const;
