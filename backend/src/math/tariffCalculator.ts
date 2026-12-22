export type TariffType = 'single' | 'dual' | 'triple' | 'custom';

export interface TariffCalculationInput {
  energyKWh: number;
  tariffType: TariffType;
  baseRateUah: number;
  hourOfDay?: number;
  dayRateUah?: number | null;
  nightRateUah?: number | null;
  nightStartHour?: number; // по умолчанию 23
  nightEndHour?: number;   // по умолчанию 7
}

export function isNightHour(
  hourOfDay: number,
  nightStartHour: number = 23,
  nightEndHour: number = 7,
): boolean {
  const h = ((Math.floor(hourOfDay) % 24) + 24) % 24;
  const start = ((Math.floor(nightStartHour) % 24) + 24) % 24;
  const end = ((Math.floor(nightEndHour) % 24) + 24) % 24;

  if (start === end) return false;
  if (start > end) return h >= start || h < end;
  return h >= start && h < end;
}

export function getTariffRateForHour(input: Omit<TariffCalculationInput, 'energyKWh'>): number {
  const {
    tariffType,
    baseRateUah,
    hourOfDay = 12,
    dayRateUah,
    nightRateUah,
    nightStartHour = 23,
    nightEndHour = 7,
  } = input;

  const h = ((Math.floor(hourOfDay) % 24) + 24) % 24;
  const isNight = isNightHour(h, nightStartHour, nightEndHour);

  if (tariffType === 'custom') {
    if (isNight && typeof nightRateUah === 'number' && Number.isFinite(nightRateUah) && nightRateUah >= 0) {
      return nightRateUah;
    }
    if (!isNight && typeof dayRateUah === 'number' && Number.isFinite(dayRateUah) && dayRateUah >= 0) {
      return dayRateUah;
    }
    return Math.max(0, baseRateUah);
  }

  if (tariffType === 'dual') {
    return Math.max(0, baseRateUah) * (isNight ? 0.5 : 1.0);
  }

  if (tariffType === 'triple') {
    if (isNight) return Math.max(0, baseRateUah) * 0.4;
    if ((h >= 8 && h < 11) || (h >= 20 && h < 22)) {
      return Math.max(0, baseRateUah) * 1.5;
    }
    return Math.max(0, baseRateUah) * 1.0;
  }

  return Math.max(0, baseRateUah);
}

/**
 * Точная стоимость без раннего округления (для суммирования по интервалам).
 */
export function calculateElectricityCostRaw(input: TariffCalculationInput): number {
  if (input.energyKWh <= 0) return 0;
  const rate = getTariffRateForHour(input);
  if (rate <= 0) return 0;
  return input.energyKWh * rate;
}

/**
 * Округлённая до копеек стоимость (сохраняет обратную совместимость).
 */
export function calculateElectricityCost(input: TariffCalculationInput): number {
  return Number(calculateElectricityCostRaw(input).toFixed(2));
}