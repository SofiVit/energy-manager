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
  const clamped = Math.max(0, Math.min(23, Math.trunc(safeNumber(hour, 0))));
  return `${String(clamped).padStart(2, '0')}:00`;
}

/**
 * Преобразует почасовой план в формат ChartData ({ labels, values })
 * для EnergyLineChart в Analytics.tsx.
 */
export function toEnergyLineChartData(
  hours: HourlyLoadPointInput[] = [],
  metric: 'totalPowerKw' | 'devicesPowerKw' | 'chargingPowerKw' = 'totalPowerKw'
): ChartData {
  const normalized = hours.slice(0, 24);
  return {
    labels: normalized.map((point) => formatHourLabel(point.hour)),
    values: normalized.map((point) => Number(safeNumber(point[metric]).toFixed(4))),
  };
}

/**
 * Преобразует почасовую стоимость в формат ChartData ({ labels, values })
 * для CostBarChart в Analytics.tsx.
 */
export function toCostBarChartData(
  hours: HourlyLoadPointInput[] = [],
  dailyCost?: DailyCostResultInput
): ChartData {
  const hourlyCosts = dailyCost?.hourlyCostsUah ?? [];
  const length = Math.max(hours.length, hourlyCosts.length);

  const labels: string[] = [];
  const values: number[] = [];

  for (let i = 0; i < length; i += 1) {
    const hourValue = hours[i]?.hour ?? i;
    labels.push(formatHourLabel(hourValue));
    values.push(Number(safeNumber(hourlyCosts[i]).toFixed(2)));
  }

  return { labels, values };
}

/**
 * Агрегирует суточные или почасовые данные в weeklyData ({ day, kwh })
 * для BarChart в Dashboard.tsx.
 */
export function toWeeklyData(
  days: Array<{ day: string; hours: HourlyLoadPointInput[] }> = []
): WeeklyBarPoint[] {
  return days.map(({ day, hours }) => {
    const kwh = (hours ?? []).reduce(
      (sum, point) => sum + safeNumber(point.totalPowerKw),
      0
    );

    return {
      day,
      kwh: Number(kwh.toFixed(4)),
    };
  });
}

/**
 * Формирует categoryData ({ name, value, color }) для PieChart в Dashboard.tsx.
 */
export function toCategoryData(dailyCost?: DailyCostResultInput): CategoryDonutPoint[] {
  const devicesValue = Number(safeNumber(dailyCost?.devicesCostUah).toFixed(4));
  const chargingValue = Number(safeNumber(dailyCost?.chargingCostUah).toFixed(4));

  const items: CategoryDonutPoint[] = [
    { name: 'Devices', value: devicesValue, color: '#3978FF' },
    { name: 'Battery charging', value: chargingValue, color: '#22C55E' },
  ];

  return items.filter((item) => item.value > 0);
}

/**
 * Единая сборка данных для страниц аналитики и дашборда.
 */
export function buildAnalyticsChartsPayload(
  plan: SmartScheduleResultInput | null | undefined,
  dailyCost?: DailyCostResultInput,
  metric: 'totalPowerKw' | 'devicesPowerKw' | 'chargingPowerKw' = 'totalPowerKw'
): AnalyticsChartsPayload {
  const hours = plan?.hours ?? [];
  const energyChart = toEnergyLineChartData(hours, metric);
  const costChart = toCostBarChartData(hours, dailyCost);
  const categoryData = toCategoryData(dailyCost);

  const totalConsumption = Number(
    energyChart.values.reduce((sum, val) => sum + safeNumber(val), 0).toFixed(4)
  );

  return {
    energyChart,
    costChart,
    categoryData,
    totalConsumption,
    hasEnergyData: energyChart.values.some((v) => v > 0),
    hasCostData: costChart.values.some((v) => v > 0),
  };
}