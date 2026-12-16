import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateEnergyKWh, calculateBatteryRuntime } from '../src/math/energyCalculator';
import { calculateElectricityCost } from '../src/math/tariffCalculator';
import { generateSmartSchedule } from '../src/math/scheduler';

describe('Math modules (колеги)', () => {
  describe('energyCalculator', () => {
    it('правильно рахує кВт·год та округляє до 4 знаків', () => {
      assert.equal(calculateEnergyKWh(2000, 90), 3); // 2 кВт * 1.5 год = 3 кВт·год
      assert.equal(calculateEnergyKWh(150, 20), 0.05); // 0.15 * 1/3
      assert.equal(calculateEnergyKWh(0, 60), 0);
      assert.equal(calculateEnergyKWh(1000, -10), 0);
    });

    it('рахує автономність батареї і захищається від ділення на 0', () => {
      assert.deepEqual(calculateBatteryRuntime(1024, 512), { hours: 2, minutes: 0 });
      assert.deepEqual(calculateBatteryRuntime(1000, 300), { hours: 3, minutes: 20 });
      assert.deepEqual(calculateBatteryRuntime(1000, 0), { hours: 999, minutes: 59 });
    });
  });

  describe('tariffCalculator', () => {
    it('однозонний тариф (single) множить без коефіцієнта', () => {
      assert.equal(
        calculateElectricityCost({ energyKWh: 2, tariffType: 'single', baseRateUah: 4.32, hourOfDay: 2 }),
        8.64,
      );
    });

    it('двозонний тариф (dual): знижка 50% вночі (23:00-07:00)', () => {
      assert.equal(
        calculateElectricityCost({ energyKWh: 2, tariffType: 'dual', baseRateUah: 4.32, hourOfDay: 2 }),
        4.32,
      );
      assert.equal(
        calculateElectricityCost({ energyKWh: 2, tariffType: 'dual', baseRateUah: 4.32, hourOfDay: 14 }),
        8.64,
      );
    });

    it('тризонний тариф (triple): 0.4 вночі, 1.5 у пік, 1.0 у напівпік', () => {
      assert.equal(
        calculateElectricityCost({ energyKWh: 10, tariffType: 'triple', baseRateUah: 4.0, hourOfDay: 23 }),
        16,
      );
      assert.equal(
        calculateElectricityCost({ energyKWh: 10, tariffType: 'triple', baseRateUah: 4.0, hourOfDay: 9 }),
        60,
      );
      assert.equal(
        calculateElectricityCost({ energyKWh: 10, tariffType: 'triple', baseRateUah: 4.0, hourOfDay: 20 }),
        60,
      );
      assert.equal(
        calculateElectricityCost({ energyKWh: 10, tariffType: 'triple', baseRateUah: 4.0, hourOfDay: 13 }),
        40,
      );
    });
  });

  describe('scheduler', () => {
    it('повертає 24 години і не перевищує ліміт потужності, якщо є вільні слоти', () => {
      const schedule = generateSmartSchedule(
        [
          { id: '1', title: 'Холодильник', powerWatts: 200, durationMinutes: 1440, isShiftable: false, priority: 1 },
          { id: '2', title: 'Пралка', powerWatts: 2000, durationMinutes: 120, isShiftable: true, priority: 3 },
          { id: '3', title: 'Бойлер', powerWatts: 1500, durationMinutes: 120, isShiftable: true, priority: 3 },
        ],
        3.5,
        true,
      );

      assert.equal(schedule.length, 24);
      for (const point of schedule) {
        assert.ok(
          point.totalPowerKw <= 3.5,
          `Перевищено ліміт 3.5 кВт о ${point.hour}:00 (${point.totalPowerKw} кВт)`,
        );
      }
    });
  });
});