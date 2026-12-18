/**
 * Розрахунок спожитої енергії в кВт·год
 * Формула: (Потужність Вт / 1000) * (Тривалість хвилини / 60)
 */
export function calculateEnergyKWh(powerWatts: number, durationMinutes: number): number {
  if (powerWatts <= 0 || durationMinutes <= 0) return 0;
  const energy = (powerWatts / 1000) * (durationMinutes / 60);
  return Number(energy.toFixed(4));
}

export interface BatteryRuntimeInput {
  batteryCapacityWh: number;
  activeDevicesPowerWatts: number;
  currentChargePercent?: number; // 0..100, за замовчуванням 100
  efficiency?: number;           // η (0..1], за замовчуванням 0.9
}

export interface BatteryRuntimeResult {
  hasLoad: boolean;
  hours: number | null;
  minutes: number | null;
  totalHours: number | null;
  usableEnergyWh: number;
}

/**
 * Розрахунок часу роботи від акумулятора з урахуванням поточного заряду та ККД.
 * Якщо навантаження 0 — повертає відсутність розрахунку (hours: null, minutes: null).
 */
export function calculateBatteryRuntime(
  batteryCapacityWhOrInput: number | BatteryRuntimeInput,
  activeDevicesPowerWattsArg?: number
): BatteryRuntimeResult {
  const input: BatteryRuntimeInput =
    typeof batteryCapacityWhOrInput === 'number'
      ? {
          batteryCapacityWh: batteryCapacityWhOrInput,
          activeDevicesPowerWatts: activeDevicesPowerWattsArg ?? 0,
        }
      : batteryCapacityWhOrInput;

  const efficiency = Math.min(1, Math.max(0.05, input.efficiency ?? 0.9));
  const chargeRatio = Math.min(1, Math.max(0, (input.currentChargePercent ?? 100) / 100));
  const usableEnergyWh = Math.max(0, input.batteryCapacityWh) * chargeRatio * efficiency;

  if (input.activeDevicesPowerWatts <= 0 || usableEnergyWh <= 0) {
    return {
      hasLoad: false,
      hours: null,
      minutes: null,
      totalHours: null,
      usableEnergyWh: Number(usableEnergyWh.toFixed(2)),
    };
  }

  const totalHours = usableEnergyWh / input.activeDevicesPowerWatts;
  const totalMinutes = Math.round(totalHours * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return {
    hasLoad: true,
    hours,
    minutes,
    totalHours: Number(totalHours.toFixed(2)),
    usableEnergyWh: Number(usableEnergyWh.toFixed(2)),
  };
}

/**
 * Енергія, яку потрібно взяти з мережі для відновлення E_used Вт·год
 * E_recharge = E_used / η
 */
export function calculateRechargeEnergyWh(energyUsedWh: number, efficiency: number = 0.9): number {
  if (energyUsedWh <= 0) return 0;
  const eta = Math.min(1, Math.max(0.05, efficiency));
  return Number((energyUsedWh / eta).toFixed(2));
}

/**
 * Оцінка номінальної потужності заряджання (Вт) за ємністю та часом заряду
 * P_charge = Capacity_Wh / ((charge_time_minutes / 60) * η)
 */
export function calculateChargingPowerWatts(
  capacityWh: number,
  chargeTimeMinutes: number,
  efficiency: number = 0.9
): number {
  if (capacityWh <= 0 || chargeTimeMinutes <= 0) return 0;
  const eta = Math.min(1, Math.max(0.05, efficiency));
  const hours = chargeTimeMinutes / 60;
  return Number((capacityWh / (hours * eta)).toFixed(2));
}

/**
 * Баланс енергії акумулятора за крок/годину:
 * E_next = clamp(E_current - E_used + η * E_grid_charging, 0, Capacity)
 */
export function stepBatteryEnergyWh(params: {
  currentWh: number;
  capacityWh: number;
  usedWh: number;
  gridChargingWh: number;
  efficiency?: number;
}): { nextWh: number; overflowWh: number; deficitWh: number } {
  const eta = Math.min(1, Math.max(0.05, params.efficiency ?? 0.9));
  const rawNext = params.currentWh - params.usedWh + eta * params.gridChargingWh;

  const deficitWh = rawNext < 0 ? Math.abs(rawNext) : 0;
  const overflowWh = rawNext > params.capacityWh ? rawNext - params.capacityWh : 0;
  const nextWh = Math.min(params.capacityWh, Math.max(0, rawNext));

  return {
    nextWh: Number(nextWh.toFixed(2)),
    overflowWh: Number(overflowWh.toFixed(2)),
    deficitWh: Number(deficitWh.toFixed(2)),
  };
}