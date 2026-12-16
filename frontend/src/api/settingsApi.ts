import { getAuthToken } from "./authApi";
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  type SettingsData,
  type PowerUnit,
} from "../pages/userPreferences";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000")
  .replace(/\/$/, "");

export type ServerProfile = {
  id: string;
  name: string;
  email: string;
  max_power_limit_kw: number | string;
};

export type ProfileChanges = {
  name: string;
  email: string;
  max_power_limit_kw: number;
};

async function request<T>(path: string, method = "GET", body?: object): Promise<T> {
  const token = getAuthToken();
  if (!token) throw new Error("You are not signed in.");

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Cannot reach the backend server.");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (data && typeof data === "object" && "message" in data &&
        typeof data.message === "string") {
      message = data.message;
    }
    throw new Error(message);
  }
  return data as T;
}

function powerUnitKey(userId: string): string {
  return `energy-manager-power-unit:${userId}`;
}

export function applyServerProfile(
  profile: ServerProfile,
  unitOverride?: PowerUnit
): SettingsData {
  const previous = loadSettings();
  const maxPower = Number(profile.max_power_limit_kw);
  if (!Number.isFinite(maxPower) || maxPower <= 0) {
    throw new Error("The backend returned an invalid power limit.");
  }

  let preferredUnit: PowerUnit = DEFAULT_SETTINGS.powerUnit;
  try {
    const stored = localStorage.getItem(powerUnitKey(profile.id));
    if (stored === "W" || stored === "kW") {
      preferredUnit = stored;
    } else if (previous.email.toLowerCase() === profile.email.toLowerCase()) {
      preferredUnit = previous.powerUnit;
    }
  } catch {
    // Server values remain authoritative even when browser storage is unavailable.
  }

  const next: SettingsData = {
    ...previous,
    username: profile.name,
    email: profile.email,
    maxGridPowerKw: maxPower,
    powerUnit: unitOverride ?? preferredUnit,
  };

  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    localStorage.setItem(powerUnitKey(profile.id), next.powerUnit);
    // Keep the email used by per-account onboarding in sync with server changes.
    const nextEmail = profile.email.trim().toLowerCase();
    const oldEmail = sessionStorage.getItem("energy_manager_account_email");
    if (oldEmail && oldEmail !== nextEmail) {
      const oldKey = `energy-manager-onboarding-complete:${encodeURIComponent(oldEmail)}`;
      const newKey = `energy-manager-onboarding-complete:${encodeURIComponent(nextEmail)}`;
      if (localStorage.getItem(oldKey) === "true") {
        localStorage.setItem(newKey, "true");
      }
    }
    sessionStorage.setItem("energy_manager_account_email", nextEmail);
  } catch {
    // Failure to cache should not roll back a successful server update.
  }
  return next;
}

export const settingsApi = {
  getProfile(): Promise<ServerProfile> {
    return request<ServerProfile>("/api/auth/me");
  },
  async updateProfile(changes: ProfileChanges): Promise<ServerProfile> {
    const result = await request<{ message: string; user: ServerProfile }>(
      "/api/auth/settings", "PATCH", changes
    );
    return result.user;
  },
  async changePassword(
  currentPassword: string,
  newPassword: string
): Promise<{ message: string }> {
  const result = await request<{ message: string; token?: string }>(
    "/api/auth/password",
    "PATCH",
    {
      currentPassword,
      newPassword,
    }
  );

  if (result.token) {
    sessionStorage.setItem("energy_manager_token", result.token);
  }

  return { message: result.message };
},
};
