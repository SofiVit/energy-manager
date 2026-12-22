import { z } from 'zod';

// The UI and stored preferences both allow an explicit zero-cost tariff.
const tariffRateSchema = z.number().min(0).max(100).optional().nullable();

export const PlanningStrategySchema = z.enum([
  'cost_minimization',
  'peak_reduction',
  'balanced_load',
]);

export const TariffModeSchema = z.enum([
  'single',
  'dual',
  'triple',
  'custom',
]);

export const PlanningCalculateSchema = z
  .object({
    strategy: PlanningStrategySchema.default('cost_minimization'),
    persistSchedule: z.boolean().default(false),
    daysHorizon: z.coerce.number().int().min(1).max(365).optional(),

    gridLimitKw: z.coerce.number().positive().max(200).optional(),
    tariffMode: TariffModeSchema.optional(),

    baseTariffUahPerKwh: tariffRateSchema,
    dayTariffUahPerKwh: tariffRateSchema,
    nightTariffUahPerKwh: tariffRateSchema,

    initialChargePercent: z.coerce.number().min(0).max(100).optional(),
  })
  .strict();

export type PlanningCalculateInput = z.infer<typeof PlanningCalculateSchema>;