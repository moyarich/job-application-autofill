import { createBrowserRouter, Navigate } from "react-router";
import { RouterProvider } from "react-router/dom";
import { App } from "./App";
import { ApplicationViewer } from "./components/ApplicationViewer/ApplicationViewer";
import { routes, pageRoutes } from "./routes";

import { PageRegister } from "./pages/register/PageRegister";

import { PageLogin } from "./pages/login/PageLogin";

import { WorkspaceGate } from "./components/WorkspaceGate";

import { PageChangePassword } from "./pages/account/PageChangePassword";

export const router = createBrowserRouter([
  { path: routes.changePassword, element: <PageChangePassword /> },
  { path: routes.login, element: <PageLogin /> },
  { path: routes.register, element: <PageRegister /> },
  { path: routes.applicationViewer, element: <WorkspaceGate><ApplicationViewer /></WorkspaceGate> },
  { path: routes.home, element: <Navigate to={routes.applications} replace /> },
  ...pageRoutes.map((path) => ({ path, element: <WorkspaceGate><App /></WorkspaceGate> })),
  { path: routes.applicationReview, element: <WorkspaceGate><App /></WorkspaceGate> },
  {
    path: routes.notFound,
    element: <Navigate to={routes.applications} replace />,
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
