import { pool } from '../db';
import {
  calculateBatteryRuntime,
  calculateEnergyKWh,
  createBatteryStates,
  generateSmartSchedule,
  type ApplianceTask,
  type BatterySourceInput,
  type HourlyLoadPoint,
  type PlanningStrategy,
  type TariffType,
} from '../math';
import { generateBaselineSchedule } from '../math/baseline';
import type { PlanningCalculateInput } from '../schemas/planning.schemas';

export interface DeviceSlotDto {
  hour: number;
  minutes: number;
  startMinute?: number;
  powerSourceType: 'grid' | 'battery' | 'unscheduled';
  sourceId: string | null;
}

export interface ScheduledDeviceDto {
  id: string;
  title: string;
  categoryId: number | null;
  powerWatts: number;
  avgDurationMinutes: number;
  operatingMode: 'continuous' | 'scheduled' | 'flexible';
  allowBackupPower: boolean;
  priority: number;
  unmetMinutes: number;
  scheduledKwh: number;
  gridKwh: number;
  batteryKwh: number;
  slots: DeviceSlotDto[];
}

export interface PlanningCalculationResult {
  mathEngineReady: boolean;
  persisted: boolean;
  strategy: PlanningCalculateInput['strategy'];
  tariff: {
    mode: 'single' | 'dual' | 'triple' | 'custom';
    baseRateUah: number;
    dayTariffUah: number | null;
    nightTariffUah: number | null;
  };
  gridLimitKw: number;
  schedule: {
    devices: ScheduledDeviceDto[];
    hourly: Array<{
      hour: number;
      gridLoadKw: number;
      peakGridLoadKw: number;
      baselineGridLoadKw: number;
      batteryChargeWh: number;
      batteryDischargeWh: number;
      activeDevices: string[];
    }>;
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
  batteries: Array<{
    id: string;
    title: string;
    type: string;
    capacityWh: number;
    maxOutputWatts: number;
    chargeTimeMinutes: number | null;
    estimatedRuntime: { hours: number; minutes: number };
    initialWh: number;
    remainingWh: number;
    baselineRemainingWh: number;
    dischargedWh: number;
    gridEnergyKwh: number;
    chargingCostUah: number | null;
    unmetRechargeWh: number;
    assumedInitialCharge: boolean;
  }>;
  summary: {
    requestedKwh: number;
    scheduledKwh: number;
    gridEnergyKwh: number;
    batteryEnergyKwh: number;
    batteryChargingGridKwh: number;
    chargingLossKwh: number;
    dailyKwh: number;
    weeklyKwh: number;
    weeklyCostUah: number;
    monthlySeries: Array<{ month: string; costUah: number }>;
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
}

function mapStrategyToDb(
  strategy: PlanningCalculateInput['strategy'],
): 'peak_shaving' | 'cost_min' | 'balanced' {
  if (strategy === 'peak_reduction') return 'peak_shaving';
  if (strategy === 'balanced_load') return 'balanced';
  return 'cost_min';
}

function toMathStrategy(strategy: PlanningCalculateInput['strategy']): PlanningStrategy {
  if (strategy === 'peak_reduction') return 'peak_reduction';
  if (strategy === 'balanced_load') return 'balanced_load';
  return 'cost_minimization';
}

function normalizeTariffMode(v: unknown): 'single' | 'dual' | 'triple' | 'custom' {
  if (v === 'dual' || v === 'dual-zone') return 'dual';
  if (v === 'triple' || v === 'triple-zone') return 'triple';
  if (v === 'custom') return 'custom';
  return 'single';
}

function parseHourValue(val: unknown): number | null {
  if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 23) {
    return val;
  }
  if (typeof val === 'string') {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(val.trim());
    if (match) return Number(match[1]);
  }
  return null;
}

function extractOutageHours(rawSchedule: unknown): number[] {
  if (!Array.isArray(rawSchedule)) return [];
  const hours = new Set<number>();

  for (const item of rawSchedule) {
    const direct = parseHourValue(item);
    if (direct !== null) {
      hours.add(direct);
      continue;
    }

    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const fromHour = parseHourValue(rec.hour) ?? parseHourValue(rec.start);
      if (fromHour !== null) hours.add(fromHour);

      if (Array.isArray(rec.hours)) {
        for (const h of rec.hours) {
          const parsed = parseHourValue(h);
          if (parsed !== null) hours.add(parsed);
        }
      }
    }
  }

  return Array.from(hours).sort((a, b) => a - b);
}

export async function calculatePlanningForUser(
  userId: string,
  input: PlanningCalculateInput,
): Promise<PlanningCalculationResult> {
  const [devicesRes, sourcesRes, userRes] = await Promise.all([
    pool.query(
      `SELECT id, title, category_id, power_watts, avg_duration_minutes,
              operating_mode, allow_backup_power, priority
       FROM user_devices
       WHERE user_id = $1 AND is_active = true`,
      [userId],
    ),
    pool.query(
      `SELECT id, title, type, capacity_wh, max_output_watts, charge_time_minutes
       FROM power_sources
       WHERE user_id = $1`,
      [userId],
    ),
    pool.query(
      `SELECT outage_schedule, max_power_limit_kw, tariff_type,
              base_tariff_rate, day_tariff, night_tariff
       FROM users
       WHERE id = $1`,
      [userId],
    ),
  ]);

  const userRow = userRes.rows[0] ?? {};
  const outageHours = extractOutageHours(userRow.outage_schedule);

  const tariffMode = input.tariffMode ?? normalizeTariffMode(userRow.tariff_type);
  const mathTariffType: TariffType = tariffMode;
  const baseRateUah = input.baseTariffUahPerKwh ?? Number(userRow.base_tariff_rate ?? 4.32);
  const dayTariffUah =
    input.dayTariffUahPerKwh ?? (userRow.day_tariff == null ? null : Number(userRow.day_tariff));
  const nightTariffUah =
    input.nightTariffUahPerKwh ??
    (userRow.night_tariff == null ? null : Number(userRow.night_tariff));

  const gridLimitKw = input.gridLimitKw ?? Number(userRow.max_power_limit_kw ?? 3.5);

  const batteryInputs: BatterySourceInput[] = sourcesRes.rows
    .filter((s) => s.type !== 'generator')
    .map((s) => ({
      id: String(s.id),
      title: String(s.title ?? s.id),
      type: String(s.type ?? 'station'),
      capacityWh: Number(s.capacity_wh ?? 0),
      maxOutputWatts: Number(s.max_output_watts ?? 0),
      chargeTimeMinutes: s.charge_time_minutes == null ? null : Number(s.charge_time_minutes),
    }));

  const initialChargePct =
    typeof input.initialChargePercent === 'number' ? input.initialChargePercent : 100;

  const chargeEfficiency = 0.9;

  const baselineBatteries = createBatteryStates(batteryInputs, initialChargePct);
  const optimizedBatteries = createBatteryStates(batteryInputs, initialChargePct);

  const tasks: ApplianceTask[] = devicesRes.rows.map((d) => {
    const mode = (d.operating_mode ?? 'flexible') as 'continuous' | 'scheduled' | 'flexible';
    return {
      id: String(d.id),
      title: String(d.title ?? d.id),
      powerWatts: Number(d.power_watts ?? 0),
      durationMinutes: Number(d.avg_duration_minutes ?? 60),
      operatingMode: mode,
      isShiftable: mode !== 'continuous',
      allowBackupPower: Boolean(d.allow_backup_power),
      priority: Number(d.priority ?? 3),
    };
  });

  const baselineResult = generateBaselineSchedule(tasks, gridLimitKw, {
    outageHours,
    batteries: baselineBatteries,
    tariffType: mathTariffType,
    baseRateUah,
    dayRateUah: dayTariffUah,
    nightRateUah: nightTariffUah,
    chargeEfficiency,
    enableBatteryCharging: false,
  });

  const optimizedResult = generateSmartSchedule(
    tasks,
    gridLimitKw,
    toMathStrategy(input.strategy),
    {
      outageHours,
      batteries: optimizedBatteries,
      tariffType: mathTariffType,
      baseRateUah,
      dayRateUah: dayTariffUah,
      nightRateUah: nightTariffUah,
      chargeEfficiency,
      enableBatteryCharging: true,
    },
    true,
  );

  const deviceById = new Map(devicesRes.rows.map((d) => [String(d.id), d]));
  const scheduledDevices: ScheduledDeviceDto[] = optimizedResult.devices.map((out) => {
    const row = deviceById.get(out.id)!;
    const powerWatts = Number(row.power_watts ?? 0);

    let gridMinutes = 0;
    let batteryMinutes = 0;
    for (const slot of out.slots) {
      if (slot.powerSourceType === 'grid') gridMinutes += slot.minutes;
      if (slot.powerSourceType === 'battery') batteryMinutes += slot.minutes;
    }

    const gridKwh = calculateEnergyKWh(powerWatts, gridMinutes);
    const batteryKwh = calculateEnergyKWh(powerWatts, batteryMinutes);

    return {
      id: out.id,
      title: out.title,
      categoryId: row.category_id == null ? null : Number(row.category_id),
      powerWatts,
      avgDurationMinutes: Number(row.avg_duration_minutes ?? 60),
      operatingMode: (row.operating_mode ?? 'flexible') as ScheduledDeviceDto['operatingMode'],
      allowBackupPower: Boolean(row.allow_backup_power),
      priority: Number(row.priority ?? 3),
      unmetMinutes: out.unmetMinutes,
      scheduledKwh: Number((gridKwh + batteryKwh).toFixed(4)),
      gridKwh,
      batteryKwh,
      slots: out.slots,
    };
  });

  const hourly = optimizedResult.hourly.map((pt, idx) => ({
    hour: pt.hour,
    gridLoadKw: pt.gridLoadKw,
    peakGridLoadKw: pt.peakGridLoadKw ?? pt.gridLoadKw,
    baselineGridLoadKw: baselineResult.hourly[idx]?.gridLoadKw ?? pt.gridLoadKw,
    batteryChargeWh: pt.batteryChargeWh,
    batteryDischargeWh: pt.batteryDischargeWh,
    activeDevices: pt.activeDevices,
  }));

  const requestedKwh = Number(
    scheduledDevices
      .reduce((sum, d) => sum + calculateEnergyKWh(d.powerWatts, d.avgDurationMinutes), 0)
      .toFixed(4),
  );

  const gridEnergyKwh = Number(
    scheduledDevices.reduce((sum, d) => sum + d.gridKwh, 0).toFixed(4),
  );
  const batteryEnergyKwh = Number(
    scheduledDevices.reduce((sum, d) => sum + d.batteryKwh, 0).toFixed(4),
  );
  const scheduledKwh = Number((gridEnergyKwh + batteryEnergyKwh).toFixed(4));

  const batteryChargingGridKwh = Number(
    optimizedBatteries.reduce((sum, b) => sum + b.chargedFromGridWh / 1000, 0).toFixed(4),
  );
  const chargingLossKwh = Number(
    optimizedBatteries
      .reduce((sum, b) => {
        const storedKwh = Math.max(0, (b.remainingWh - b.initialWh) / 1000);
        const gridKwh = b.chargedFromGridWh / 1000;
        return sum + Math.max(0, gridKwh - storedKwh);
      }, 0)
      .toFixed(4),
  );

  const baselineUnrestoredWh = baselineBatteries.reduce(
    (sum, b) => sum + Math.max(0, b.initialWh - b.remainingWh),
    0,
  );
  const baselineRechargeCostRawUah =
    (baselineUnrestoredWh / 1000 / chargeEfficiency) * Math.max(0, baseRateUah);

  const optimizedUnrestoredWh = optimizedBatteries.reduce(
    (sum, b) => sum + Math.max(0, b.initialWh - b.remainingWh),
    0,
  );
  const optimizedRechargeCostRawUah =
    (optimizedUnrestoredWh / 1000 / chargeEfficiency) * Math.max(0, baseRateUah);

  const effectiveCostBeforeRawUah = baselineResult.totalCostRawUah + baselineRechargeCostRawUah;
  const effectiveCostAfterRawUah = optimizedResult.totalCostRawUah + optimizedRechargeCostRawUah;

  const costBeforeUah = Number(baselineResult.totalCostRawUah.toFixed(2));
  const costAfterUah = Number(optimizedResult.totalCostRawUah.toFixed(2));
  const effectiveCostBeforeUah = Number(effectiveCostBeforeRawUah.toFixed(2));
  const effectiveCostAfterUah = Number(effectiveCostAfterRawUah.toFixed(2));

  const peakKwBefore = Number(
    (
      baselineResult.peakGridLoadKw ??
      Math.max(
        0,
        ...baselineResult.hourly.map((h: HourlyLoadPoint) => h.peakGridLoadKw ?? h.gridLoadKw),
      )
    ).toFixed(2),
  );
  const peakKwAfter = Number(
    (
      optimizedResult.peakGridLoadKw ??
      Math.max(
        0,
        ...optimizedResult.hourly.map((h: HourlyLoadPoint) => h.peakGridLoadKw ?? h.gridLoadKw),
      )
    ).toFixed(2),
  );

  const horizonDays = input.daysHorizon ?? 30;
  const comparableVolume = baselineResult.unmetMinutes === optimizedResult.unmetMinutes;
  const comparableBatteryReserve = Math.abs(baselineUnrestoredWh - optimizedUnrestoredWh) < 1;

  let savings30DaysUah: number | null = null;
  let savingsReason: string | null = null;

  if (!comparableVolume) {
    savingsReason =
      'Incomplete execution volume between Baseline and Optimized: savings are hidden.';
  } else if (!comparableBatteryReserve) {
    savingsReason =
      'Different remaining battery charge between Baseline and Optimized: savings comparison is invalid.';
  } else {
    const rawSavingsHorizon = (effectiveCostBeforeRawUah - effectiveCostAfterRawUah) * horizonDays;
    savings30DaysUah = Number(rawSavingsHorizon.toFixed(2));
  }

  const baselineById = new Map(baselineBatteries.map((b) => [b.id, b]));
  const totalDevicePowerWatts = scheduledDevices.reduce((sum, d) => sum + d.powerWatts, 0);

  const batteries = optimizedBatteries.map((b) => {
    const baseBat = baselineById.get(b.id);
    return {
      id: b.id,
      title: b.title,
      type: b.type,
      capacityWh: b.capacityWh,
      maxOutputWatts: b.maxOutputWatts,
      chargeTimeMinutes: b.chargeTimeMinutes,
      estimatedRuntime: calculateBatteryRuntime(b.capacityWh, totalDevicePowerWatts),
      initialWh: b.initialWh,
      remainingWh: b.remainingWh,
      baselineRemainingWh: baseBat?.remainingWh ?? b.remainingWh,
      dischargedWh: b.dischargedWh,
      gridEnergyKwh: Number((b.chargedFromGridWh / 1000).toFixed(4)),
      chargingCostUah: b.chargingCostUah,
      unmetRechargeWh: Number(Math.max(0, b.capacityWh - b.remainingWh).toFixed(2)),
      assumedInitialCharge: b.assumedInitialCharge,
    };
  });

  const byCategory: Record<string, number> = {};
  for (const d of scheduledDevices) {
    const key = d.categoryId == null ? 'uncategorized' : String(d.categoryId);
    byCategory[key] = Number(((byCategory[key] ?? 0) + d.scheduledKwh).toFixed(4));
  }

  const mathEngineReady = true;
  let persisted = false;

  if (mathEngineReady && input.persistSchedule) {
    const scheduleDate = new Date().toISOString().slice(0, 10);
    const dbStrategy = mapStrategyToDb(input.strategy);
    const totalEnergyKwh = Number(Math.min(9999.99, scheduledKwh).toFixed(2));
    const totalCostUah = Number(Math.min(999999.99, effectiveCostAfterRawUah).toFixed(2));

    await pool.query(
      `INSERT INTO schedules (user_id, schedule_date, strategy, total_energy_kwh, total_cost_uah, schedule_data)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        userId,
        scheduleDate,
        dbStrategy,
        totalEnergyKwh,
        totalCostUah,
        JSON.stringify({
          baseline: {
            total_energy_kwh: requestedKwh,
            total_cost_uah: effectiveCostBeforeUah,
          },
          hours: hourly,
          devices: scheduledDevices,
          warnings: optimizedResult.warnings,
          outageHours,
        }),
      ],
    );
    persisted = true;
  }

  const weeklyKwh = Number((scheduledKwh * 7).toFixed(2));
  const weeklyCostUah = Number((effectiveCostAfterRawUah * 7).toFixed(2));
  const monthsCount = Math.max(1, Math.ceil(horizonDays / 30));
  const monthlySeries = Array.from({ length: monthsCount }, (_, idx) => {
    const remainingDays = Math.max(0, Math.min(30, horizonDays - idx * 30));
    return {
      month: `M${idx + 1}`,
      costUah: Number((effectiveCostAfterRawUah * remainingDays).toFixed(2)),
    };
  });

  const unavailableReasons = optimizedResult.warnings.map((w) => w.message);

  return {
    mathEngineReady,
    persisted,
    strategy: input.strategy,
    tariff: {
      mode: tariffMode,
      baseRateUah,
      dayTariffUah,
      nightTariffUah,
    },
    gridLimitKw,
    schedule: {
      devices: scheduledDevices,
      hourly,
      unmetMinutes: optimizedResult.unmetMinutes,
      warnings: optimizedResult.warnings,
    },
    optimization: {
      costBeforeUah,
      costAfterUah,
      effectiveCostBeforeUah,
      effectiveCostAfterUah,
      peakKwBefore,
      peakKwAfter,
      savings30DaysUah,
      reason: savingsReason,
    },
    batteries,
    summary: {
      requestedKwh,
      scheduledKwh,
      gridEnergyKwh,
      batteryEnergyKwh,
      batteryChargingGridKwh,
      chargingLossKwh,
      dailyKwh: scheduledKwh,
      weeklyKwh,
      weeklyCostUah,
      monthlySeries,
      byCategory,
      byDevice: scheduledDevices.map((d) => ({
        id: d.id,
        title: d.title,
        requestedKwh: calculateEnergyKWh(d.powerWatts, d.avgDurationMinutes),
        scheduledKwh: d.scheduledKwh,
        kwh: d.scheduledKwh,
      })),
      unavailableReasons,
    },
  };
}