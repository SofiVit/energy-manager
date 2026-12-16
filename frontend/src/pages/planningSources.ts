
import { sourcesApi, type UserSource } from "../api/sourcesApi";

export type EnergySource = Pick<
  UserSource,
  | "id"
  | "title"
  | "type"
  | "capacity_wh"
  | "max_output_watts"
  | "charge_time_minutes"
>;

export async function loadPlanningSources(): Promise<EnergySource[]> {
  return sourcesApi.getSources();
}

export function getBatterySources(
  sources: EnergySource[]
): EnergySource[] {
  return sources.filter(
    source =>
      (source.type === "station" ||
        source.type === "inverter_battery") &&
      source.capacity_wh > 0 &&
      source.max_output_watts > 0
  );
}

export function estimateMaxBatteryRuntime(
  source: EnergySource,
  devicePowerWatts: number
): number | null {
  if (
    source.type === "generator" ||
    source.capacity_wh <= 0 ||
    devicePowerWatts <= 0 ||
    devicePowerWatts > source.max_output_watts
  ) {
    return null;
  }

  const hours = source.capacity_wh / devicePowerWatts;

  return Number(hours.toFixed(2));
}
