import { Navigate, Outlet } from "react-router-dom";
import { hasAuthSession, isOnboardingComplete } from "../api/authApi";

// Client-side navigation guards provide UX only.
// Real authorization must be enforced by the server on EVERY protected API.
export function RequireAuth() {
  return hasAuthSession() ? <Outlet /> : <Navigate to="/login" replace />;
}

export function RequireSetup() {
  return isOnboardingComplete()
    ? <Outlet />
    : <Navigate to="/onboarding" replace />;
}

export function GuestOnly() {
  if (!hasAuthSession()) return <Outlet />;
  return <Navigate to={isOnboardingComplete() ? "/dashboard" : "/onboarding"} replace />;
}

export function SetupOnly() {
  if (!hasAuthSession()) return <Navigate to="/login" replace />;
  return isOnboardingComplete()
    ? <Navigate to="/dashboard" replace />
    : <Outlet />;
}
