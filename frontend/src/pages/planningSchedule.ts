
import type { UserDevice } from "../api/devicesApi";
import type { EnergySource } from "./planningSources";
import { isTariffConfigured, tariffRateForHour, type TariffMode } from "./energyTariffs";

export type ScheduleSlot =
  | "idle"
  | "day"
  | "night"
  | "bat";

export type PlannedDevice = {
  id: string;
  name: string;
  slots: ScheduleSlot[];
  slotMinutes: number[];
  scheduledMinutes: number;
  requestedMinutes: number;
};

export type PlanningScenario = "cost" | "peak" | "balanced";

type InternalPlanningScenario = PlanningScenario | "baseline";

export type PlanningParameters = {
  scenario?: InternalPlanningScenario;
  dayTariff: number | null;
  nightTariff: number | null;
  tariffType?: TariffMode;
  baseRateUah?: number | null;
  outageHours: number[];
  maxPowerKw?: number;
  sources?: EnergySource[];
};

export type PlanningResult = {
  devices: PlannedDevice[];
  hourlyLoadKw: number[];
  backupHourlyLoadKw: number[];
  backupEnergyWh: number;
  estimatedDailyCost: number | null;
  warnings: string[];
};

type BatteryState = {
  remainingWh: number;
  maxOutputWatts: number;
  hourlyWatts: number[];
};

type Assignment = {
  hour: number;
  minutes: number;
  batteryIndex: number | null;
};

const HOURS = Array.from({ length: 24 }, (_, i) => i);

function isNight(hour: number): boolean {
  return hour >= 23 || hour < 7;
}

function getTariff(
  hour: number,
  parameters: PlanningParameters
): number {
  return tariffRateForHour(hour, parameters) ?? 1;
}

export function generatePlanningSchedule(
  userDevices: UserDevice[],
  parameters: PlanningParameters
): PlanningResult {
  const gridWatts = Array<number>(24).fill(0);
  const backupWatts = Array<number>(24).fill(0);

  const warnings: string[] = [];
  const devices: PlannedDevice[] = [];

  const outageSet = new Set(parameters.outageHours);

  const maxGridWatts =
    parameters.maxPowerKw !== undefined &&
    Number.isFinite(parameters.maxPowerKw) &&
    parameters.maxPowerKw > 0
      ? parameters.maxPowerKw * 1000
      : Infinity;

  const batteries: BatteryState[] = (
    parameters.sources ?? []
  )
    .filter(
      source =>
        (source.type === "station" ||
          source.type === "inverter_battery") &&
        Number.isFinite(source.capacity_wh) &&
        source.capacity_wh > 0 &&
        Number.isFinite(source.max_output_watts) &&
        source.max_output_watts > 0
    )
    .map(source => ({
      remainingWh: source.capacity_wh,
      maxOutputWatts: source.max_output_watts,
      hourlyWatts: Array<number>(24).fill(0),
    }));

  const priorityOrder = {
    high: 0,
    medium: 1,
    low: 2,
  };

  const modeOrder = {
    continuous: 0,
    scheduled: 1,
    flexible: 2,
  };

  const activeDevices = userDevices
    .filter(device => device.is_active)
    .sort((a, b) => {
      // Continuous devices have fixed hours and must be planned first.
      const aContinuous = a.operating_mode === "continuous";
      const bContinuous = b.operating_mode === "continuous";

      if (aContinuous !== bContinuous) {
        return aContinuous ? -1 : 1;
      }

      // For all other devices, importance takes precedence over mode.
      const priorityDifference =
        priorityOrder[a.priority] -
        priorityOrder[b.priority];

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      // With equal priority, Scheduled goes before Flexible.
      return (
        modeOrder[a.operating_mode] -
        modeOrder[b.operating_mode]
      );
    });

  const scenario = parameters.scenario ?? "cost";

  const hasTariffs = isTariffConfigured(parameters);

  // Compare priorities lexicographically: lower is better.
  function compareScores(a: number[], b: number[]): number {
    for (let i = 0; i < a.length; i++) {
      if (Math.abs(a[i] - b[i]) < 0.000001) continue;
      return a[i] - b[i];
    }
    return 0;
  }

  let totalCost = 0;
  let backupEnergyWh = 0;

  function canUseGrid(
    hour: number,
    powerWatts: number
  ): boolean {
    return (
      !outageSet.has(hour) &&
      gridWatts[hour] + powerWatts <= maxGridWatts
    );
  }

  function findBattery(
    hour: number,
    minutes: number,
    powerWatts: number,
    states: BatteryState[] = batteries
  ): number | null {
    const requiredWh = (powerWatts * minutes) / 60;

    for (let index = 0; index < states.length; index++) {
      const battery = states[index];

      if (
        battery.remainingWh + 1e-8 >= requiredWh &&
        battery.hourlyWatts[hour] + powerWatts <=
          battery.maxOutputWatts
      ) {
        return index;
      }
    }

    return null;
  }

  for (const device of activeDevices) {
    const requestedMinutes = Math.floor(
      Math.min(
        1440,
        Math.max(0, device.avg_duration_minutes)
      )
    );

    const powerWatts = device.power_watts;

    if (
      !Number.isFinite(powerWatts) ||
      powerWatts <= 0 ||
      !Number.isFinite(requestedMinutes)
    ) {
      warnings.push(
        `${device.title}: invalid power or duration.`
      );
      continue;
    }

    const slots = Array<ScheduleSlot>(24).fill("idle");
    const slotMinutes = Array<number>(24).fill(0);

    let scheduledMinutes = 0;

    function assign(
      hour: number,
      minutes: number,
      batteryIndex: number | null
    ) {
      if (minutes <= 0) return;

      slotMinutes[hour] = minutes;
      scheduledMinutes += minutes;

      const energyWh = (powerWatts * minutes) / 60;

      if (batteryIndex !== null) {
        const battery = batteries[batteryIndex];

        battery.remainingWh -= energyWh;
        battery.hourlyWatts[hour] += powerWatts;

        backupWatts[hour] += powerWatts;
        backupEnergyWh += energyWh;

        slots[hour] = "bat";
      } else {
        gridWatts[hour] += powerWatts;

        slots[hour] = isNight(hour)
          ? "night"
          : "day";

        if (hasTariffs) {
          totalCost +=
            (energyWh / 1000) *
            getTariff(hour, parameters);
        }
      }
    }

    if (device.operating_mode === "continuous") {
      // Assume operation starts at midnight.
      // Do not move continuous demand to other hours.
      const hoursNeeded = Math.ceil(
        requestedMinutes / 60
      );

      for (let hour = 0; hour < hoursNeeded; hour++) {
        const minutes = Math.min(
          60,
          requestedMinutes - hour * 60
        );

        if (canUseGrid(hour, powerWatts)) {
          assign(hour, minutes, null);
          continue;
        }

        if (
          outageSet.has(hour) &&
          device.allow_backup_power
        ) {
          const index = findBattery(
            hour,
            minutes,
            powerWatts
          );

          if (index !== null) {
            assign(hour, minutes, index);
          }
        }
      }
    } else if (device.operating_mode === "scheduled") {
      // Select a consecutive interval.
      // Prefer using the grid over consuming battery.
      const hoursNeeded = Math.ceil(
        requestedMinutes / 60
      );

      let bestAssignments: Assignment[] | null = null;
      let bestScore: number[] | null = null;

      for (
        let start = 0;
        start <= 24 - hoursNeeded;
        start++
      ) {
        const temporaryBatteries = batteries.map(
          battery => ({
            remainingWh: battery.remainingWh,
            maxOutputWatts: battery.maxOutputWatts,
            hourlyWatts: [...battery.hourlyWatts],
          })
        );

        const assignments: Assignment[] = [];

        let candidateCost = 0;
        let candidateBackupMinutes = 0;
        let valid = true;

        for (let offset = 0; offset < hoursNeeded; offset++) {
          const hour = start + offset;

          const minutes = Math.min(
            60,
            requestedMinutes - offset * 60
          );

          if (canUseGrid(hour, powerWatts)) {
            assignments.push({
              hour,
              minutes,
              batteryIndex: null,
            });

            candidateCost +=
              (powerWatts * minutes / 60000) *
              getTariff(hour, parameters);

            continue;
          }

          if (
            !outageSet.has(hour) ||
            !device.allow_backup_power
          ) {
            valid = false;
            break;
          }

          const batteryIndex = findBattery(
            hour,
            minutes,
            powerWatts,
            temporaryBatteries
          );

          if (batteryIndex === null) {
            valid = false;
            break;
          }

          const temporary =
            temporaryBatteries[batteryIndex];

          temporary.remainingWh -=
            (powerWatts * minutes) / 60;

          temporary.hourlyWatts[hour] += powerWatts;

          candidateBackupMinutes += minutes;

          assignments.push({
            hour,
            minutes,
            batteryIndex,
          });
        }

        if (!valid) continue;

        // Preview the grid after this uninterrupted interval.
        const candidateGrid = [...gridWatts];
        for (const assignment of assignments) {
          if (assignment.batteryIndex === null) {
            candidateGrid[assignment.hour] += powerWatts;
          }
        }
        const peak = Math.max(0, ...candidateGrid);
        const unevenness = candidateGrid.reduce(
          (sum, watts) => sum + watts * watts,
          0
        );

        // All scenarios prefer avoiding unnecessary battery use.
        // Cost: cheapest hours; Peak: smallest highest-hour demand;
        // Balanced: smallest sum of squared hourly demand.
        const score =
          scenario === "baseline"
            ? [candidateBackupMinutes, start]
            : scenario === "peak"
              ? [candidateBackupMinutes, peak, candidateCost, unevenness, start]
              : scenario === "balanced"
                ? [candidateBackupMinutes, unevenness, peak, candidateCost, start]
                : [candidateBackupMinutes, candidateCost, peak, unevenness, start];

        if (bestScore === null || compareScores(score, bestScore) < 0) {
          bestScore = score;
          bestAssignments = assignments;
        }
      }

      if (bestAssignments !== null) {
        for (const assignment of bestAssignments) {
          assign(
            assignment.hour,
            assignment.minutes,
            assignment.batteryIndex
          );
        }
      }
    } else {
      // Flexible devices can be placed in any available hour.
      // Recalculate priorities after each assignment so later
      // hours respond to the updated hourly load.
      const assignedHours = new Set<number>();
      let remainingMinutes = requestedMinutes;

      while (remainingMinutes > 0) {
        const candidateHours = HOURS.filter(
          hour =>
            !assignedHours.has(hour) &&
            canUseGrid(hour, powerWatts)
        );

        if (candidateHours.length === 0) break;

        const currentPeak = Math.max(0, ...gridWatts);

        function hourScore(hour: number): number[] {
          const peak = Math.max(
            currentPeak,
            gridWatts[hour] + powerWatts
          );
          const extraSquare =
            (gridWatts[hour] + powerWatts) ** 2 -
            gridWatts[hour] ** 2;
          const price = getTariff(hour, parameters);

          if (scenario === "baseline") return [hour];
          if (scenario === "peak") {
            return [peak, price, gridWatts[hour], hour];
          }
          if (scenario === "balanced") {
            return [extraSquare, peak, price, hour];
          }
          return [price, gridWatts[hour], hour];
        }

        candidateHours.sort((a, b) =>
          compareScores(hourScore(a), hourScore(b))
        );

        const hour = candidateHours[0];
        const minutes = Math.min(60, remainingMinutes);
        assign(hour, minutes, null);
        assignedHours.add(hour);
        remainingMinutes -= minutes;
      }

      // Use backup only if grid hours are insufficient.
      if (
        remainingMinutes > 0 &&
        device.allow_backup_power
      ) {
        for (const hour of HOURS) {
          if (remainingMinutes <= 0) break;
          if (!outageSet.has(hour)) continue;

          const minutes = Math.min(
            60,
            remainingMinutes
          );

          const batteryIndex = findBattery(
            hour,
            minutes,
            powerWatts
          );

          if (batteryIndex === null) continue;

          assign(hour, minutes, batteryIndex);
          remainingMinutes -= minutes;
        }
      }
    }

    if (scheduledMinutes < requestedMinutes) {
      warnings.push(
        `${device.title}: ${
          requestedMinutes - scheduledMinutes
        } minutes could not be scheduled.`
      );
    }

    if (
      device.operating_mode === "continuous" &&
      scheduledMinutes < requestedMinutes
    ) {
      warnings.push(
        `${device.title}: continuous operation may be interrupted.`
      );
    }

    devices.push({
      id: device.id,
      name: device.title,
      slots,
      slotMinutes,
      scheduledMinutes,
      requestedMinutes,
    });
  }

  // An incomplete or invalid daily plan cannot yield a reliable full-day cost.
  const allActiveDevicesScheduled =
    activeDevices.length > 0 &&
    activeDevices.every(device => {
      const planned = devices.find(item => item.id === device.id);
      return planned !== undefined &&
        planned.scheduledMinutes >= planned.requestedMinutes - 0.01;
    });

  return {
    devices,

    hourlyLoadKw: gridWatts.map(
      watts => Number((watts / 1000).toFixed(3))
    ),

    backupHourlyLoadKw: backupWatts.map(
      watts => Number((watts / 1000).toFixed(3))
    ),

    backupEnergyWh: Number(
      backupEnergyWh.toFixed(2)
    ),

    // Battery charging cost is not modeled yet.
    estimatedDailyCost:
      hasTariffs && backupEnergyWh === 0 && allActiveDevicesScheduled
        ? Number(totalCost.toFixed(2))
        : null,

    warnings,
  };
}
