import { getTariffCoefficient, type TariffType } from './tariffCalculator';
import { calculateChargingPowerWatts, stepBatteryEnergyWh } from './energyCalculator';

export type PlanningScenario = 'cost_minimization' | 'peak_reduction' | 'balanced_load';

export interface ApplianceTask {
  id: string;
  title: string;
  powerWatts: number;
  durationMinutes: number;
  isShiftable: boolean;
  priority: number;
  preferredStartHour?: number; // Для фіксованих приладів (0..23), за замовчуванням 0
}

export interface BatteryConfig {
  capacityWh: number;
  initialChargePercent?: number; // 0..100
  targetChargePercent?: number;  // 0..100, за замовчуванням 100
  chargeTimeMinutes?: number;    // для оцінки P_charge
  efficiency?: number;           // η, за замовчуванням 0.9
  gridAvailableHours?: boolean[]; // довжина 24; якщо не задано — мережа доступна всю добу
}

export interface ScheduleOptions {
  scenario?: PlanningScenario;
  optimizeForEconomy?: boolean; // зворотна сумісність
  tariffType?: TariffType;
  baseRateUah?: number;
  battery?: BatteryConfig;
  strictPowerLimit?: boolean; // true: не перевищувати ліміт ціною пропуску/попередження
}

export interface HourlyLoadPoint {
  hour: number;
  totalPowerKw: number;
  devicesPowerKw: number;
  chargingPowerKw: number;
  batteryWh: number;
  tariffCoeff: number;
  overLimit: boolean;
  activeDevices: string[];
}

export interface SmartScheduleResult {
  hours: HourlyLoadPoint[];
  unscheduledTasks: string[];
  unmetRechargeWh: number;
  maxLoadKw: number;
}

function resolveScenario(options?: ScheduleOptions): PlanningScenario {
  if (options?.scenario) return options.scenario;
  if (options?.optimizeForEconomy === false) return 'balanced_load';
  return 'cost_minimization';
}

function hourOrderForScenario(scenario: PlanningScenario, tariffType: TariffType): number[] {
  const hours = Array.from({ length: 24 }, (_, h) => h);

  if (scenario === 'cost_minimization') {
    return hours.sort((a, b) => getTariffCoefficient(tariffType, a) - getTariffCoefficient(tariffType, b) || a - b);
  }

  if (scenario === 'peak_reduction') {
    // Уникаємо піків 08-11 та 20-22, віддаємо перевагу ночі та середині дня
    const preference = [2, 3, 4, 1, 5, 13, 14, 15, 0, 12, 16, 6, 7, 17, 18, 19, 23, 11, 9, 10, 8, 20, 21, 22];
    return preference;
  }

  // balanced_load: рівномірний розподіл з легким пріоритетом низького тарифу
  return [1, 4, 7, 10, 13, 16, 19, 22, 2, 5, 8, 11, 14, 17, 20, 23, 0, 3, 6, 9, 12, 15, 18, 21];
}

export function generateSmartSchedule(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  optionsOrEconomy: ScheduleOptions | boolean = true
): HourlyLoadPoint[] {
  return generateSmartScheduleDetailed(tasks, maxPowerLimitKw, optionsOrEconomy).hours;
}

export function generateSmartScheduleDetailed(
  tasks: ApplianceTask[],
  maxPowerLimitKw: number,
  optionsOrEconomy: ScheduleOptions | boolean = true
): SmartScheduleResult {
  const options: ScheduleOptions =
    typeof optionsOrEconomy === 'boolean'
      ? { optimizeForEconomy: optionsOrEconomy }
      : optionsOrEconomy;

  const scenario = resolveScenario(options);
  const tariffType = options.tariffType ?? 'dual';
  const strictPowerLimit = options.strictPowerLimit ?? false;

  const devicesKw = Array.from({ length: 24 }, () => 0);
  const chargingKw = Array.from({ length: 24 }, () => 0);
  const activeDevices: string[][] = Array.from({ length: 24 }, () => []);
  const unscheduledTasks: string[] = [];

  const fixedTasks = tasks.filter((t) => !t.isShiftable);
  const shiftableTasks = tasks
    .filter((t) => t.isShiftable)
    .sort((a, b) => b.priority - a.priority || b.powerWatts - a.powerWatts);

  // 1. Фіксовані прилади — враховуємо реальну тривалість (durationMinutes), а не 24/7
  for (const task of fixedTasks) {
    const powerKw = task.powerWatts / 1000;
    const startHour = ((task.preferredStartHour ?? 0) % 24 + 24) % 24;
    const durationHours = Math.max(1, Math.ceil(task.durationMinutes / 60));

    for (let h = 0; h < durationHours; h++) {
      const targetHour = (startHour + h) % 24;
      devicesKw[targetHour] = (devicesKw[targetHour] ?? 0) + powerKw;
      activeDevices[targetHour]!.push(task.title);
    }
  }

  // 2. Переносні прилади — підбір вікна за сценарієм та лімітом потужності
  const candidateHours = hourOrderForScenario(scenario, tariffType);

  for (const task of shiftableTasks) {
    const powerKw = task.powerWatts / 1000;
    const durationHours = Math.max(1, Math.ceil(task.durationMinutes / 60));

    let placedStart: number | null = null;

    for (const startHour of candidateHours) {
      let fits = true;
      for (let h = 0; h < durationHours; h++) {
        const targetHour = (startHour + h) % 24;
        if ((devicesKw[targetHour] ?? 0) + powerKw > maxPowerLimitKw) {
          fits = false;
          break;
        }
      }
      if (fits) {
        placedStart = startHour;
        break;
      }
    }

    if (placedStart !== null) {
      for (let h = 0; h < durationHours; h++) {
        const targetHour = (placedStart + h) % 24;
        devicesKw[targetHour] = (devicesKw[targetHour] ?? 0) + powerKw;
        activeDevices[targetHour]!.push(task.title);
      }
    } else if (strictPowerLimit) {
      unscheduledTasks.push(task.title);
    } else {
      // Fallback: година з найменшим поточним навантаженням
      let bestHour = 0;
      let bestLoad = Infinity;
      for (let h = 0; h < 24; h++) {
        let windowLoad = 0;
        for (let d = 0; d < durationHours; d++) {
          windowLoad += devicesKw[(h + d) % 24] ?? 0;
        }
        if (windowLoad < bestLoad) {
          bestLoad = windowLoad;
          bestHour = h;
        }
      }
      for (let h = 0; h < durationHours; h++) {
        const targetHour = (bestHour + h) % 24;
        devicesKw[targetHour] = (devicesKw[targetHour] ?? 0) + powerKw;
        activeDevices[targetHour]!.push(task.title);
      }
    }
  }

  // 3. Баланс батареї та заряджання з мережі
  const battery = options.battery;
  const capacityWh = battery?.capacityWh ?? 0;
  const eta = battery?.efficiency ?? 0.9;
  const initialWh = capacityWh * Math.min(1, Math.max(0, (battery?.initialChargePercent ?? 100) / 100));
  const targetWh = capacityWh * Math.min(1, Math.max(0, (battery?.targetChargePercent ?? 100) / 100));
  const nominalChargeKw =
    capacityWh > 0 && battery?.chargeTimeMinutes
      ? calculateChargingPowerWatts(capacityWh, battery.chargeTimeMinutes, eta) / 1000
      : maxPowerLimitKw;

  let currentBatteryWh = initialWh;
  let unmetRechargeWh = 0;
  const batteryHoursWh = Array.from({ length: 24 }, () => initialWh);

  if (capacityWh > 0) {
    const chargeOrder = hourOrderForScenario('cost_minimization', tariffType);
    const gridAvailable = battery?.gridAvailableHours;

    for (const h of chargeOrder) {
      if (gridAvailable && gridAvailable[h] === false) continue;
      if (currentBatteryWh >= targetWh) break;

      const remainingHeadroomKw = Math.max(0, maxPowerLimitKw - (devicesKw[h] ?? 0));
      const allowedChargeKw = Math.min(remainingHeadroomKw, nominalChargeKw);
      const neededGridWh = (targetWh - currentBatteryWh) / eta;
      const actualChargeKw = Math.min(allowedChargeKw, neededGridWh);

      if (actualChargeKw > 0) {
        chargingKw[h] = actualChargeKw;
        activeDevices[h]!.push('Заряджання АКБ');
        const step = stepBatteryEnergyWh({
          currentWh: currentBatteryWh,
          capacityWh,
          usedWh: 0,
          gridChargingWh: actualChargeKw * 1000,
          efficiency: eta,
        });
        currentBatteryWh = step.nextWh;
      }
    }

    // Фінальний прохід для формування траєкторії заряду по годинах (0..23)
    let simWh = initialWh;
    for (let h = 0; h < 24; h++) {
      const step = stepBatteryEnergyWh({
        currentWh: simWh,
        capacityWh,
        usedWh: 0,
        gridChargingWh: (chargingKw[h] ?? 0) * 1000,
        efficiency: eta,
      });
      simWh = step.nextWh;
      batteryHoursWh[h] = simWh;
    }

    if (simWh < targetWh) {
      unmetRechargeWh = Number((targetWh - simWh).toFixed(2));
    }
  }

  let maxLoadKw = 0;
  const hours: HourlyLoadPoint[] = Array.from({ length: 24 }, (_, hour) => {
    const devKw = devicesKw[hour] ?? 0;
    const chgKw = chargingKw[hour] ?? 0;
    const totalKw = devKw + chgKw;
    if (totalKw > maxLoadKw) maxLoadKw = totalKw;

    return {
      hour,
      totalPowerKw: Number(totalKw.toFixed(2)),
      devicesPowerKw: Number(devKw.toFixed(2)),
      chargingPowerKw: Number(chgKw.toFixed(2)),
      batteryWh: Number((batteryHoursWh[hour] ?? 0).toFixed(2)),
      tariffCoeff: getTariffCoefficient(tariffType, hour),
      overLimit: totalKw > maxPowerLimitKw,
      activeDevices: Array.from(new Set(activeDevices[hour] ?? [])),
    };
  });

  return {
    hours,
    unscheduledTasks,
    unmetRechargeWh,
    maxLoadKw: Number(maxLoadKw.toFixed(2)),
  };
}