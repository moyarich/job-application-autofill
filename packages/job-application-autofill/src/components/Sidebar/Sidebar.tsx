import { useState } from "react";
import { useSidebarResize, MIN_WIDTH, MAX_WIDTH } from "./useSidebarResize";
import { NavLink, useLocation } from "react-router";
import {
  BriefcaseBusiness,
  ContactRound,
  ChevronDown,
  LayoutDashboard,
  SlidersHorizontal,
  FileText,
  FileUp,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  UserRound,
  X,
} from "lucide-react";
import "./Sidebar.css";
import { routes } from "../../routes";

const menuGroups = [
  {
    label: "Workspace",
    pages: [
      { path: routes.workspace, label: "Workspace", icon: LayoutDashboard },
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
      { path: routes.connections, label: "Connections", icon: Plug },
    ],
  },
] as const;

export function Sidebar() {
  const location = useLocation();
  const resize = useSidebarResize();
  const [menuOpen, setMenuOpen] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  // Only profile/resume selection belongs across the application and resume pages.
  // Don't propagate unrelated route parameters to other pages.
  const currentParams = new URLSearchParams(location.search);
  const pageParams = new URLSearchParams();
  for (const key of ["profile", "resume"]) {
    const value = currentParams.get(key);
    if (value) pageParams.set(key, value);
  }
  const pageSearch = pageParams.toString();
  return (
    <aside className={`sidebar${menuOpen ? " sidebar-open" : ""}${resize.collapsed ? " sidebar-collapsed" : ""}`} style={{ width: resize.collapsed ? 56 : resize.width }}>
      <div className="sidebar-header">
        <div className="brand" aria-label="job-application-autofill">
          <span className="brand-symbol" aria-hidden="true">
            <BriefcaseBusiness size={19} strokeWidth={2.2} />
          </span>
          <span className="brand-name">
            Job Application<span className="brand-light"> Autofill</span>
          </span>
        </div>
        <button
          className="sidebar-collapse"
          type="button"
          title={resize.collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={resize.collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!resize.collapsed}
          aria-controls="sidebar-content"
          onClick={resize.toggle}
        >
          {resize.collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
        <button
          className="sidebar-toggle"
          type="button"
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={menuOpen}
          aria-controls="sidebar-content"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <div id="sidebar-content" className="sidebar-content">
        <nav className="sidebar-navigation" aria-label="Main navigation">
          {menuGroups.map((group, index) => {
            const active = group.pages.some(page => page.path === location.pathname || (page.path === routes.resumes && [routes.resumeEditor, routes.resumeView].some(path => path === location.pathname)));
            const closed = closedGroups.includes(group.label) && !active;
            return (
            <div
              className="sidebar-menu-group"
              key={group.label}
              role="group"
              aria-label={group.label}
            >
              <button type="button" className="nav-label sidebar-group-toggle" aria-expanded={!closed} aria-controls={`sidebar-group-${index}`} onClick={() => setClosedGroups(previous => previous.includes(group.label) ? previous.filter(label => label !== group.label) : [...previous, group.label])} disabled={active}>
                {group.label}<ChevronDown size={14} aria-hidden="true" />
              </button>
              <ul id={`sidebar-group-${index}`} className={`sidebar-menu-list${closed ? " sidebar-group-closed" : ""}`}>
              {group.pages.map(({ path, label, icon: Icon }) => (
                <li key={path}>
                <NavLink
                  title={label}
                  aria-label={label}
                  to={{
                    pathname: path,
                    search:
                      path === routes.resumeImport
                        ? pageParams.get("profile")
                          ? `?profile=${encodeURIComponent(pageParams.get("profile")!)}`
                          : ""
                        : pageSearch,
                  }}
                  end={
                    path === routes.resumes &&
                    location.pathname !== routes.resumeEditor &&
                    location.pathname !== routes.resumeView
                  }
                  className={({ isActive }) =>
                    isActive ? "nav active" : "nav"
                  }
                  onClick={() => setMenuOpen(false)}
                >
                  <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
                </li>
              ))}
              </ul>
            </div>
          );})}
        </nav>
        <div className="sidebar-bottom">
          <span className="sidebar-privacy-dot" aria-hidden="true" />
          <span>Your workspace is saved on this device</span>
        </div>
      </div>
      <div
        className="sidebar-resize-handle"
        role="separator"
        aria-label="Resize sidebar"
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={resize.width}
        tabIndex={0}
        onPointerDown={resize.onPointerDown}
        onPointerMove={resize.onPointerMove}
        onKeyDown={resize.onKeyDown}
      />
    </aside>
  );
}
