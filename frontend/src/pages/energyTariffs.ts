/**
 * Tariff rules shared by Planning, Optimization, and Analytics.
 * 'custom' preserves the user's existing independently editable day/night rates.
 * single/dual/triple match the backend's zone coefficients.
 */
export type TariffMode = "custom" | "single" | "dual" | "triple";

export type TariffParameters = {
  tariffType?: TariffMode;
  baseRateUah?: number | null;
  dayTariff: number | null;
  nightTariff: number | null;
};

export function isValidTariff(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isTariffConfigured(settings: TariffParameters): boolean {
  if (!settings.tariffType || settings.tariffType === "custom") {
    return isValidTariff(settings.dayTariff) &&
      isValidTariff(settings.nightTariff);
  }
  return isValidTariff(settings.baseRateUah);
}

export function tariffRateForHour(
  hour: number,
  settings: TariffParameters
): number | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!isTariffConfigured(settings)) return null;

  const night = hour >= 23 || hour < 7;
  const mode = settings.tariffType ?? "custom";

  if (mode === "custom") {
    return night ? settings.nightTariff : settings.dayTariff;
  }

  const base = settings.baseRateUah!;
  if (mode === "single") return base;
  if (mode === "dual") return base * (night ? 0.5 : 1);

  // Triple-zone tariff from backend/src/math/tariffCalculator.ts.
  if (night) return base * 0.4;
  if ((hour >= 8 && hour < 11) || (hour >= 20 && hour < 22)) {
    return base * 1.5;
  }
  return base;
}

export function tariffModeLabel(mode: TariffMode): string {
  return {
    custom: "Custom day / night",
    single: "Single-zone",
    dual: "Dual-zone",
    triple: "Triple-zone",
  }[mode];
}
