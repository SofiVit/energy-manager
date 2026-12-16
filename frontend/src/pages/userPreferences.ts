/** Shared settings for Energy Manager. Only English and UAH are supported. */
export type Language = "English";
export type Currency = "UAH";
export type PowerUnit = "kW" | "W";

export type SettingsData = {
  username: string;
  email: string;
  language: Language;
  currency: Currency;
  powerUnit: PowerUnit;
  maxGridPowerKw: number;
};

export const SETTINGS_STORAGE_KEY = "energy-manager-settings-v1";

export const DEFAULT_SETTINGS: SettingsData = {
  username: "Name",
  email: "",
  language: "English",
  currency: "UAH",
  powerUnit: "kW",
  maxGridPowerKw: 3.7,
};

/** Safely read existing preferences. Legacy language, currency, and exchange rates are ignored. */
export function loadSettings(): SettingsData {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    const value = parsed as Partial<SettingsData>;

    return {
      username: typeof value.username === "string"
        ? value.username.slice(0, 100)
        : DEFAULT_SETTINGS.username,
      email: typeof value.email === "string" ? value.email : "",
      language: "English",
      currency: "UAH",
      powerUnit: value.powerUnit === "W" ? "W" : "kW",
      maxGridPowerKw: typeof value.maxGridPowerKw === "number" &&
        Number.isFinite(value.maxGridPowerKw)
        ? Math.min(6, Math.max(1, value.maxGridPowerKw))
        : DEFAULT_SETTINGS.maxGridPowerKw,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Money is calculated and displayed in UAH; no currency conversion occurs. */
export function formatCurrencyFromUah(
  amountUah: number | null,
  _settings: Pick<SettingsData, "currency">,
  withSymbol = true
): string {
  if (amountUah === null || !Number.isFinite(amountUah)) return "—";
  const value = amountUah.toFixed(2);
  return withSymbol ? `₴${value}` : value;
}

/** Display only: power is calculated internally in kW. */
export function formattedPower(valueKw: number, unit: PowerUnit): string {
  return unit === "W" ? String(Math.round(valueKw * 1000)) : valueKw.toFixed(2);
}
