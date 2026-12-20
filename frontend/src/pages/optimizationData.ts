import type { UserDevice } from "../api/devicesApi";
import {
  generatePlanningSchedule,
  type PlanningParameters,
  type PlanningResult,
} from "./planningSchedule";
import { isTariffConfigured, tariffRateForHour } from "./energyTariffs";

export type OptimizationMetrics = {
  costBefore: number | null;
  costAfter: number | null;
  peakBefore: number | null;
  peakAfter: number | null;
  savings30Days: number | null;
  beforeLoad: number[];
  afterLoad: number[];
  warning: string | null;
};

function round(value: number): number {
  return Number(value.toFixed(2));
}

function calculateScheduleCost(
  result: PlanningResult,
  devices: UserDevice[],
  parameters: PlanningParameters
): number {
  const deviceMap = new Map(devices.map(device => [device.id, device]));
  let totalCost = 0;

  for (const planned of result.devices) {
    const device = deviceMap.get(planned.id);
    if (!device) continue;

    for (let hour = 0; hour < 24; hour++) {
      const slot = planned.slots[hour];
      const minutes = planned.slotMinutes[hour] ?? 0;
      if (slot === "idle" || slot === "bat" || minutes <= 0) continue;

      const tariff = tariffRateForHour(hour, parameters);
      if (tariff === null) continue;
      totalCost += (device.power_watts * minutes / 60000) * tariff;
    }
  }

  return round(totalCost);
}

export function calculateOptimization(
  devices: UserDevice[],
  parameters: PlanningParameters
): OptimizationMetrics {
  // The baseline follows the earliest feasible hours, without optimization.
  const baseline = generatePlanningSchedule(devices, {
    ...parameters,
    scenario: "baseline",
    tariffType: "custom",
    baseRateUah: null,
    dayTariff: null,
    nightTariff: null,
  });

  const optimized = generatePlanningSchedule(devices, parameters);
  const activeDevices = devices.filter(device => device.is_active);
  const hasTariffs = isTariffConfigured(parameters);

  const schedulesComplete = activeDevices.every(device => {
    const before = baseline.devices.find(item => item.id === device.id);
    const after = optimized.devices.find(item => item.id === device.id);
    const expectedMinutes = Math.floor(
      Math.min(1440, Math.max(0, device.avg_duration_minutes))
    );
    return before?.scheduledMinutes === expectedMinutes &&
      after?.scheduledMinutes === expectedMinutes;
  });

  const canCompare = activeDevices.length > 0 && schedulesComplete;
  const backupUsed = baseline.backupEnergyWh > 0 || optimized.backupEnergyWh > 0;

  const peakBefore = canCompare
    ? round(Math.max(0, ...baseline.hourlyLoadKw)) : null;
  const peakAfter = canCompare
    ? round(Math.max(0, ...optimized.hourlyLoadKw)) : null;

  const canCalculateCosts = canCompare && hasTariffs && !backupUsed;
  const costBefore = canCalculateCosts
    ? calculateScheduleCost(baseline, devices, parameters) : null;
  const costAfter = canCalculateCosts
    ? calculateScheduleCost(optimized, devices, parameters) : null;
  const savings30Days = costBefore !== null && costAfter !== null
    ? round((costBefore - costAfter) * 30) : null;

  let warning: string | null = null;
  if (activeDevices.length === 0) {
    warning = "Add active devices to calculate optimization.";
  } else if (!schedulesComplete) {
    warning = "Some devices cannot be fully scheduled. Check outages, " +
      "grid power limits and available backup power.";
  } else if (!hasTariffs) {
    warning = "Configure electricity tariffs in Parameters to calculate costs.";
  } else if (backupUsed) {
    warning = "Backup power is used. Cost and savings calculations " +
      "require battery charging data.";
  }

  return {
    costBefore, costAfter, peakBefore, peakAfter, savings30Days,
    beforeLoad: baseline.hourlyLoadKw,
    afterLoad: optimized.hourlyLoadKw,
    warning,
  };
}
