import React from "react";
import ReactDOM from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";

import AppLayout from "./components/AppLayout";
import {
  GuestOnly,
  RequireAuth,
  RequireSetup,
  SetupOnly,
} from "./components/AuthGuards";

import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Devices from "./pages/Devices";
import Sources from "./pages/Sources";
import Onboarding from "./pages/Onboarding";
import Planning from "./pages/Planning";
import Analytics from "./pages/Analytics";
import Settings from "./pages/Settings";

import "./index.css";

ReactDOM.createRoot(
  document.getElementById("root")!
).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />

        {/* Only users without a session can access Login and Signup. */}
        <Route element={<GuestOnly />}>
          <Route
            path="/login"
            element={<Auth mode="login" />}
          />
          <Route
            path="/signup"
            element={<Auth mode="signup" />}
          />
        </Route>

        {/* A session is required for all routes below. */}
        <Route element={<RequireAuth />}>
          {/* Setup is accessible only before it has been completed. */}
          <Route element={<SetupOnly />}>
            <Route path="/onboarding" element={<Onboarding />} />
          </Route>

          {/* Main application requires a completed setup. */}
          <Route element={<RequireSetup />}>
            <Route element={<AppLayout />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/devices" element={<Devices />} />
              <Route path="/sources" element={<Sources />} />
              <Route path="/planning" element={<Planning />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
