
import { getAuthToken } from "./authApi";

/** Contract of POST /api/planning/calculate in the supplied backend. */
export type BackendPlanningSlot = {
  hour: number;
  minutes: number;
  powerSourceType: "grid" | "battery" | "unscheduled";
  sourceId: string | null;
};

export type BackendScheduledDevice = {
  id: string;
  title: string;
  categoryId: number | null;
  powerWatts: number;
  avgDurationMinutes: number;
  operatingMode: "continuous" | "scheduled" | "flexible";
  allowBackupPower: boolean;
  priority: number;
  unmetMinutes: number;
  scheduledKwh: number;
  gridKwh: number;
  batteryKwh: number;
  slots: BackendPlanningSlot[];
};

export type BackendPlanningHour = {
  hour: number;
  gridLoadKw: number;
  baselineGridLoadKw: number;
  batteryChargeWh: number;
  batteryDischargeWh: number;
  activeDevices: string[];
};

export type BackendPlanningResult = {
  mathEngineReady: boolean;
  persisted: boolean;
  strategy: BackendPlanningInput["strategy"];
  gridLimitKw: number;
  tariff: {
    mode: "single" | "dual" | "triple" | "custom";
    baseRateUah: number;
    dayTariffUah: number | null;
    nightTariffUah: number | null;
  };
  schedule: {
    devices: BackendScheduledDevice[];
    hourly: BackendPlanningHour[];
    unmetMinutes: number;
    warnings: Array<{ code: string; message: string; hour?: number }>;
  };
  optimization: {
    costBeforeUah: number;
    costAfterUah: number;
    effectiveCostBeforeUah: number;
    effectiveCostAfterUah: number;
    peakKwBefore: number;
    peakKwAfter: number;
    savings30DaysUah: number | null;
    reason: string | null;
  };
  summary: {
    requestedKwh: number;
    scheduledKwh: number;
    gridEnergyKwh: number;
    batteryEnergyKwh: number;
    batteryChargingGridKwh: number;
    dailyKwh: number;
    weeklyKwh: number;
    weeklyCostUah: number;
    byCategory: Record<string, number>;
    byDevice: Array<{
      id: string;
      title: string;
      requestedKwh: number;
      scheduledKwh: number;
      kwh: number;
    }>;
    unavailableReasons: string[];
  };
};

export type BackendPlanningInput = {
  strategy: "cost_minimization" | "peak_reduction" | "balanced_load";
  gridLimitKw?: number;
  tariffMode?: "single" | "dual" | "triple" | "custom";
  baseTariffUahPerKwh?: number;
  dayTariffUahPerKwh?: number;
  nightTariffUahPerKwh?: number;
  daysHorizon?: number;
  persistSchedule: boolean;
};

export function toBackendStrategy(scenario: "cost" | "peak" | "balanced"):
  BackendPlanningInput["strategy"] {
  if (scenario === "peak") return "peak_reduction";
  if (scenario === "balanced") return "balanced_load";
  return "cost_minimization";
}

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
    const info = data && typeof data === "object" ?
      data as { message?: unknown; error?: unknown } : {};
    throw new Error(
      typeof info.message === "string" ? info.message :
      typeof info.error === "string" ? info.error :
      `Planning calculation failed (${response.status}).`
    );
  }
  if (!data || typeof data !== "object") {
    throw new Error("The backend returned an invalid response.");
  }
  return data as BackendPlanningResult;
}
