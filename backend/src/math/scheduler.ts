import {
  chargeBatteriesFromGrid,
  dischargeBatteriesForDeviceSlot,
  type BatteryRuntimeState,
} from './energyCalculator';
import { calculateElectricityCostRaw, type TariffType } from './tariffCalculator';

export type OperatingMode = 'continuous' | 'scheduled' | 'flexible';
export type PlanningStrategy = 'cost_minimization' | 'peak_reduction' | 'balanced_load';

export interface ApplianceTask {
  id: string;
  title: string;
  powerWatts: number;
  durationMinutes: number;
  isShiftable?: boolean;
  operatingMode?: OperatingMode;
  allowBackupPower?: boolean;
  priority: number;
  fixedHours?: number[];
}

export interface DeviceSlot {
  hour: number;
  minutes: number;
  powerSourceType: 'grid' | 'battery' | 'unscheduled';
  sourceId: string | null;
}

export interface ScheduledDeviceOutput {
  id: string;
  title: string;
  unmetMinutes: number;
  slots: DeviceSlot[];
}

export interface HourlyLoadPoint {
  hour: number;
  totalPowerKw: number;
  gridLoadKw: number;
  batteryChargeWh: number;
  batteryDischargeWh: number;
  activeDevices: string[];
  costRawUah: number;
}

export interface SchedulerWarning {
  code:
    | 'POWER_LIMIT_EXCEEDED'
    | 'GRID_UNAVAILABLE'
    | 'INSUFFICIENT_BATTERY'
    | 'INSUFFICIENT_OUTPUT_POWER'
    | 'UNSCHEDULED_DEVICE'
    | 'INSUFFICIENT_CHARGING_TIME';
  message: string;
  hour?: number;
}

export interface SmartScheduleOptions {
  outageHours?: number[];
  batteries?: BatteryRuntimeState[];
  tariffType?: TariffType;
  baseRateUah?: number;
  dayRateUah?: number | null;
  nightRateUah?: number | null;
  chargeEfficiency?: number;
  enableBatteryCharging?: boolean;
}

export interface SmartScheduleResult {
  hourly: HourlyLoadPoint[];
  devices: ScheduledDeviceOutput[];
  unmetMinutes: number;
  totalCostRawUah: number;
  chargingCostRawUah: number;
  warnings: SchedulerWarning[];
}

function normalizeMode(task: ApplianceTask): OperatingMode {
  if (task.operatingMode) return task.operatingMode;
  return task.isShiftable === false ? 'continuous' : 'flexible';
}

export function generateSmartSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  strategyOrEconomy?: PlanningStrategy | boolean,
  options?: SmartScheduleOptions,
): HourlyLoadPoint[];
export function generateSmartSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  strategyOrEconomy: PlanningStrategy | boolean,
  options: SmartScheduleOptions,
  detailed: true,
): SmartScheduleResult;
export function generateSmartSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  strategyOrEconomy: PlanningStrategy | boolean = 'cost_minimization',
  options: SmartScheduleOptions = {},
  detailed?: true,
): HourlyLoadPoint[] | SmartScheduleResult {
  const strategy: PlanningStrategy =
    typeof strategyOrEconomy === 'boolean'
      ? strategyOrEconomy
        ? 'cost_minimization'
        : 'peak_reduction'
      : strategyOrEconomy;

  const outageSet = new Set(options.outageHours ?? []);
  const tariffType = options.tariffType ?? 'single';
  const baseRateUah = options.baseRateUah ?? 4.32;
  const batteries = options.batteries ?? [];
  const warnings: SchedulerWarning[] = [];

  const hourGridKw = Array.from({ length: 24 }, () => 0);
  const hourBatteryChargeWh = Array.from({ length: 24 }, () => 0);
  const hourBatteryDischargeWh = Array.from({ length: 24 }, () => 0);
  const hourDevices = Array.from({ length: 24 }, () => new Set<string>());
  const usedWattsByHour = Array.from({ length: 24 }, () => new Map<string, number>());

  const deviceMap = new Map<string, ScheduledDeviceOutput>();
  for (const t of tasks) {
    deviceMap.set(t.id, {
      id: t.id,
      title: t.title,
      unmetMinutes: 0,
      slots: [],
    });
  }

  const sortedTasks = [...tasks]
    .filter((t) => t.powerWatts > 0 && t.durationMinutes > 0)
    .sort((a, b) => a.priority - b.priority || b.powerWatts - a.powerWatts);

  const addSlot = (
    taskId: string,
    title: string,
    hour: number,
    minutes: number,
    powerSourceType: DeviceSlot['powerSourceType'],
    sourceId: string | null,
  ) => {
    const out = deviceMap.get(taskId)!;
    const existing = out.slots.find(
      (s) => s.hour === hour && s.powerSourceType === powerSourceType && s.sourceId === sourceId,
    );
    if (existing) {
      existing.minutes += minutes;
    } else {
      out.slots.push({ hour, minutes, powerSourceType, sourceId });
    }
    if (powerSourceType !== 'unscheduled') {
      hourDevices[hour]!.add(title);
    }
  };

  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'continuous') continue;

    const hours =
      task.fixedHours && task.fixedHours.length > 0
        ? task.fixedHours
        : Array.from({ length: 24 }, (_, h) => h);

    let remainingMinutes = task.durationMinutes;
    const taskKw = task.powerWatts / 1000;

    for (const h of hours) {
      if (remainingMinutes <= 0) break;
      const chunkMin = Math.min(60, remainingMinutes);
      const isOutage = outageSet.has(h);

      if (!isOutage && hourGridKw[h]! + taskKw <= maxPowerLimitKw + 1e-6) {
        hourGridKw[h] = Number((hourGridKw[h]! + taskKw).toFixed(4));
        addSlot(task.id, task.title, h, chunkMin, 'grid', null);
        remainingMinutes -= chunkMin;
        continue;
      }

      if (batteries.length > 0) {
        const res = dischargeBatteriesForDeviceSlot(batteries, usedWattsByHour[h]!, {
          devicePowerWatts: task.powerWatts,
          durationMinutes: chunkMin,
          allowBackupPower: Boolean(task.allowBackupPower),
        });

        if (res.suppliedMinutes > 0) {
          hourBatteryDischargeWh[h] = Number(
            (hourBatteryDischargeWh[h]! + res.suppliedWh).toFixed(2),
          );
          const primarySourceId = res.allocations[0]?.sourceId ?? null;
          addSlot(task.id, task.title, h, res.suppliedMinutes, 'battery', primarySourceId);
        }

        remainingMinutes -= chunkMin;

        if (res.unmetMinutes > 0) {
          deviceMap.get(task.id)!.unmetMinutes += res.unmetMinutes;
          addSlot(task.id, task.title, h, res.unmetMinutes, 'unscheduled', null);

          if (res.reason === 'INSUFFICIENT_OUTPUT_POWER') {
            warnings.push({
              code: 'INSUFFICIENT_OUTPUT_POWER',
              message: `Insufficient battery output power for "${task.title}" (${task.powerWatts} W) at hour ${h}:00.`,
              hour: h,
            });
          } else if (res.reason === 'BACKUP_DISABLED') {
            warnings.push({
              code: isOutage ? 'GRID_UNAVAILABLE' : 'POWER_LIMIT_EXCEEDED',
              message: `Backup power disabled for "${task.title}" at hour ${h}:00 (${res.unmetMinutes} min unmet).`,
              hour: h,
            });
          } else {
            warnings.push({
              code: 'INSUFFICIENT_BATTERY',
              message: `Insufficient battery energy for "${task.title}" at hour ${h}:00 (${res.unmetMinutes} min unmet).`,
              hour: h,
            });
          }
        }
      } else {
        remainingMinutes -= chunkMin;
        deviceMap.get(task.id)!.unmetMinutes += chunkMin;
        addSlot(task.id, task.title, h, chunkMin, 'unscheduled', null);
        warnings.push({
          code: isOutage ? 'GRID_UNAVAILABLE' : 'POWER_LIMIT_EXCEEDED',
          message: `Device "${task.title}" could not run for ${chunkMin} min at hour ${h}:00.`,
          hour: h,
        });
      }
    }
  }

  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'scheduled') continue;

    const taskKw = task.powerWatts / 1000;
    const totalBlocks = Math.max(1, Math.ceil(task.durationMinutes / 60));
    let bestStart = -1;
    let bestScore = Infinity;

    for (let start = 0; start < 24; start++) {
      let ok = true;
      let costScore = 0;
      let peakAfter = 0;
      let sumLoad = 0;

      for (let i = 0; i < totalBlocks; i++) {
        const h = (start + i) % 24;
        if (outageSet.has(h)) {
          ok = false;
          break;
        }
        const nextKw = hourGridKw[h]! + taskKw;
        if (nextKw > maxPowerLimitKw + 1e-6) {
          ok = false;
          break;
        }
        const mins = i === totalBlocks - 1 ? ((task.durationMinutes - 1) % 60) + 1 : 60;
        const kwh = (task.powerWatts * mins) / 60000;
        costScore += calculateElectricityCostRaw({
          energyKWh: kwh,
          tariffType,
          baseRateUah,
          hourOfDay: h,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });
        peakAfter = Math.max(peakAfter, nextKw);
        sumLoad += nextKw;
      }

      if (!ok) continue;

      const score =
        strategy === 'cost_minimization'
          ? costScore
          : strategy === 'peak_reduction'
            ? peakAfter * 100 + costScore * 0.01
            : sumLoad / totalBlocks + peakAfter * 0.5;

      if (score < bestScore) {
        bestScore = score;
        bestStart = start;
      }
    }

    if (bestStart === -1) {
      deviceMap.get(task.id)!.unmetMinutes += task.durationMinutes;
      warnings.push({
        code: 'UNSCHEDULED_DEVICE',
        message: `Could not schedule "${task.title}" (${task.durationMinutes} min) within grid limit and outages.`,
      });
      continue;
    }

    let left = task.durationMinutes;
    for (let i = 0; i < totalBlocks; i++) {
      const h = (bestStart + i) % 24;
      const mins = Math.min(60, left);
      const kw = (task.powerWatts * (mins / 60)) / 1000;
      hourGridKw[h] = Number((hourGridKw[h]! + kw).toFixed(4));
      addSlot(task.id, task.title, h, mins, 'grid', null);
      left -= mins;
    }
  }

  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'flexible') continue;

    let remainingMinutes = task.durationMinutes;
    const candidateHours = Array.from({ length: 24 }, (_, h) => h)
      .filter((h) => !outageSet.has(h))
      .sort((a, b) => {
        const rateA = calculateElectricityCostRaw({
          energyKWh: 1,
          tariffType,
          baseRateUah,
          hourOfDay: a,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });
        const rateB = calculateElectricityCostRaw({
          energyKWh: 1,
          tariffType,
          baseRateUah,
          hourOfDay: b,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });

        if (strategy === 'cost_minimization') {
          return rateA - rateB || hourGridKw[a]! - hourGridKw[b]!;
        }
        if (strategy === 'peak_reduction') {
          return hourGridKw[a]! - hourGridKw[b]! || rateA - rateB;
        }
        return hourGridKw[a]! - hourGridKw[b]!;
      });

    for (const h of candidateHours) {
      if (remainingMinutes <= 0) break;
      const availKw = maxPowerLimitKw - hourGridKw[h]!;
      if (availKw <= 0.001) continue;

      const maxFitMinutes = Math.floor((availKw * 1000 * 60) / task.powerWatts);
      const mins = Math.min(60, remainingMinutes, maxFitMinutes);
      if (mins <= 0) continue;

      const kw = (task.powerWatts * (mins / 60)) / 1000;
      hourGridKw[h] = Number((hourGridKw[h]! + kw).toFixed(4));
      addSlot(task.id, task.title, h, mins, 'grid', null);
      remainingMinutes -= mins;
    }

    if (remainingMinutes > 0) {
      deviceMap.get(task.id)!.unmetMinutes += remainingMinutes;
      warnings.push({
        code: 'UNSCHEDULED_DEVICE',
        message: `Device "${task.title}" has ${remainingMinutes} unscheduled minutes remaining.`,
      });
    }
  }

  let chargingCostRawUah = 0;
  if (options.enableBatteryCharging !== false && batteries.length > 0) {
    const hoursOrder = Array.from({ length: 24 }, (_, h) => h)
      .filter((h) => !outageSet.has(h))
      .sort((a, b) => {
        const rateA = calculateElectricityCostRaw({
          energyKWh: 1,
          tariffType,
          baseRateUah,
          hourOfDay: a,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });
        const rateB = calculateElectricityCostRaw({
          energyKWh: 1,
          tariffType,
          baseRateUah,
          hourOfDay: b,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });
        return rateA - rateB;
      });

    for (const h of hoursOrder) {
      const freeKw = Math.max(0, maxPowerLimitKw - hourGridKw[h]!);
      if (freeKw <= 0.001) continue;
      const rate = calculateElectricityCostRaw({
        energyKWh: 1,
        tariffType,
        baseRateUah,
        hourOfDay: h,
        dayRateUah: options.dayRateUah,
        nightRateUah: options.nightRateUah,
      });
      const charged = chargeBatteriesFromGrid(
        batteries,
        freeKw,
        rate,
        options.chargeEfficiency ?? 0.9,
      );
      if (charged.totalChargeWh > 0) {
        hourGridKw[h] = Number((hourGridKw[h]! + charged.totalGridDrawKw).toFixed(4));
        hourBatteryChargeWh[h] = Number(
          (hourBatteryChargeWh[h]! + charged.totalChargeWh).toFixed(2),
        );
        chargingCostRawUah += charged.totalChargingCostRawUah;
      }
    }
  }

  let gridCostRawUah = 0;
  const hourly: HourlyLoadPoint[] = Array.from({ length: 24 }, (_, hour) => {
    const gridKw = outageSet.has(hour) ? 0 : Number(hourGridKw[hour]!.toFixed(2));
    const costRaw = calculateElectricityCostRaw({
      energyKWh: gridKw,
      tariffType,
      baseRateUah,
      hourOfDay: hour,
      dayRateUah: options.dayRateUah,
      nightRateUah: options.nightRateUah,
    });
    gridCostRawUah += costRaw;

    const dischargeWh = hourBatteryDischargeWh[hour]!;
    const totalPowerKw = Number((gridKw + dischargeWh / 1000).toFixed(2));

    return {
      hour,
      totalPowerKw,
      gridLoadKw: gridKw,
      batteryChargeWh: hourBatteryChargeWh[hour]!,
      batteryDischargeWh: dischargeWh,
      activeDevices: Array.from(hourDevices[hour]!),
      costRawUah: costRaw,
    };
  });

  const totalCostRawUah = Number((gridCostRawUah + chargingCostRawUah).toFixed(4));
  const devices = Array.from(deviceMap.values());
  const unmetMinutes = devices.reduce((sum, d) => sum + d.unmetMinutes, 0);

  if (detailed) {
    return {
      hourly,
      devices,
      unmetMinutes,
      totalCostRawUah,
      chargingCostRawUah: Number(chargingCostRawUah.toFixed(4)),
      warnings,
    };
  }

  return hourly;
}