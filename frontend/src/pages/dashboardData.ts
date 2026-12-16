
import type { UserDevice } from "../api/devicesApi";

const days = [
  "Mon", "Tue", "Wed", "Thu",
  "Fri", "Sat", "Sun",
];

const categoryNames: Record<string, string> = {
  "Electronics & Workspace": "Electronics",
  "Kitchen Appliances": "Kitchen",
  "Large Home Appliances": "Large Home Appliances",
  "Climate & Heating": "Climate",
  "Household Appliances": "Household",
};

const colors: Record<string, string> = {
  Kitchen: "#60D94F",
  Household: "#FFD600",
  Electronics: "#3978FF",
  Climate: "#F5F5F5",
  Lighting: "#AE80FF",
  Other: "#B5B5B5",
  "Large Home Appliances": "#FFD600",
};

export function calculateEnergyKWh(
  powerWatts: number,
  durationMinutes: number
): number {
  if (
    !Number.isFinite(powerWatts) ||
    !Number.isFinite(durationMinutes) ||
    powerWatts <= 0 ||
    durationMinutes <= 0
  ) {
    return 0;
  }

  return Number(
    ((powerWatts / 1000) * (durationMinutes / 60)).toFixed(4)
  );
}

export function calculateDashboard(
  deviceList: UserDevice[],
  singleRateUah: number | null = null,
  calculatedWeeklyCostUah?: number | null
) {
  const activeDevices = deviceList.filter(
    device => device.is_active
  );

  const dailyConsumption = activeDevices.reduce(
    (total, device) =>
      total +
      calculateEnergyKWh(
        device.power_watts,
        device.avg_duration_minutes
      ),
    0
  );

  const weeklyData = days.map(day => ({
    day,
    kwh: Number(dailyConsumption.toFixed(4)),
  }));

  const totalConsumption = dailyConsumption * 7;

  const singleTariffCost =
    singleRateUah !== null &&
    Number.isFinite(singleRateUah) &&
    singleRateUah >= 0
      ? Number(
          (totalConsumption * singleRateUah).toFixed(2)
        )
      : null;

  const totalCost =
    calculatedWeeklyCostUah === undefined
      ? singleTariffCost
      : calculatedWeeklyCostUah !== null &&
          Number.isFinite(calculatedWeeklyCostUah) &&
          calculatedWeeklyCostUah >= 0
        ? Number(calculatedWeeklyCostUah.toFixed(2))
        : null;

  const categoryTotals: Record<string, number> = {};

  activeDevices.forEach(device => {
    const category =
      categoryNames[device.category_name ?? ""] ??
      device.category_name ??
      "Other";

    const consumption =
      calculateEnergyKWh(
        device.power_watts,
        device.avg_duration_minutes
      ) * 7;

    categoryTotals[category] =
      (categoryTotals[category] ?? 0) + consumption;
  });

  const categoryData = Object.entries(categoryTotals)
    .filter(([, value]) => value > 0)
    .map(([name, value]) => ({
      name,
      value: Number(value.toFixed(4)),
      percentage:
        totalConsumption > 0
          ? (value / totalConsumption) * 100
          : 0,
      color: colors[name] ?? colors.Other,
    }));

  const topDevice = [...activeDevices].sort(
    (a, b) =>
      calculateEnergyKWh(
        b.power_watts,
        b.avg_duration_minutes
      ) -
      calculateEnergyKWh(
        a.power_watts,
        a.avg_duration_minutes
      )
  )[0];

  return {
    weeklyData,
    totalConsumption: Number(
      totalConsumption.toFixed(4)
    ),
    totalCost,
    activeDevicesCount: activeDevices.length,
    categoryData,
    topDevice: topDevice?.title ?? null,
  };
}
