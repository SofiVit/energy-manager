export interface BatterySourceInput {
  id: string;
  title: string;
  type: 'station' | 'inverter_battery' | string;
  capacityWh: number;
  maxOutputWatts: number;
  chargeTimeMinutes: number | null;
  initialChargePercent?: number;
  // Optional DB parameters: old callers keep legacy defaults when omitted.
  chargeEfficiencyPercent?: number;
  dischargeEfficiencyPercent?: number;
  minChargePercent?: number;
}

export interface BatteryRuntimeState {
  id: string;
  title: string;
  type: string;
  capacityWh: number;
  maxOutputWatts: number;
  chargeTimeMinutes: number | null;
  initialWh: number;
  remainingWh: number;
  chargedFromGridWh: number;
  dischargedWh: number;
  chargingCostRawUah: number;
  chargingCostUah: number;
  assumedInitialCharge: boolean;
  chargeEfficiencyPercent?: number;
  dischargeEfficiencyPercent?: number;
  minChargePercent?: number;
}

export interface BatteryDischargeRequest {
  devicePowerWatts: number;
  durationMinutes: number;
  allowBackupPower: boolean;
}

export interface BatteryDischargeResult {
  suppliedMinutes: number;
  unmetMinutes: number;
  suppliedWh: number;
  unmetWh: number;
  allocations: Array<{ sourceId: string; wh: number; watts: number }>;
  reason?: 'BACKUP_DISABLED' | 'INSUFFICIENT_OUTPUT_POWER' | 'INSUFFICIENT_BATTERY';
}

export function calculateEnergyKWh(powerWatts: number, durationMinutes: number): number {
  if (powerWatts <= 0 || durationMinutes <= 0) return 0;
  const energy = (powerWatts * durationMinutes) / 60000;
  return Number(energy.toFixed(4));
}

// A battery's reserve stays in storage; efficiency converts stored Wh to useful Wh.
function reserveWh(battery: BatteryRuntimeState): number {
  const percent = Math.min(90, Math.max(0, battery.minChargePercent ?? 0));
  return (battery.capacityWh * percent) / 100;
}

function dischargeEfficiency(battery: BatteryRuntimeState): number {
  const percent = battery.dischargeEfficiencyPercent ?? 100;
  return Math.min(1, Math.max(0.5, percent / 100));
}

function availableOutputWh(battery: BatteryRuntimeState): number {
  const storedWh = Math.max(0, battery.remainingWh - reserveWh(battery));
  return storedWh * dischargeEfficiency(battery);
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
      initialWh: remainingWh,
      remainingWh,
      chargedFromGridWh: 0,
      dischargedWh: 0,
      chargingCostRawUah: 0,
      chargingCostUah: 0,
      assumedInitialCharge: !hasExplicitCharge,
      chargeEfficiencyPercent: src.chargeEfficiencyPercent,
      dischargeEfficiencyPercent: src.dischargeEfficiencyPercent,
      minChargePercent: src.minChargePercent,
    };
  });
}

export function canBatterySupplyDevicePower(
  battery: Pick<BatteryRuntimeState, 'maxOutputWatts' | 'remainingWh'>,
  devicePowerWatts: number,
  alreadyUsedWattsInSlot: number = 0,
): boolean {
  if (devicePowerWatts <= 0 || battery.remainingWh <= 0) return false;
  if (battery.maxOutputWatts <= 0) return false;
  return alreadyUsedWattsInSlot + devicePowerWatts <= battery.maxOutputWatts + 1e-6;
}

export function dischargeBatteriesForDeviceSlot(
  batteries: BatteryRuntimeState[],
  usedWattsByBatteryId: Map<string, number>,
  req: BatteryDischargeRequest,
): BatteryDischargeResult {
  const fullWh = Number(
    ((Math.max(0, req.devicePowerWatts) * Math.max(0, req.durationMinutes)) / 60).toFixed(4),
  );

  if (!req.allowBackupPower) {
    return {
      suppliedMinutes: 0,
      unmetMinutes: req.durationMinutes,
      suppliedWh: 0,
      unmetWh: fullWh,
      allocations: [],
      reason: 'BACKUP_DISABLED',
    };
  }

  if (req.devicePowerWatts <= 0 || req.durationMinutes <= 0) {
    return {
      suppliedMinutes: 0,
      unmetMinutes: 0,
      suppliedWh: 0,
      unmetWh: 0,
      allocations: [],
    };
  }

  const eligible = batteries.filter((bat) => {
    const usedWatts = usedWattsByBatteryId.get(bat.id) ?? 0;
    return canBatterySupplyDevicePower(bat, req.devicePowerWatts, usedWatts);
  });

  if (eligible.length === 0) {
    return {
      suppliedMinutes: 0,
      unmetMinutes: req.durationMinutes,
      suppliedWh: 0,
      unmetWh: fullWh,
      allocations: [],
      reason: 'INSUFFICIENT_OUTPUT_POWER',
    };
  }

  const totalEligibleWh = eligible.reduce((sum, b) => sum + availableOutputWh(b), 0);
  const maxAffordableMinutes = Math.min(
    req.durationMinutes,
    Math.floor((totalEligibleWh * 60) / req.devicePowerWatts + 1e-6),
  );

  if (maxAffordableMinutes <= 0) {
    return {
      suppliedMinutes: 0,
      unmetMinutes: req.durationMinutes,
      suppliedWh: 0,
      unmetWh: fullWh,
      allocations: [],
      reason: 'INSUFFICIENT_BATTERY',
    };
  }

  let remainingWhToSupply = (req.devicePowerWatts * maxAffordableMinutes) / 60;
  const allocations: Array<{ sourceId: string; wh: number; watts: number }> = [];

  for (const bat of eligible) {
    if (remainingWhToSupply <= 1e-6) break;
    const deliveredWh = Math.min(availableOutputWh(bat), remainingWhToSupply);
    if (deliveredWh <= 0) continue;

    const storedWh = deliveredWh / dischargeEfficiency(bat);
    // Round only the resulting state, never below the mandatory reserve.
    const oldRemainingWh = bat.remainingWh;
    bat.remainingWh = Math.max(
      reserveWh(bat),
      Number((bat.remainingWh - storedWh).toFixed(2)),
    );
    const removedWh = oldRemainingWh - bat.remainingWh;
    bat.dischargedWh = Number((bat.dischargedWh + removedWh).toFixed(2));
    remainingWhToSupply = Number((remainingWhToSupply - deliveredWh).toFixed(4));

    const prevWatts = usedWattsByBatteryId.get(bat.id) ?? 0;
    usedWattsByBatteryId.set(bat.id, Number((prevWatts + req.devicePowerWatts).toFixed(2)));

    allocations.push({
      sourceId: bat.id,
      wh: Number(deliveredWh.toFixed(2)),
      watts: req.devicePowerWatts,
    });
  }

  const suppliedWh = Number(((req.devicePowerWatts * maxAffordableMinutes) / 60).toFixed(2));
  const unmetMinutes = req.durationMinutes - maxAffordableMinutes;
  const unmetWh = Number((fullWh - suppliedWh).toFixed(2));

  return {
    suppliedMinutes: maxAffordableMinutes,
    unmetMinutes,
    suppliedWh,
    unmetWh: Math.max(0, unmetWh),
    allocations,
    reason: unmetMinutes > 0 ? 'INSUFFICIENT_BATTERY' : undefined,
  };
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
    const availableWh = availableOutputWh(bat);
    if (availableWh <= 0) continue;

    // Legacy helper assumes a one-hour slot for its Watt-to-Wh cap.
    const maxSlotWh = bat.maxOutputWatts > 0 ? bat.maxOutputWatts : availableWh;
    const deliveredWh = Math.min(availableWh, maxSlotWh, remainingNeed);

    if (deliveredWh > 0) {
      const oldRemainingWh = bat.remainingWh;
      const storedWh = deliveredWh / dischargeEfficiency(bat);
      bat.remainingWh = Math.max(
        reserveWh(bat),
        Number((bat.remainingWh - storedWh).toFixed(2)),
      );
      bat.dischargedWh = Number(
        (bat.dischargedWh + oldRemainingWh - bat.remainingWh).toFixed(2),
      );
      remainingNeed = Number((remainingNeed - deliveredWh).toFixed(2));
      allocations.push({ sourceId: bat.id, wh: Number(deliveredWh.toFixed(2)) });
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
  const defaultEff = Math.min(1, Math.max(0.1, efficiency));
  let budgetKw = Math.max(0, availableGridKw);
  let totalChargeWh = 0;
  let totalGridDrawKw = 0;
  let totalChargingCostRawUah = 0;
  const allocations: Array<{ sourceId: string; chargeWh: number; gridDrawKw: number }> = [];

  for (const bat of batteries) {
    if (budgetKw <= 0.001) break;
    const deficitWh = Math.max(0, bat.capacityWh - bat.remainingWh);
    if (deficitWh <= 0) continue;

    const eff = bat.chargeEfficiencyPercent == null
      ? defaultEff
      : Math.min(1, Math.max(0.5, bat.chargeEfficiencyPercent / 100));

    const chargeMinutes =
      bat.chargeTimeMinutes && bat.chargeTimeMinutes > 0 ? bat.chargeTimeMinutes : 240;
    const nominalChargeWatts = bat.capacityWh / (chargeMinutes / 60);
    const maxChargeKw =
      Math.min(nominalChargeWatts, bat.maxOutputWatts || nominalChargeWatts) / 1000;

    const drawKw = Math.min(budgetKw, maxChargeKw);
    const rawEnergyWh = drawKw * 1000;
    const storedWh = Math.min(deficitWh, rawEnergyWh * eff);
    const actualDrawKw = storedWh / eff / 1000;

    if (storedWh > 0) {
      bat.remainingWh = Number((bat.remainingWh + storedWh).toFixed(2));
      bat.chargedFromGridWh = Number((bat.chargedFromGridWh + actualDrawKw * 1000).toFixed(2));
      const costRaw = actualDrawKw * Math.max(0, ratePerKwhUah);
      bat.chargingCostRawUah = Number((bat.chargingCostRawUah + costRaw).toFixed(4));
      bat.chargingCostUah = Number(bat.chargingCostRawUah.toFixed(2));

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