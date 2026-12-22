import {
  chargeBatteriesFromGrid,
  dischargeBatteriesForDeviceSlot,
  type BatteryRuntimeState,
} from './energyCalculator';
import { calculateElectricityCostRaw, type TariffType } from './tariffCalculator';

export type PlanningStrategy =
  | 'cost_minimization'
  | 'peak_reduction'
  | 'balanced_load';

export type OperatingMode = 'continuous' | 'scheduled' | 'flexible';

export interface ApplianceTask {
  id: string;
  title: string;
  powerWatts: number;
  durationMinutes: number;
  operatingMode?: OperatingMode;
  isShiftable?: boolean;
  fixedHours?: number[];
  allowBackupPower?: boolean;
  priority: number;
}

export interface DeviceSlot {
  hour: number;
  minutes: number;
  startMinute?: number;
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
  peakGridLoadKw?: number;
  batteryChargeWh: number;
  batteryDischargeWh: number;
  activeDevices: string[];
  costRawUah: number;
}

export interface SchedulerWarning {
  code: string;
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
  peakGridLoadKw?: number;
  warnings: SchedulerWarning[];
}

function normalizeMode(task: ApplianceTask): OperatingMode {
  if (task.operatingMode) return task.operatingMode;
  return task.isShiftable === false ? 'continuous' : 'flexible';
}

export function generateSmartSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  strategy: PlanningStrategy,
  options: SmartScheduleOptions = {},
  _preferBatteryDuringOutage = true,
): SmartScheduleResult {
  const outageSet = new Set(options.outageHours ?? []);
  const tariffType: TariffType = options.tariffType ?? 'single';
  const baseRateUah = options.baseRateUah ?? 4.32;
  const chargeEfficiency = options.chargeEfficiency ?? 0.9;
  const enableBatteryCharging = options.enableBatteryCharging ?? true;
  const batteries = options.batteries ?? [];
  const warnings: SchedulerWarning[] = [];

  const maxLimitWatts = maxPowerLimitKw * 1000;
  const minuteGridWatts = Array.from({ length: 1440 }, () => 0);
  const hourEnergyWh = Array.from({ length: 24 }, () => 0);
  const hourBatteryDischargeWh = Array.from({ length: 24 }, () => 0);
  const hourBatteryChargeWh = Array.from({ length: 24 }, () => 0);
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
    .sort((a, b) => b.priority - a.priority || b.powerWatts - a.powerWatts);

  const isMinuteRangeAvailable = (
    startMinute: number,
    durationMinutes: number,
    powerWatts: number,
  ): boolean => {
    for (let i = 0; i < durationMinutes; i++) {
      const m = (startMinute + i) % 1440;
      const h = Math.floor(m / 60);
      if (outageSet.has(h)) return false;
      if (minuteGridWatts[m]! + powerWatts > maxLimitWatts + 1e-3) return false;
    }
    return true;
  };

  const reserveMinuteRange = (
    taskId: string,
    title: string,
    startMinute: number,
    durationMinutes: number,
    powerWatts: number,
    powerSourceType: DeviceSlot['powerSourceType'],
    sourceId: string | null,
  ): void => {
    const out = deviceMap.get(taskId)!;
    let remaining = durationMinutes;
    let cursor = startMinute;

    while (remaining > 0) {
      const absMin = cursor % 1440;
      const h = Math.floor(absMin / 60);
      const offsetInHour = absMin % 60;
      const chunkMin = Math.min(remaining, 60 - offsetInHour);

      if (powerSourceType === 'grid') {
        for (let i = 0; i < chunkMin; i++) {
          const m = (absMin + i) % 1440;
          minuteGridWatts[m] = Number((minuteGridWatts[m]! + powerWatts).toFixed(3));
        }
        hourEnergyWh[h] = Number(
          (hourEnergyWh[h]! + (powerWatts * chunkMin) / 60).toFixed(4),
        );
      }

      const existing = out.slots.find(
        (s: DeviceSlot) =>
          s.hour === h &&
          s.startMinute === offsetInHour &&
          s.powerSourceType === powerSourceType &&
          s.sourceId === sourceId,
      );
      if (existing) {
        existing.minutes += chunkMin;
      } else {
        out.slots.push({
          hour: h,
          minutes: chunkMin,
          startMinute: offsetInHour,
          powerSourceType,
          sourceId,
        });
      }

      if (powerSourceType !== 'unscheduled') {
        hourDevices[h]!.add(title);
      }

      cursor += chunkMin;
      remaining -= chunkMin;
    }
  };

  const getHourPeakWatts = (h: number): number => {
    let maxW = 0;
    for (let m = h * 60; m < h * 60 + 60; m++) {
      if (minuteGridWatts[m]! > maxW) maxW = minuteGridWatts[m]!;
    }
    return maxW;
  };

  // 1. Continuous
  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'continuous') continue;

    const hours =
      task.fixedHours && task.fixedHours.length > 0
        ? task.fixedHours
        : Array.from({ length: 24 }, (_, h) => h);

    let remainingMinutes = task.durationMinutes;

    for (const h of hours) {
      if (remainingMinutes <= 0) break;
      const chunkMin = Math.min(60, remainingMinutes);
      const startMinute = h * 60;
      const isOutage = outageSet.has(h);

      if (!isOutage && isMinuteRangeAvailable(startMinute, chunkMin, task.powerWatts)) {
        reserveMinuteRange(
          task.id,
          task.title,
          startMinute,
          chunkMin,
          task.powerWatts,
          'grid',
          null,
        );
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
          reserveMinuteRange(
            task.id,
            task.title,
            startMinute,
            res.suppliedMinutes,
            task.powerWatts,
            'battery',
            primarySourceId,
          );
        }

        remainingMinutes -= chunkMin;

        if (res.unmetMinutes > 0) {
          deviceMap.get(task.id)!.unmetMinutes += res.unmetMinutes;
          reserveMinuteRange(
            task.id,
            task.title,
            startMinute + res.suppliedMinutes,
            res.unmetMinutes,
            task.powerWatts,
            'unscheduled',
            null,
          );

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
        reserveMinuteRange(
          task.id,
          task.title,
          startMinute,
          chunkMin,
          task.powerWatts,
          'unscheduled',
          null,
        );
        warnings.push({
          code: isOutage ? 'GRID_UNAVAILABLE' : 'POWER_LIMIT_EXCEEDED',
          message: `Device "${task.title}" could not run for ${chunkMin} min at hour ${h}:00.`,
          hour: h,
        });
      }
    }
  }

  // 2. Scheduled: безперервний хвилинний блок
  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'scheduled') continue;

    let bestStart = -1;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let start = 0; start < 1440; start += 5) {
      if (!isMinuteRangeAvailable(start, task.durationMinutes, task.powerWatts)) {
        continue;
      }

      let costScore = 0;
      let peakScore = 0;
      let remaining = task.durationMinutes;
      let cursor = start;

      while (remaining > 0) {
        const absMin = cursor % 1440;
        const h = Math.floor(absMin / 60);
        const stepMin = Math.min(remaining, 60 - (absMin % 60));
        const energyKWh = (task.powerWatts * (stepMin / 60)) / 1000;

        costScore += calculateElectricityCostRaw({
          energyKWh,
          tariffType,
          baseRateUah,
          hourOfDay: h,
          dayRateUah: options.dayRateUah,
          nightRateUah: options.nightRateUah,
        });

        for (let i = 0; i < stepMin; i++) {
          const m = (absMin + i) % 1440;
          peakScore = Math.max(peakScore, (minuteGridWatts[m]! + task.powerWatts) / 1000);
        }

        cursor += stepMin;
        remaining -= stepMin;
      }

      const score =
        strategy === 'cost_minimization'
          ? costScore
          : strategy === 'peak_reduction'
            ? peakScore * 1000 + costScore
            : peakScore * 100 + costScore;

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

    reserveMinuteRange(
      task.id,
      task.title,
      bestStart,
      task.durationMinutes,
      task.powerWatts,
      'grid',
      null,
    );
  }

  // 3. Flexible: розміщення у вільних хвилинних вікнах без перевищення миттєвої потужності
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

        const peakA = getHourPeakWatts(a);
        const peakB = getHourPeakWatts(b);

        if (strategy === 'cost_minimization') {
          return rateA - rateB || peakA - peakB;
        }
        return peakA - peakB || rateA - rateB;
      });

    for (const h of candidateHours) {
      if (remainingMinutes <= 0) break;

      let m = h * 60;
      const hourEnd = h * 60 + 60;

      while (m < hourEnd && remainingMinutes > 0) {
        if (minuteGridWatts[m]! + task.powerWatts <= maxLimitWatts + 1e-3) {
          let runLength = 0;
          while (
            m + runLength < hourEnd &&
            runLength < remainingMinutes &&
            minuteGridWatts[m + runLength]! + task.powerWatts <= maxLimitWatts + 1e-3
          ) {
            runLength++;
          }
          reserveMinuteRange(
            task.id,
            task.title,
            m,
            runLength,
            task.powerWatts,
            'grid',
            null,
          );
          remainingMinutes -= runLength;
          m += runLength;
        } else {
          m++;
        }
      }
    }

    if (remainingMinutes > 0) {
      deviceMap.get(task.id)!.unmetMinutes += remainingMinutes;
      warnings.push({
        code: 'UNSCHEDULED_DEVICE',
        message: `Device "${task.title}" has ${remainingMinutes} unscheduled minutes remaining.`,
      });
    }
  }

  // 4. Заряджання батарей з урахуванням фактичного запасу потужності по хвилинах
  let chargingCostRawUah = 0;
  if (enableBatteryCharging && batteries.length > 0) {
    const hoursByRate = Array.from({ length: 24 }, (_, h) => h)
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

    for (const h of hoursByRate) {
      const peakWatts = getHourPeakWatts(h);
      const spareKw = Math.max(0, (maxLimitWatts - peakWatts) / 1000);
      if (spareKw <= 0.01) continue;

      const rateForHour = calculateElectricityCostRaw({
        energyKWh: 1,
        tariffType,
        baseRateUah,
        hourOfDay: h,
        dayRateUah: options.dayRateUah,
        nightRateUah: options.nightRateUah,
      });

      const chargeRes = chargeBatteriesFromGrid(
        batteries,
        spareKw,
        rateForHour,
        chargeEfficiency,
      );

      if (chargeRes.totalGridDrawKw > 0) {
        const addWatts = chargeRes.totalGridDrawKw * 1000;
        for (let m = h * 60; m < h * 60 + 60; m++) {
          minuteGridWatts[m] = Number((minuteGridWatts[m]! + addWatts).toFixed(3));
        }
        hourEnergyWh[h] = Number(
          (hourEnergyWh[h]! + chargeRes.totalGridDrawKw * 1000).toFixed(4),
        );
        hourBatteryChargeWh[h] = Number(
          (hourBatteryChargeWh[h]! + chargeRes.totalChargeWh).toFixed(2),
        );
        chargingCostRawUah += chargeRes.totalChargingCostRawUah;
      }
    }
  }

  let gridCostRawUah = 0;
  let maxPeakGridLoadKw = 0;

  const hourly: HourlyLoadPoint[] = Array.from({ length: 24 }, (_, hour) => {
    const gridKWh = outageSet.has(hour) ? 0 : Number((hourEnergyWh[hour]! / 1000).toFixed(4));
    const gridKw = Number(gridKWh.toFixed(2));
    const peakGridLoadKw = outageSet.has(hour)
      ? 0
      : Number((getHourPeakWatts(hour) / 1000).toFixed(2));
    if (peakGridLoadKw > maxPeakGridLoadKw) maxPeakGridLoadKw = peakGridLoadKw;

    const costRaw = calculateElectricityCostRaw({
      energyKWh: gridKWh,
      tariffType,
      baseRateUah,
      hourOfDay: hour,
      dayRateUah: options.dayRateUah,
      nightRateUah: options.nightRateUah,
    });
    gridCostRawUah += costRaw;

    const chargeWh = hourBatteryChargeWh[hour]!;
    const dischargeWh = hourBatteryDischargeWh[hour]!;
    const totalPowerKw = Number((gridKw + dischargeWh / 1000).toFixed(2));

    return {
      hour,
      totalPowerKw,
      gridLoadKw: gridKw,
      peakGridLoadKw,
      batteryChargeWh: chargeWh,
      batteryDischargeWh: dischargeWh,
      activeDevices: Array.from(hourDevices[hour]!),
      costRawUah: costRaw,
    };
  });

  const devices = Array.from(deviceMap.values());
  const unmetMinutes = devices.reduce((sum, d) => sum + d.unmetMinutes, 0);

  return {
    hourly,
    devices,
    unmetMinutes,
    totalCostRawUah: Number(gridCostRawUah.toFixed(4)),
    chargingCostRawUah: Number(chargingCostRawUah.toFixed(4)),
    peakGridLoadKw: Number(maxPeakGridLoadKw.toFixed(2)),
    warnings,
  };
}