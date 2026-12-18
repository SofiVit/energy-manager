export type TariffType = 'single' | 'dual' | 'triple';

export interface TariffCalculationInput {
  energyKWh: number;
  tariffType: TariffType;
  baseRateUah: number;
  hourOfDay?: number;
}

export function getTariffCoefficient(tariffType: TariffType, hourOfDay: number): number {
  const h = ((hourOfDay % 24) + 24) % 24;

  if (tariffType === 'dual') {
    return h >= 23 || h < 7 ? 0.5 : 1.0;
  }

  if (tariffType === 'triple') {
    if (h >= 23 || h < 7) return 0.4;
    if ((h >= 8 && h < 11) || (h >= 20 && h < 22)) return 1.5;
    return 1.0;
  }

  return 1.0;
}

/**
 * Базовий розрахунок вартості для однієї години/порції
 */
export function calculateElectricityCost(input: TariffCalculationInput): number {
  const { energyKWh, tariffType, baseRateUah, hourOfDay = 12 } = input;
  if (energyKWh <= 0 || baseRateUah <= 0) return 0;

  const coefficient = getTariffCoefficient(tariffType, hourOfDay);
  return Number((energyKWh * baseRateUah * coefficient).toFixed(2));
}

export interface HourlyEnergyBreakdown {
  hour: number;
  devicesGridKWh: number;    // Енергія приладів безпосередньо з мережі
  chargingGridKWh: number;   // Енергія мережі на заряджання АКБ
  batteryDischargedKWh?: number; // Довідково: не оплачується вдруге
}

export interface DailyCostResult {
  totalCostUah: number;
  devicesCostUah: number;
  chargingCostUah: number;
  hourlyCostsUah: number[];
}

/**
 * Загальна добова вартість:
 * C_daily = Σ (E_devices_grid[h] + E_charging_grid[h]) * Tariff[h]
 */
export function calculateDailyElectricityCost(params: {
  hourly: HourlyEnergyBreakdown[];
  tariffType: TariffType;
  baseRateUah: number;
}): DailyCostResult {
  const { hourly, tariffType, baseRateUah } = params;
  const hourlyCostsUah: number[] = [];

  let devicesCostUah = 0;
  let chargingCostUah = 0;

  for (let h = 0; h < 24; h++) {
    const item = hourly[h];
    const coeff = getTariffCoefficient(tariffType, h);
    const rate = baseRateUah * coeff;

    const devCost = (item?.devicesGridKWh ?? 0) * rate;
    const chgCost = (item?.chargingGridKWh ?? 0) * rate;

    devicesCostUah += devCost;
    chargingCostUah += chgCost;
    hourlyCostsUah.push(Number((devCost + chgCost).toFixed(2)));
  }

  const totalCostUah = devicesCostUah + chargingCostUah;

  return {
    totalCostUah: Number(totalCostUah.toFixed(2)),
    devicesCostUah: Number(devicesCostUah.toFixed(2)),
    chargingCostUah: Number(chargingCostUah.toFixed(2)),
    hourlyCostsUah,
  };
}

/**
 * Економія за 30 днів за однакових початкових умов:
 * Savings_30 = (Cost_before - Cost_after) * 30
 */
export function calculateMonthlySavingsUah(costBeforeDaily: number, costAfterDaily: number): number {
  return Number(((costBeforeDaily - costAfterDaily) * 30).toFixed(2));
}