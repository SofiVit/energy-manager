import { pool } from '../db.js';
import type { PlanningCalculateInput } from '../schemas/planning.schemas.js';

export interface DeviceSlotDto {
  hour: number;
  minutes: number;
  powerSourceType: 'grid' | 'battery' | 'unscheduled';
  sourceId: string | null;
}

export interface ScheduledDeviceDto {
  id: string;
  title: string;
  category: string | null;
  powerWatts: number;
  avgDurationMinutes: number;
  operatingMode: 'continuous' | 'scheduled' | 'flexible';
  allowBackupPower: boolean;
  priority: 'high' | 'medium' | 'low';
  slots: DeviceSlotDto[];
}

export interface PlanningCalculationResult {
  mathEngineReady: boolean;
  persisted: boolean;
  strategy: PlanningCalculateInput['strategy'];
  tariff: {
    mode: 'single' | 'dual' | 'triple' | 'custom';
    baseUahPerKwh: number | null;
    dayUahPerKwh: number | null;
    nightUahPerKwh: number | null;
    peakUahPerKwh: number | null;
    peakHours: number[];
  };
  gridLimitKw: number | null;
  schedule: {
    devices: ScheduledDeviceDto[];
    hourly: Array<{
      hour: number;
      gridLoadKw: number;
      baselineGridLoadKw: number;
      batteryChargeWh: number;
      batteryDischargeWh: number;
    }>;
    unmetMinutes: number;
    warnings: Array<{ code: string; message: string; hour?: number }>;
  };
  optimization: {
    costBeforeUah: number | null;
    costAfterUah: number | null;
    peakKwBefore: number;
    peakKwAfter: number;
    savings30DaysUah: number | null;
    reason: string | null;
  };
  batteries: Array<{
    id: string;
    type: string;
    capacityWh: number;
    maxOutputWatts: number;
    chargeTimeMinutes: number | null;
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
    weeklyCostUah: number | null;
    monthlySeries: Array<{ month: string; costUah: number | null }>;
    byCategory: Record<string, number>;
    byDevice: Array<{ id: string; title: string; kwh: number }>;
    unavailableReasons: string[];
  };
}

export async function calculatePlanningForUser(
  userId: string,
  input: PlanningCalculateInput,
): Promise<PlanningCalculationResult> {
  const [devicesRes, sourcesRes, userRes] = await Promise.all([
    pool.query(
      `SELECT id, title, category, power_watts, avg_duration_minutes, operating_mode, allow_backup_power, priority
       FROM user_devices
       WHERE user_id = $1 AND is_active = true`,
      [userId],
    ),
    pool.query(
      `SELECT id, type, capacity_wh, max_output_watts, charge_time_minutes
       FROM power_sources
       WHERE user_id = $1`,
      [userId],
    ),
    pool.query(
      `SELECT outage_schedule, max_power_limit_kw, tariff_mode,
              base_tariff_uah, day_tariff_uah, night_tariff_uah, peak_tariff_uah, peak_hours
       FROM users
       WHERE id = $1`,
      [userId],
    ),
  ]);

  const userRow = userRes.rows[0] ?? {};
  const warnings: Array<{ code: string; message: string; hour?: number }> = [];

  const generators = sourcesRes.rows.filter((s) => s.type === 'generator');
  if (generators.length > 0) {
    warnings.push({
      code: 'GENERATOR_EXCLUDED',
      message: 'Generators are excluded from scheduling in v1 and not treated as batteries.',
    });
  }

  const batteries = sourcesRes.rows
    .filter((s) => s.type !== 'generator')
    .map((s) => ({
      id: String(s.id),
      type: String(s.type ?? 'battery'),
      capacityWh: Number(s.capacity_wh ?? 0),
      maxOutputWatts: Number(s.max_output_watts ?? 0),
      chargeTimeMinutes: s.charge_time_minutes == null ? null : Number(s.charge_time_minutes),
      remainingWh: Number(s.capacity_wh ?? 0),
      gridEnergyKwh: 0,
      chargingCostUah: null,
      unmetRechargeWh: 0,
    }));

  const scheduledDevices: ScheduledDeviceDto[] = devicesRes.rows.map((d) => ({
    id: String(d.id),
    title: String(d.title ?? d.id),
    category: d.category == null ? null : String(d.category),
    powerWatts: Number(d.power_watts ?? 0),
    avgDurationMinutes: Number(d.avg_duration_minutes ?? 0),
    operatingMode: (d.operating_mode ?? 'flexible') as ScheduledDeviceDto['operatingMode'],
    allowBackupPower: Boolean(d.allow_backup_power),
    priority: (d.priority ?? 'medium') as ScheduledDeviceDto['priority'],
    slots: [],
  }));

  const requestedKwh = scheduledDevices.reduce(
    (sum, d) => sum + (d.powerWatts * d.avgDurationMinutes) / 60 / 1000,
    0,
  );

  const byCategory: Record<string, number> = {};
  for (const d of scheduledDevices) {
    const key = d.category ?? 'uncategorized';
    byCategory[key] = (byCategory[key] ?? 0) + (d.powerWatts * d.avgDurationMinutes) / 60 / 1000;
  }

  const normalizeDbTariff = (v: unknown): 'single' | 'dual' | 'triple' | 'custom' => {
    if (v === 'dual' || v === 'dual-zone') return 'dual';
    if (v === 'triple' || v === 'triple-zone') return 'triple';
    if (v === 'custom') return 'custom';
    return 'single';
  };

  const tariffMode = input.tariffMode ?? normalizeDbTariff(userRow.tariff_mode);
  const gridLimitKw =
    input.gridLimitKw ??
    (userRow.max_power_limit_kw == null ? null : Number(userRow.max_power_limit_kw));

  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    gridLoadKw: 0,
    baselineGridLoadKw: 0,
    batteryChargeWh: 0,
    batteryDischargeWh: 0,
  }));

  // Пока математика не подключена в сервис — не сохраняем фиктивные расписания в schedules.
  const mathEngineReady = false;
  let persisted = false;

  if (mathEngineReady && input.persistSchedule) {
    const scheduleDate = new Date().toISOString().slice(0, 10);
    const totalEnergyKwh = requestedKwh;
    const totalCostUah = 0; // Подставлять реальное число (NOT NULL) после подключения расчёта стоимости.
    const scheduleData = {
      baseline: { total_energy_kwh: requestedKwh, total_cost_uah: 0 },
      hours: hourly,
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
        input.strategy,
        totalEnergyKwh,
        totalCostUah,
        JSON.stringify(scheduleData),
      ],
    );
    persisted = true;
  }

  return {
    mathEngineReady,
    persisted,
    strategy: input.strategy,
    tariff: {
      mode: tariffMode,
      baseUahPerKwh:
        input.baseTariffUahPerKwh ??
        (userRow.base_tariff_uah == null ? null : Number(userRow.base_tariff_uah)),
      dayUahPerKwh:
        input.dayTariffUahPerKwh ??
        (userRow.day_tariff_uah == null ? null : Number(userRow.day_tariff_uah)),
      nightUahPerKwh:
        input.nightTariffUahPerKwh ??
        (userRow.night_tariff_uah == null ? null : Number(userRow.night_tariff_uah)),
      peakUahPerKwh:
        input.peakTariffUahPerKwh ??
        (userRow.peak_tariff_uah == null ? null : Number(userRow.peak_tariff_uah)),
      peakHours: input.peakHours ?? (Array.isArray(userRow.peak_hours) ? userRow.peak_hours : []),
    },
    gridLimitKw,
    schedule: {
      devices: scheduledDevices,
      hourly,
      unmetMinutes: 0,
      warnings,
    },
    optimization: {
      costBeforeUah: null,
      costAfterUah: null,
      peakKwBefore: 0,
      peakKwAfter: 0,
      savings30DaysUah: null,
      reason: 'Math scheduler pipeline is not wired yet; refusing to fabricate savings.',
    },
    batteries,
    summary: {
      requestedKwh,
      scheduledKwh: 0,
      dailyKwh: 0,
      weeklyKwh: 0,
      weeklyCostUah: null,
      monthlySeries: [],
      byCategory,
      byDevice: scheduledDevices.map((d) => ({
        id: d.id,
        title: d.title,
        kwh: (d.powerWatts * d.avgDurationMinutes) / 60 / 1000,
      })),
      unavailableReasons: ['Backend math scheduler wiring is pending.'],
    },
  };
}