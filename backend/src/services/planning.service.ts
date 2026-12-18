import { pool } from '../db';
import {
  calculateBatteryRuntime,
  calculateElectricityCost,
  calculateEnergyKWh,
  generateSmartSchedule,
  type ApplianceTask,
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

function normalizeTariffMode(v: unknown): 'single' | 'dual' | 'triple' | 'custom' {
  if (v === 'dual' || v === 'dual-zone') return 'dual';
  if (v === 'triple' || v === 'triple-zone') return 'triple';
  if (v === 'custom') return 'custom';
  return 'single';
}

function toMathTariffType(mode: 'single' | 'dual' | 'triple' | 'custom'): TariffType {
  if (mode === 'dual' || mode === 'triple') return mode;
  return 'single';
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
  const warnings: Array<{ code: string; message: string; hour?: number }> = [];

  const tariffMode = input.tariffMode ?? normalizeTariffMode(userRow.tariff_type);
  const mathTariffType = toMathTariffType(tariffMode);
  if (tariffMode === 'custom') {
    warnings.push({
      code: 'CUSTOM_TARIFF_FALLBACK',
      message: 'Custom tariff is mapped to single-zone calculation in v1 math engine.',
    });
  }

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

  const generators = sourcesRes.rows.filter((s) => s.type === 'generator');
  if (generators.length > 0) {
    warnings.push({
      code: 'GENERATOR_EXCLUDED',
      message: 'Generators are excluded from scheduling in v1 and not treated as batteries.',
    });
  }

  const totalDevicePowerWatts = devicesRes.rows.reduce(
    (sum, d) => sum + Number(d.power_watts ?? 0),
    0,
  );

  const batteries = sourcesRes.rows
    .filter((s) => s.type !== 'generator')
    .map((s) => {
      const capacityWh = Number(s.capacity_wh ?? 0);
      return {
        id: String(s.id),
        title: String(s.title ?? s.id),
        type: String(s.type ?? 'station'),
        capacityWh,
        maxOutputWatts: Number(s.max_output_watts ?? 0),
        chargeTimeMinutes: s.charge_time_minutes == null ? null : Number(s.charge_time_minutes),
        estimatedRuntime: calculateBatteryRuntime(capacityWh, totalDevicePowerWatts),
        remainingWh: capacityWh,
        gridEnergyKwh: 0,
        chargingCostUah: null,
        unmetRechargeWh: 0,
      };
    });

  const tasks: ApplianceTask[] = devicesRes.rows.map((d) => {
    const operatingMode = String(d.operating_mode ?? 'flexible');
    return {
      id: String(d.id),
      title: String(d.title ?? d.id),
      powerWatts: Number(d.power_watts ?? 0),
      durationMinutes: Number(d.avg_duration_minutes ?? 60),
      isShiftable: operatingMode !== 'continuous',
      priority: Number(d.priority ?? 3),
    };
  });

  const optimizeForEconomy = input.strategy !== 'peak_reduction';
  const smartPoints = generateSmartSchedule(tasks, gridLimitKw, optimizeForEconomy);

  const deviceByTitle = new Map(
    devicesRes.rows.map((d) => [String(d.title), d]),
  );

  const slotsByDeviceId = new Map<string, DeviceSlotDto[]>();
  for (const d of devicesRes.rows) {
    slotsByDeviceId.set(String(d.id), []);
  }

  const hourly = smartPoints.map((pt) => {
    const hourEnergyKwh = calculateEnergyKWh(pt.totalPowerKw * 1000, 60);
    const baselineCost = calculateElectricityCost({
      energyKWh: hourEnergyKwh,
      tariffType: mathTariffType,
      baseRateUah,
      hourOfDay: pt.hour,
    });

    for (const title of pt.activeDevices) {
      const row = deviceByTitle.get(title);
      if (!row) continue;
      const devId = String(row.id);
      const list = slotsByDeviceId.get(devId);
      if (list) {
        list.push({
          hour: pt.hour,
          minutes: 60,
          powerSourceType: 'grid',
          sourceId: null,
        });
      }
    }

    return {
      hour: pt.hour,
      gridLoadKw: pt.totalPowerKw,
      baselineGridLoadKw: pt.totalPowerKw,
      batteryChargeWh: 0,
      batteryDischargeWh: 0,
      activeDevices: pt.activeDevices,
      _costUah: baselineCost,
    };
  });

  const scheduledDevices: ScheduledDeviceDto[] = devicesRes.rows.map((d) => ({
    id: String(d.id),
    title: String(d.title ?? d.id),
    categoryId: d.category_id == null ? null : Number(d.category_id),
    powerWatts: Number(d.power_watts ?? 0),
    avgDurationMinutes: Number(d.avg_duration_minutes ?? 60),
    operatingMode: (d.operating_mode ?? 'flexible') as ScheduledDeviceDto['operatingMode'],
    allowBackupPower: Boolean(d.allow_backup_power),
    priority: Number(d.priority ?? 3),
    slots: slotsByDeviceId.get(String(d.id)) ?? [],
  }));

  const requestedKwh = Number(
    scheduledDevices
      .reduce((sum, d) => sum + calculateEnergyKWh(d.powerWatts, d.avgDurationMinutes), 0)
      .toFixed(4),
  );

  const scheduledKwh = Number(
    hourly.reduce((sum, h) => sum + calculateEnergyKWh(h.gridLoadKw * 1000, 60), 0).toFixed(4),
  );

  const costAfterUah = Number(
    hourly.reduce((sum, h) => sum + h._costUah, 0).toFixed(2),
  );
  const costBeforeUah = costAfterUah;

  const peakKwAfter = Math.max(0, ...hourly.map((h) => h.gridLoadKw));
  const peakKwBefore = peakKwAfter;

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

    const scheduleData = {
      baseline: { total_energy_kwh: requestedKwh, total_cost_uah: costBeforeUah },
      hours: hourly.map(({ _costUah: _ignored, ...rest }) => rest),
      devices: scheduledDevices,
      warnings,
      outageSchedule: userRow.outage_schedule ?? null,
    };

    await pool.query(
      `INSERT INTO schedules (user_id, schedule_date, strategy, total_energy_kwh, total_cost_uah, schedule_data)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        userId,
        scheduleDate,
        dbStrategy,
        totalEnergyKwh,
        totalCostUah,
        JSON.stringify(scheduleData),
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
      hourly: hourly.map(({ _costUah: _ignored, ...rest }) => rest),
      unmetMinutes: 0,
      warnings,
    },
    optimization: {
      costBeforeUah,
      costAfterUah,
      peakKwBefore,
      peakKwAfter,
      savings30DaysUah: 0,
      reason: 'v1 scheduler does not yet model outage windows or battery charge/discharge arbitrage.',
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
      unavailableReasons: [
        'Minute-level outage shifting and battery arbitrage are pending v2 math engine.',
      ],
    },
  };
}