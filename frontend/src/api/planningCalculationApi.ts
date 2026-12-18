import { getAuthToken } from "./authApi";

// Backend v1 response. This endpoint uses different field names from
// the existing frontend mathChartAdapter.ts.
export type BackendPlanningHour = {
  hour: number;
  gridLoadKw: number;
  baselineGridLoadKw: number;
  batteryChargeWh?: number;
};

export type BackendPlanningResult = {
  mathEngineReady: boolean;
  persisted: boolean;
  schedule: { hourly: BackendPlanningHour[] };
  optimization: {
    costBeforeUah: number | null;
    costAfterUah: number | null;
    peakKwBefore: number | null;
    peakKwAfter: number | null;
    savings30DaysUah: number | null;
    reason?: string | null;
  };
  summary?: { unavailableReasons?: string[] };
};

export type BackendPlanningInput = {
  strategy: "cost_minimization" | "peak_reduction" | "balanced_load";
  gridLimitKw: number;
  tariffMode: "single" | "dual" | "triple" | "custom";
  baseTariffUahPerKwh?: number;
  dayTariffUahPerKwh?: number;
  nightTariffUahPerKwh?: number;
  daysHorizon: number;
  persistSchedule: false;
};

const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

export async function calculateBackendPlanning(
  input: BackendPlanningInput,
  signal?: AbortSignal
): Promise<BackendPlanningResult> {
  const token = getAuthToken();
  if (!token) throw new Error("You are not signed in.");

  const response = await fetch(`${API_BASE}/api/planning/calculate`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data &&
      typeof data.error === "string"
        ? data.error
        : `Backend calculation failed (${response.status}).`;
    throw new Error(message);
  }
  if (!data || typeof data !== "object") {
    throw new Error("The backend returned an invalid response.");
  }
  return data as BackendPlanningResult;
}
