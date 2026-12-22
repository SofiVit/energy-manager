import assert from 'node:assert/strict';
import test from 'node:test';

import { createBatteryStates } from '../src/math/energyCalculator';
import { generateSmartSchedule } from '../src/math/scheduler';

test('Battery charging cost must not be counted twice', () => {
  const batteries = createBatteryStates([{
    id: 'battery-test',
    title: 'Test Battery',
    type: 'station',
    capacityWh: 1000,
    maxOutputWatts: 1000,
    chargeTimeMinutes: 60,
  }], 50);

  const result = generateSmartSchedule(
    [],
    3.5,
    'cost_minimization',
    {
      batteries,
      tariffType: 'custom',
      baseRateUah: 4.32,
      dayRateUah: 5.50,
      nightRateUah: 2.16,
      enableBatteryCharging: true,
    },
    true
  );

  const hourlyCost = result.hourly.reduce(
    (sum, hour) => sum + hour.costRawUah, 0
  );

  console.log('Hourly grid cost:', hourlyCost.toFixed(2), 'UAH');
  console.log('Charging cost:', result.chargingCostRawUah.toFixed(2), 'UAH');
  console.log('Reported total:', result.totalCostRawUah.toFixed(2), 'UAH');

  assert.ok(result.chargingCostRawUah > 0);

  assert.ok(
    Math.abs(result.totalCostRawUah - hourlyCost) < 0.02,
    'Charging appears to be counted twice'
  );
});
