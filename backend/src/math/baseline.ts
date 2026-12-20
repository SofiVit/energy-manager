import {
  dischargeBatteriesForDeviceSlot,
  type BatteryRuntimeState,
} from './energyCalculator';
import { calculateElectricityCostRaw, type TariffType } from './tariffCalculator';
import type {
  ApplianceTask,
  DeviceSlot,
  HourlyLoadPoint,
  OperatingMode,
  ScheduledDeviceOutput,
  SchedulerWarning,
  SmartScheduleOptions,
  SmartScheduleResult,
} from './scheduler';

function normalizeMode(task: ApplianceTask): OperatingMode {
  if (task.operatingMode) return task.operatingMode;
  return task.isShiftable === false ? 'continuous' : 'flexible';
}

export function generateBaselineSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  options: SmartScheduleOptions = {},
): SmartScheduleResult {
  const outageSet = new Set(options.outageHours ?? []);
  const tariffType: TariffType = options.tariffType ?? 'single';
  const baseRateUah = options.baseRateUah ?? 4.32;
  const batteries = options.batteries ?? [];
  const warnings: SchedulerWarning[] = [];

  const hourGridKw = Array.from({ length: 24 }, () => 0);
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

  // 1. Continuous: фиксированные часы или последовательно с 00:00, при отключении/лимите — батарея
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

  // 2. Scheduled: первый подходящий непрерывный блок без выбора по тарифам/пикам
  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'scheduled') continue;

    const taskKw = task.powerWatts / 1000;
    const totalBlocks = Math.max(1, Math.ceil(task.durationMinutes / 60));
    let chosenStart = -1;

    for (let start = 0; start < 24; start++) {
      let ok = true;
      for (let i = 0; i < totalBlocks; i++) {
        const h = (start + i) % 24;
        if (outageSet.has(h) || hourGridKw[h]! + taskKw > maxPowerLimitKw + 1e-6) {
          ok = false;
          break;
        }
      }
      if (ok) {
        chosenStart = start;
        break;
      }
    }

    if (chosenStart === -1) {
      deviceMap.get(task.id)!.unmetMinutes += task.durationMinutes;
      warnings.push({
        code: 'UNSCHEDULED_DEVICE',
        message: `Could not schedule "${task.title}" (${task.durationMinutes} min) within grid limit and outages.`,
      });
      continue;
    }

    let left = task.durationMinutes;
    for (let i = 0; i < totalBlocks; i++) {
      const h = (chosenStart + i) % 24;
      const mins = Math.min(60, left);
      const kw = (task.powerWatts * (mins / 60)) / 1000;
      hourGridKw[h] = Number((hourGridKw[h]! + kw).toFixed(4));
      addSlot(task.id, task.title, h, mins, 'grid', null);
      left -= mins;
    }
  }

  // 3. Flexible: последовательно по доступным часам 0..23 без сортировки по тарифу/нагрузке
  for (const task of sortedTasks) {
    if (normalizeMode(task) !== 'flexible') continue;

    let remainingMinutes = task.durationMinutes;

    for (let h = 0; h < 24; h++) {
      if (remainingMinutes <= 0) break;
      if (outageSet.has(h)) continue;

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
      batteryChargeWh: 0,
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
    chargingCostRawUah: 0,
    warnings,
  };
}