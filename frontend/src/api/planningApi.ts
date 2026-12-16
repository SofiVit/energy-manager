
import { getAuthToken } from "./authApi";
import type { PlanningScenario } from "../pages/planningSchedule";
import type { TariffMode } from "../pages/energyTariffs";

export type PlanningPreferences = {
  dayTariff: number | null;
  nightTariff: number | null;
  tariffType: TariffMode;
  baseRateUah: number | null;
  outageHours: number[];
  scenario: PlanningScenario;
};

type ServerUser = {
  tariff_type: TariffMode;
  base_tariff_rate: number | string;
  day_tariff: number | string | null;
  night_tariff: number | string | null;
  outage_schedule: Array<
    string | { start: string; end: string }
  >;
  planning_scenario: PlanningScenario;
};

const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:5000"
).replace(/\/$/, "");

async function request<T>(
  method: "GET" | "PATCH",
  body?: object,
  tokenOverride?: string
): Promise<T> {
  const token = tokenOverride ?? getAuthToken();
  if (!token) throw new Error("You are not signed in.");

  let response: Response;

  try {
    response = await fetch(`${API_BASE}/api/auth/${method === "GET" ? "me" : "settings"}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Cannot connect to the backend server.");
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.message ?? `Request failed (${response.status}).`);
  }

  return data as T;
}

function toPreferences(user: ServerUser): PlanningPreferences {
  const outageHours = user.outage_schedule
    .filter((item): item is string => typeof item === "string")
    .filter(item => /^([01]\d|2[0-3]):00$/.test(item))
    .map(item => Number(item.slice(0, 2)));

  return {
    dayTariff: user.day_tariff === null ? null : Number(user.day_tariff),
    nightTariff: user.night_tariff === null ? null : Number(user.night_tariff),
    tariffType: user.tariff_type,
    baseRateUah: Number(user.base_tariff_rate),
    outageHours: [...new Set(outageHours)].sort((a, b) => a - b),
    scenario: user.planning_scenario,
  };
}

let writeQueue: Promise<unknown> = Promise.resolve();

export const planningApi = {
  async getPreferences(): Promise<PlanningPreferences> {
    await writeQueue.catch(() => {});
    const user = await request<ServerUser>("GET");
    return toPreferences(user);
  },

  updatePreferences(
    preferences: PlanningPreferences
  ): Promise<PlanningPreferences> {
    const token = getAuthToken();
    if (!token) return Promise.reject(new Error("You are not signed in."));

    const changes = {
      tariff_type: preferences.tariffType,
      day_tariff: preferences.dayTariff,
      night_tariff: preferences.nightTariff,
      planning_scenario: preferences.scenario,
      outage_schedule: preferences.outageHours.map(
        hour => `${String(hour).padStart(2, "0")}:00`
      ),
      ...(preferences.baseRateUah !== null
        ? { base_tariff_rate: preferences.baseRateUah }
        : {}),
    };

    const operation = writeQueue.catch(() => {}).then(async () => {
      const result = await request<{ user: ServerUser }>(
        "PATCH", changes, token
      );
      return toPreferences(result.user);
    });

    writeQueue = operation;
    return operation;
  },
};
