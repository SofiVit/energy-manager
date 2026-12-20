import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBatteryRuntime,
  calculateEnergyKWh,
} from '../src/math/energyCalculator';
import { calculateElectricityCost } from '../src/math/tariffCalculator';
import {
  generateSmartSchedule,
  type ApplianceTask,
} from '../src/math/scheduler';

test('Math modules (колеги)', async (t) => {
  await t.test('energyCalculator', async (t) => {
    await t.test('правильно рахує кВт·год та округляє до 4 знаків', () => {
      assert.equal(calculateEnergyKWh(1500, 60), 1.5);
      assert.equal(calculateEnergyKWh(1000, 30), 0.5);
      assert.equal(calculateEnergyKWh(333, 10), 0.0555);
    });

    await t.test('рахує автономність батареї і захищається від ділення на 0', () => {
      assert.deepEqual(calculateBatteryRuntime(2000, 500), { hours: 4, minutes: 0 });
      assert.deepEqual(calculateBatteryRuntime(2000, 0), { hours: 999, minutes: 59 });
    });
  });

  await t.test('tariffCalculator', async (t) => {
    await t.test('однозонний тариф (single) множить без коефіцієнта', () => {
      assert.equal(
        calculateElectricityCost({
          energyKWh: 2,
          tariffType: 'single',
          baseRateUah: 4.32,
          hourOfDay: 12,
        }),
        8.64,
      );
    });

    await t.test('двозонний тариф (dual): знижка 50% вночі (23:00-07:00)', () => {
      assert.equal(
        calculateElectricityCost({
          energyKWh: 2,
          tariffType: 'dual',
          baseRateUah: 4.32,
          hourOfDay: 1,
        }),
        4.32,
      );
      assert.equal(
        calculateElectricityCost({
          energyKWh: 2,
          tariffType: 'dual',
          baseRateUah: 4.32,
          hourOfDay: 14,
        }),
        8.64,
      );
    });

    await t.test('тризонний тариф (triple): 0.4 вночі, 1.5 у пік, 1.0 у напівпік', () => {
      assert.equal(
        calculateElectricityCost({
          energyKWh: 1,
          tariffType: 'triple',
          baseRateUah: 4.32,
          hourOfDay: 3,
        }),
        1.73,
      );
      assert.equal(
        calculateElectricityCost({
          energyKWh: 1,
          tariffType: 'triple',
          baseRateUah: 4.32,
          hourOfDay: 9,
        }),
        6.48,
      );
      assert.equal(
        calculateElectricityCost({
          energyKWh: 1,
          tariffType: 'triple',
          baseRateUah: 4.32,
          hourOfDay: 15,
        }),
        4.32,
      );
    });
  });

  await t.test('scheduler', async (t) => {
    await t.test('повертає 24 години і не перевищує ліміт потужності, якщо є вільні слоти', () => {
      const tasks: ApplianceTask[] = [
        {
          id: 'boiler',
          title: 'Бойлер',
          powerWatts: 2000,
          durationMinutes: 120,
          isShiftable: true,
          priority: 1,
        },
        {
          id: 'fridge',
          title: 'Холодильник',
          powerWatts: 200,
          durationMinutes: 1440,
          isShiftable: false,
          priority: 2,
        },
      ];

      const result = generateSmartSchedule(tasks, 3.5, 'balanced_load', {
        outageHours: [18, 19],
        enableBatteryCharging: true,
      });

      assert.equal(result.hourly.length, 24);
      for (const point of result.hourly) {
        assert.ok(point.gridLoadKw <= 3.5);
      }
    });
  });
});