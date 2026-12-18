import { z } from 'zod';

export const dbTariffModeSchema = z.enum(['single', 'dual', 'triple', 'custom']);

export const inputTariffModeSchema = z
  .enum([
    'single',
    'dual',
    'triple',
    'custom',
    'single-zone',
    'dual-zone',
    'triple-zone',
  ])
  .transform((val): z.infer<typeof dbTariffModeSchema> => {
    if (val === 'single-zone') return 'single';
    if (val === 'dual-zone') return 'dual';
    if (val === 'triple-zone') return 'triple';
    return val;
  });

export const scheduleStrategySchema = z.enum([
  'cost_minimization',
  'peak_reduction',
  'balanced_load',
]);

export const planningCalculateSchema = z.object({
  strategy: scheduleStrategySchema.default('cost_minimization'),
  gridLimitKw: z.number().positive().max(500).optional(),
  tariffMode: inputTariffModeSchema.optional(),
  baseTariffUahPerKwh: z.number().nonnegative().optional(),
  dayTariffUahPerKwh: z.number().nonnegative().optional(),
  nightTariffUahPerKwh: z.number().nonnegative().optional(),
  peakTariffUahPerKwh: z.number().nonnegative().optional(),
  peakHours: z.array(z.number().int().min(0).max(23)).optional(),
  daysHorizon: z.number().int().min(1).max(365).default(30),
  persistSchedule: z.boolean().default(false),
});

export type PlanningCalculateInput = z.infer<typeof planningCalculateSchema>;