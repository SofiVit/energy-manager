import type { UserDevice } from "../api/devicesApi";
import type { UserSource } from "../api/sourcesApi";
import { calculateOptimization } from "./optimizationData";
import type { PlanningParameters, PlanningScenario } from "./planningSchedule";
import type { TariffMode } from "./energyTariffs";

export type ProfileTariff = {
  tariff_type: TariffMode;
  base_tariff_rate: number | string;
  day_tariff: number | string | null;
  night_tariff: number | string | null;
  planning_scenario: PlanningScenario;
  outage_schedule: Array<string | { start: string; end: string }>;
  max_power_limit_kw: number | string;
};

export type WeeklyPlanningMetrics = {
  costUah: number | null;
  savingsUah: number | null;
};

function rate(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function timeToMinutes(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function getOutageHours(schedule: ProfileTariff["outage_schedule"]): number[] {
  const hours = new Set<number>();

  for (const item of schedule) {
    if (typeof item === "string") {
      const minute = timeToMinutes(item);
      if (minute !== null && minute % 60 === 0) hours.add(minute / 60);
      continue;
    }

    const start = timeToMinutes(item.start);
    const end = timeToMinutes(item.end);
    if (start === null || end === null || start === end) continue;

    const finalEnd = end <= start ? end + 1440 : end;
    for (let hour = Math.floor(start / 60); hour * 60 < finalEnd; hour++) {
      if ((hour + 1) * 60 > start) hours.add(hour % 24);
    }
  }

  return [...hours].sort((a, b) => a - b);
}

/** Seven-day estimates using exactly the same Planning calculation for cost and savings. */
export function calculateWeeklyPlanningMetrics(
  devices: UserDevice[],
  sources: UserSource[],
  profile: ProfileTariff
): WeeklyPlanningMetrics {
  if (!devices.some(device => device.is_active)) {
    return { costUah: 0, savingsUah: null };
  }

  const tariffType = profile.tariff_type;
  const baseRateUah = rate(profile.base_tariff_rate);
  const dayTariff = rate(profile.day_tariff);
  const nightTariff = rate(profile.night_tariff);
  const maxPowerKw = Number(profile.max_power_limit_kw);

  if (!Number.isFinite(maxPowerKw) || maxPowerKw <= 0) {
    return { costUah: null, savingsUah: null };
  }
  if (tariffType === "custom") {
    if (dayTariff === null || nightTariff === null) {
      return { costUah: null, savingsUah: null };
    }
  } else if (baseRateUah === null) {
    return { costUah: null, savingsUah: null };
  }

  const params: PlanningParameters = {
    scenario: profile.planning_scenario,
    tariffType,
    baseRateUah,
    dayTariff,
    nightTariff,
    outageHours: getOutageHours(profile.outage_schedule),
    maxPowerKw,
    sources,
  };

  const result = calculateOptimization(devices, params);
  const costUah = result.costAfter === null
    ? null
    : Number((result.costAfter * 7).toFixed(2));
  const savingsUah = result.costBefore === null || result.costAfter === null
    ? null
    : Number((Math.max(0, result.costBefore - result.costAfter) * 7).toFixed(2));

  return { costUah, savingsUah };
}

/** Kept for any existing callers that need only potential savings. */
export function calculateWeeklyPotentialSavings(
  devices: UserDevice[],
  sources: UserSource[],
  profile: ProfileTariff
): number | null {
  return calculateWeeklyPlanningMetrics(devices, sources, profile).savingsUah;
}
