
import { getAuthToken } from "./authApi";

export type DashboardOutage = {
  is_active: boolean;
  start: string;
  end: string;
  starts_in_minutes: number;
  ends_in_minutes: number | null;
  duration_minutes: number;
};

export type DashboardSummary = {
  active_devices: number;
  total_power_watts: number;
  total_power_kw: number;
  battery_reserve_wh: number;
  battery_reserve_kwh: number;
  savings: { cost_uah: number; energy_kwh: number } | null;
  last_schedule: {
    id: string;
    strategy: string;
    schedule_date: string;
    total_energy_kwh: number;
    total_cost_uah: number;
    created_at: string;
  } | null;
  next_outage: DashboardOutage | null;
  generated_at: string;
};

export type DashboardNotifications = {
  next_outage: DashboardOutage | null;
  warn_before_minutes: number;
  should_warn: boolean;
  critical_devices: Array<{
    id: string;
    title: string;
    power_watts: number;
  }>;
  generated_at: string;
};

const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

async function getDashboardData<T>(
  path: string,
  signal?: AbortSignal
): Promise<T> {
  const token = getAuthToken();

  if (!token) {
    throw new Error("You are not signed in.");
  }

  const response = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      data &&
      typeof data === "object" &&
      "message" in data &&
      typeof data.message === "string"
        ? data.message
        : null;

    throw new Error(
      message ?? `Dashboard API failed (${response.status}).`
    );
  }

  if (!data || typeof data !== "object") {
    throw new Error("Invalid dashboard response.");
  }

  return data as T;
}

export const dashboardApi = {
  getSummary: (signal?: AbortSignal) =>
    getDashboardData<DashboardSummary>(
      "/api/dashboard/summary",
      signal
    ),

  getNotifications: (signal?: AbortSignal) =>
    getDashboardData<DashboardNotifications>(
      "/api/dashboard/notifications",
      signal
    ),
};
