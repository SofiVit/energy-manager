export interface BatterySourceInput {
  id: string;
  title: string;
  type: 'station' | 'inverter_battery' | string;
  capacityWh: number;
  maxOutputWatts: number;
  chargeTimeMinutes: number | null;
  initialChargePercent?: number;
}

export interface BatteryRuntimeState {
  id: string;
  title: string;
  type: string;
  capacityWh: number;
  maxOutputWatts: number;
  chargeTimeMinutes: number | null;
  remainingWh: number;
  chargedFromGridWh: number;
  dischargedWh: number;
  chargingCostUah: number;
  assumedInitialCharge: boolean;
}

export function calculateEnergyKWh(powerWatts: number, durationMinutes: number): number {
  if (powerWatts <= 0 || durationMinutes <= 0) return 0;
  const energy = (powerWatts * durationMinutes) / 60000;
  return Number(energy.toFixed(4));
}

export function calculateBatteryRuntime(
  batteryCapacityWh: number,
  activeDevicesPowerWatts: number,
): { hours: number; minutes: number } {
  if (activeDevicesPowerWatts <= 0) {
    return { hours: 999, minutes: 59 };
  }

  const totalHours = batteryCapacityWh / activeDevicesPowerWatts;
  const hours = Math.floor(totalHours);
  const minutes = Math.round((totalHours - hours) * 60);

  return { hours, minutes };
}

export function createBatteryStates(
  sources: BatterySourceInput[],
  defaultInitialChargePercent: number = 100,
): BatteryRuntimeState[] {
  return sources.map((src) => {
    const hasExplicitCharge = typeof src.initialChargePercent === 'number';
    const pct = Math.min(
      100,
      Math.max(0, src.initialChargePercent ?? defaultInitialChargePercent),
    );
    const remainingWh = Number(((src.capacityWh * pct) / 100).toFixed(2));

    return {
      id: src.id,
      title: src.title,
      type: src.type,
      capacityWh: src.capacityWh,
      maxOutputWatts: src.maxOutputWatts,
      chargeTimeMinutes: src.chargeTimeMinutes,
      remainingWh,
      chargedFromGridWh: 0,
      dischargedWh: 0,
      chargingCostUah: 0,
      assumedInitialCharge: !hasExplicitCharge,
    };
  });
}

export function dischargeBatteriesForMinutes(
  batteries: BatteryRuntimeState[],
  requiredWh: number,
  allowBackupPower: boolean,
): {
  suppliedWh: number;
  unmetWh: number;
  allocations: Array<{ sourceId: string; wh: number }>;
} {
  if (!allowBackupPower || requiredWh <= 0) {
    return { suppliedWh: 0, unmetWh: requiredWh, allocations: [] };
  }

  let remainingNeed = requiredWh;
  const allocations: Array<{ sourceId: string; wh: number }> = [];

  for (const bat of batteries) {
    if (remainingNeed <= 0) break;
    if (bat.remainingWh <= 0) continue;

    const maxSlotWh = bat.maxOutputWatts > 0 ? bat.maxOutputWatts : bat.remainingWh;
    const takeWh = Math.min(bat.remainingWh, maxSlotWh, remainingNeed);

    if (takeWh > 0) {
      bat.remainingWh = Number((bat.remainingWh - takeWh).toFixed(2));
      bat.dischargedWh = Number((bat.dischargedWh + takeWh).toFixed(2));
      remainingNeed = Number((remainingNeed - takeWh).toFixed(2));
      allocations.push({ sourceId: bat.id, wh: takeWh });
    }
  }

  const suppliedWh = Number((requiredWh - remainingNeed).toFixed(2));
  return {
    suppliedWh,
    unmetWh: Math.max(0, remainingNeed),
    allocations,
  };
}

export function chargeBatteriesFromGrid(
  batteries: BatteryRuntimeState[],
  availableGridKw: number,
  ratePerKwhUah: number,
  efficiency: number = 0.9,
): {
  totalChargeWh: number;
  totalGridDrawKw: number;
  totalChargingCostRawUah: number;
  allocations: Array<{ sourceId: string; chargeWh: number; gridDrawKw: number }>;
} {
  const eff = Math.min(1, Math.max(0.1, efficiency));
  let budgetKw = Math.max(0, availableGridKw);
  let totalChargeWh = 0;
  let totalGridDrawKw = 0;
  let totalChargingCostRawUah = 0;
  const allocations: Array<{ sourceId: string; chargeWh: number; gridDrawKw: number }> = [];

  for (const bat of batteries) {
    if (budgetKw <= 0.001) break;
    const deficitWh = Math.max(0, bat.capacityWh - bat.remainingWh);
    if (deficitWh <= 0) continue;

    const chargeMinutes = bat.chargeTimeMinutes && bat.chargeTimeMinutes > 0
      ? bat.chargeTimeMinutes
      : 240;
    const nominalChargeWatts = bat.capacityWh / (chargeMinutes / 60);
    const maxChargeKw = Math.min(nominalChargeWatts, bat.maxOutputWatts || nominalChargeWatts) / 1000;

    const drawKw = Math.min(budgetKw, maxChargeKw);
    const rawEnergyWh = drawKw * 1000;
    const storedWh = Math.min(deficitWh, rawEnergyWh * eff);
    const actualDrawKw = storedWh / eff / 1000;

    if (storedWh > 0) {
      bat.remainingWh = Number((bat.remainingWh + storedWh).toFixed(2));
      bat.chargedFromGridWh = Number((bat.chargedFromGridWh + actualDrawKw * 1000).toFixed(2));
      const costRaw = (actualDrawKw) * Math.max(0, ratePerKwhUah);
      bat.chargingCostUah = Number((bat.chargingCostUah + costRaw).toFixed(2));

      budgetKw = Number((budgetKw - actualDrawKw).toFixed(4));
      totalChargeWh = Number((totalChargeWh + storedWh).toFixed(2));
      totalGridDrawKw = Number((totalGridDrawKw + actualDrawKw).toFixed(4));
      totalChargingCostRawUah += costRaw;
      allocations.push({
        sourceId: bat.id,
        chargeWh: storedWh,
        gridDrawKw: actualDrawKw,
      });
    }
  }

  return {
    totalChargeWh,
    totalGridDrawKw,
    totalChargingCostRawUah,
    allocations,
  };
}