
export interface ChartData {
  labels: string[];
  values: number[];
}

export interface WeeklyBarPoint {
  day: string;
  kwh: number;
}

export interface CategoryDonutPoint {
  name: string;
  value: number;
  color: string;
}

export interface HourlyLoadPointInput {
  hour: number;
  totalPowerKw?: number;
  devicesPowerKw?: number;
  chargingPowerKw?: number;
  batteryWh?: number;
  tariffCoeff?: number;
  overLimit?: boolean;
  activeDevices?: string[];
}

export interface SmartScheduleResultInput {
  hours: HourlyLoadPointInput[];
  unscheduledTasks?: string[];
}

export interface DailyCostResultInput {
  hourlyCostsUah?: number[];
  devicesCostUah?: number;
  chargingCostUah?: number;
  totalCostUah?: number;
}

export interface AnalyticsChartsPayload {
  energyChart: ChartData;
  costChart: ChartData;
  categoryData: CategoryDonutPoint[];
  totalConsumption: number;
  hasEnergyData: boolean;
  hasCostData: boolean;
}

function safeNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function formatHourLabel(hour: number): string {
  const clamped = Math.max(
    0,
    Math.min(23, Math.trunc(safeNumber(hour, 0)))
  );

  return `${String(clamped).padStart(2, "0")}:00`;
}

/**
 * Converts an hourly plan into ChartData
 * for the EnergyLineChart component.
 */
export function toEnergyLineChartData(
  hours: HourlyLoadPointInput[] = [],
  metric:
    | "totalPowerKw"
    | "devicesPowerKw"
    | "chargingPowerKw" = "totalPowerKw"
): ChartData {
  const normalized = hours.slice(0, 24);

  return {
    labels: normalized.map(point =>
      formatHourLabel(point.hour)
    ),
    values: normalized.map(point =>
      Number(safeNumber(point[metric]).toFixed(4))
    ),
  };
}

/**
 * Converts hourly electricity costs
 * into ChartData for the CostBarChart component.
 */
export function toCostBarChartData(
  hours: HourlyLoadPointInput[] = [],
  dailyCost?: DailyCostResultInput
): ChartData {
  const hourlyCosts = dailyCost?.hourlyCostsUah ?? [];
  const length = Math.max(
    hours.length,
    hourlyCosts.length
  );

  const labels: string[] = [];
  const values: number[] = [];

  for (let i = 0; i < length; i += 1) {
    const hourValue = hours[i]?.hour ?? i;

    labels.push(formatHourLabel(hourValue));
    values.push(
      Number(safeNumber(hourlyCosts[i]).toFixed(2))
    );
  }

  return { labels, values };
}

/**
 * Aggregates daily or hourly data into
 * weeklyData for the Dashboard BarChart.
 */
export function toWeeklyData(
  days: Array<{
    day: string;
    hours: HourlyLoadPointInput[];
  }> = []
): WeeklyBarPoint[] {
  return days.map(({ day, hours }) => {
    const kwh = (hours ?? []).reduce(
      (sum, point) =>
        sum + safeNumber(point.totalPowerKw),
      0
    );

    return {
      day,
      kwh: Number(kwh.toFixed(4)),
    };
  });
}

/**
 * Generates categoryData for the
 * Dashboard PieChart component.
 */
export function toCategoryData(
  dailyCost?: DailyCostResultInput
): CategoryDonutPoint[] {
  const devicesValue = Number(
    safeNumber(dailyCost?.devicesCostUah).toFixed(4)
  );

  const chargingValue = Number(
    safeNumber(dailyCost?.chargingCostUah).toFixed(4)
  );

  const items: CategoryDonutPoint[] = [
    {
      name: "Devices",
      value: devicesValue,
      color: "#3978FF",
    },
    {
      name: "Battery charging",
      value: chargingValue,
      color: "#22C55E",
    },
  ];

  return items.filter(item => item.value > 0);
}

/**
 * Builds chart data for Analytics and Dashboard.
 */
export function buildAnalyticsChartsPayload(
  plan: SmartScheduleResultInput | null | undefined,
  dailyCost?: DailyCostResultInput,
  metric:
    | "totalPowerKw"
    | "devicesPowerKw"
    | "chargingPowerKw" = "totalPowerKw"
): AnalyticsChartsPayload {
  const hours = plan?.hours ?? [];

  const energyChart = toEnergyLineChartData(
    hours,
    metric
  );

  const costChart = toCostBarChartData(
    hours,
    dailyCost
  );

  const categoryData = toCategoryData(dailyCost);

  const totalConsumption = Number(
    energyChart.values
      .reduce(
        (sum, val) => sum + safeNumber(val),
        0
      )
      .toFixed(4)
  );

  return {
    energyChart,
    costChart,
    categoryData,
    totalConsumption,
    hasEnergyData: energyChart.values.some(
      value => value > 0
    ),
    hasCostData: costChart.values.some(
      value => value > 0
    ),
  };
}

/**
 * Daily device energy from the Backend schedule.
 * Includes grid and battery-powered device operation.
 *
 * This is a forecast, not measured historical consumption.
 */
export function toBackendDeviceHourlyEnergyChart(result: {
  schedule: {
    devices: Array<{
      powerWatts: number;
      slots: Array<{
        hour: number;
        minutes: number;
        powerSourceType: string;
      }>;
    }>;
  };
}): ChartData {
  const values = Array<number>(24).fill(0);

  for (const device of result.schedule.devices) {
    for (const slot of device.slots) {
      if (
        !Number.isInteger(slot.hour) ||
        slot.hour < 0 ||
        slot.hour > 23 ||
        slot.minutes <= 0 ||
        slot.powerSourceType === "unscheduled"
      ) {
        continue;
      }

      values[slot.hour] +=
        (device.powerWatts * slot.minutes) / 60000;
    }
  }

  return {
    labels: Array.from(
      { length: 24 },
      (_, hour) => formatHourLabel(hour)
    ),
    values: values.map(value =>
      Number(value.toFixed(4))
    ),
  };
}
