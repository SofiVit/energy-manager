import { pool } from '../db';
import {
  calculateBatteryRuntime,
  calculateEnergyKWh,
  createBatteryStates,
  generateSmartSchedule,
  type ApplianceTask,
  type BatterySourceInput,
  type PlanningStrategy,
  type TariffType,
} from '../math';
import type { PlanningCalculateInput } from '../schemas/planning.schemas';

export interface DeviceSlotDto {
  hour: number;
  minutes: number;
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
    peakKwBefore: number;
    peakKwAfter: number;
    savings30DaysUah: number;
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
    remainingWh: number;
    gridEnergyKwh: number;
    chargingCostUah: number | null;
    unmetRechargeWh: number;
    assumedInitialCharge: boolean;
  }>;
  summary: {
    requestedKwh: number;
    scheduledKwh: number;
    dailyKwh: number;
    weeklyKwh: number;
    weeklyCostUah: number;
    monthlySeries: Array<{ month: string; costUah: number }>;
    byCategory: Record<string, number>;
    byDevice: Array<{ id: string; title: string; kwh: number }>;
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

function extractOutageHours(rawSchedule: unknown): number[] {
  if (!Array.isArray(rawSchedule)) return [];
  const hours = new Set<number>();
  for (const item of rawSchedule) {
    if (typeof item === 'number' && item >= 0 && item <= 23) {
      hours.add(Math.floor(item));
    } else if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      if (typeof rec.hour === 'number' && rec.hour >= 0 && rec.hour <= 23) {
        hours.add(Math.floor(rec.hour));
      }
      if (Array.isArray(rec.hours)) {
        for (const h of rec.hours) {
          if (typeof h === 'number' && h >= 0 && h <= 23) hours.add(Math.floor(h));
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
              base_tariff_rate, day_tariff, night_tariff, planning_scenario
       FROM users
       WHERE id = $1`,
      [userId],
    ),
  ]);

  const userRow = userRes.rows[0] ?? {};
  const outageHours = extractOutageHours(userRow.outage_schedule);

  const tariffMode = input.tariffMode ?? normalizeTariffMode(userRow.tariff_type);
  const mathTariffType: TariffType = tariffMode;
  const baseRateUah =
    input.baseTariffUahPerKwh ?? Number(userRow.base_tariff_rate ?? 4.32);
  const dayTariffUah =
    input.dayTariffUahPerKwh ??
    (userRow.day_tariff == null ? null : Number(userRow.day_tariff));
  const nightTariffUah =
    input.nightTariffUahPerKwh ??
    (userRow.night_tariff == null ? null : Number(userRow.night_tariff));

  const gridLimitKw =
    input.gridLimitKw ?? Number(userRow.max_power_limit_kw ?? 3.5);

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
    typeof (input as { initialChargePercent?: number }).initialChargePercent === 'number'
      ? (input as { initialChargePercent?: number }).initialChargePercent!
      : 100;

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

  // Baseline: фиксируем устройства в их текущем режиме без переноса/оптимизации тарифов
  const baselineTasks: ApplianceTask[] = tasks.map((t) => ({
    ...t,
    operatingMode: 'continuous',
  }));

  const baselineResult = generateSmartSchedule(
    baselineTasks,
    gridLimitKw,
    'cost_minimization',
    {
      outageHours,
      batteries: baselineBatteries,
      tariffType: mathTariffType,
      baseRateUah,
      dayRateUah: dayTariffUah,
      nightRateUah: nightTariffUah,
      enableBatteryCharging: false,
    },
    true,
  );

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
      chargeEfficiency: 0.9,
      enableBatteryCharging: true,
    },
    true,
  );

  const deviceById = new Map(devicesRes.rows.map((d) => [String(d.id), d]));
  const scheduledDevices: ScheduledDeviceDto[] = optimizedResult.devices.map((out) => {
    const row = deviceById.get(out.id)!;
    return {
      id: out.id,
      title: out.title,
      categoryId: row.category_id == null ? null : Number(row.category_id),
      powerWatts: Number(row.power_watts ?? 0),
      avgDurationMinutes: Number(row.avg_duration_minutes ?? 60),
      operatingMode: (row.operating_mode ?? 'flexible') as ScheduledDeviceDto['operatingMode'],
      allowBackupPower: Boolean(row.allow_backup_power),
      priority: Number(row.priority ?? 3),
      unmetMinutes: out.unmetMinutes,
      slots: out.slots,
    };
  });

  const hourly = optimizedResult.hourly.map((pt, idx) => ({
    hour: pt.hour,
    gridLoadKw: pt.gridLoadKw,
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

  const scheduledKwh = Number(
    hourly.reduce((sum, h) => sum + calculateEnergyKWh(h.gridLoadKw * 1000, 60), 0).toFixed(4),
  );

  const costBeforeUah = Number(baselineResult.totalCostRawUah.toFixed(2));
  const costAfterUah = Number(optimizedResult.totalCostRawUah.toFixed(2));
  const peakKwBefore = Math.max(0, ...baselineResult.hourly.map((h) => h.gridLoadKw));
  const peakKwAfter = Math.max(0, ...hourly.map((h) => h.gridLoadKw));

  const comparableVolume = baselineResult.unmetMinutes === optimizedResult.unmetMinutes;
  const savings30DaysUah = comparableVolume
    ? Number(((costBeforeUah - costAfterUah) * 30).toFixed(2))
    : 0;

  const totalDevicePowerWatts = scheduledDevices.reduce((sum, d) => sum + d.powerWatts, 0);
  const batteries = optimizedBatteries.map((b) => ({
    id: b.id,
    title: b.title,
    type: b.type,
    capacityWh: b.capacityWh,
    maxOutputWatts: b.maxOutputWatts,
    chargeTimeMinutes: b.chargeTimeMinutes,
    estimatedRuntime: calculateBatteryRuntime(b.capacityWh, totalDevicePowerWatts),
    remainingWh: b.remainingWh,
    gridEnergyKwh: Number((b.chargedFromGridWh / 1000).toFixed(4)),
    chargingCostUah: b.chargingCostUah,
    unmetRechargeWh: Number(Math.max(0, b.capacityWh - b.remainingWh).toFixed(2)),
    assumedInitialCharge: b.assumedInitialCharge,
  }));

  const byCategory: Record<string, number> = {};
  for (const d of scheduledDevices) {
    const key = d.categoryId == null ? 'uncategorized' : String(d.categoryId);
    byCategory[key] = Number(
      ((byCategory[key] ?? 0) + calculateEnergyKWh(d.powerWatts, d.avgDurationMinutes)).toFixed(4),
    );
  }

  const mathEngineReady = true;
  let persisted = false;

  if (mathEngineReady && input.persistSchedule) {
    const scheduleDate = new Date().toISOString().slice(0, 10);
    const dbStrategy = mapStrategyToDb(input.strategy);
    const totalEnergyKwh = Number(Math.min(9999.99, scheduledKwh).toFixed(2));
    const totalCostUah = Number(Math.min(999999.99, costAfterUah).toFixed(2));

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
          baseline: { total_energy_kwh: requestedKwh, total_cost_uah: costBeforeUah },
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
  const weeklyCostUah = Number((costAfterUah * 7).toFixed(2));
  const horizonDays = input.daysHorizon ?? 30;
  const monthsCount = Math.max(1, Math.ceil(horizonDays / 30));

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
      peakKwBefore,
      peakKwAfter,
      savings30DaysUah,
      reason: comparableVolume
        ? null
        : 'Неполный объём выполнения между Baseline и Optimized: экономия за 30 дней скрыта.',
    },
    batteries,
    summary: {
      requestedKwh,
      scheduledKwh,
      dailyKwh: scheduledKwh,
      weeklyKwh,
      weeklyCostUah,
      monthlySeries: Array.from({ length: monthsCount }, (_, idx) => ({
        month: `M${idx + 1}`,
        costUah: Number((costAfterUah * 30).toFixed(2)),
      })),
      byCategory,
      byDevice: scheduledDevices.map((d) => ({
        id: d.id,
        title: d.title,
        kwh: calculateEnergyKWh(d.powerWatts, d.avgDurationMinutes),
      })),
      unavailableReasons: [],
    },
  };
}