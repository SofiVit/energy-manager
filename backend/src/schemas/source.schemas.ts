import { z } from 'zod';
import './common';

const title = z
  .string({ error: 'Вкажіть назву джерела живлення' })
  .trim()
  .min(1, 'Вкажіть назву джерела живлення')
  .max(100, 'Назва занадто довга');

const sourceTypeSchema = z.enum(['station', 'inverter_battery', 'generator'], {
  error: 'Тип джерела має бути station, inverter_battery або generator',
});

const integer = (min: number, max: number, error: string) =>
  z.number({ error }).int(error).min(min, error).max(max, error);

const capacityWh = integer(0, 1_000_000, 'Ємність має бути цілим числом (Вт·год) до 1000000');
const maxOutputWatts = integer(1, 100_000, 'Потужність джерела має бути цілим числом від 1 до 100000 Вт');
const chargeTime = integer(1, 10_080, 'Час заряджання має бути цілим числом від 1 до 10080 хвилин');

export const createSourceSchema = z
  .object({
    title,
    type: sourceTypeSchema,
    capacity_wh: capacityWh.optional(),
    max_output_watts: maxOutputWatts,
    charge_time_minutes: chargeTime.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type !== 'generator' && (data.capacity_wh === undefined || data.capacity_wh <= 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['capacity_wh'],
        message: 'Для зарядної станції або інвертора ємність (capacity_wh) має бути більшою за 0',
      });
    }
  });

export const updateSourceSchema = z
  .object({
    title: title.optional(),
    type: sourceTypeSchema.optional(),
    capacity_wh: capacityWh.optional(),
    max_output_watts: maxOutputWatts.optional(),
    charge_time_minutes: chargeTime.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Передайте хоча б одне поле для оновлення',
  });
