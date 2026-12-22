import assert from 'node:assert/strict';
import test from 'node:test';

import { generateBaselineSchedule } from '../src/math/baseline';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('Cost Minimization: actual tariff savings', () => {
  const tasks: ApplianceTask[] = [{
    id: 'washer',
    title: 'Washing Machine',
    powerWatts: 1000,
    durationMinutes: 60,
    operatingMode: 'scheduled',
    allowBackupPower: false,
    priority: 1,
  }];

  const options = {
    outageHours: [0, 1, 2, 3, 4, 5, 6],
    tariffType: 'custom' as const,
    baseRateUah: 4.32,
    dayRateUah: 5.50,
    nightRateUah: 2.16,
    enableBatteryCharging: false,
  };

  const baseline = generateBaselineSchedule(tasks, 3.5, options);

  const optimized = generateSmartSchedule(
    tasks,
    3.5,
    'cost_minimization',
    options,
    true
  );

  const before = baseline.totalCostRawUah;
  const after = optimized.totalCostRawUah;

  const savings = before - after;

  assert.equal(baseline.unmetMinutes, 0);
  assert.equal(optimized.unmetMinutes, 0);

  assert.equal(baseline.devices[0]?.slots[0]?.hour, 7);
  assert.equal(optimized.devices[0]?.slots[0]?.hour, 23);

  assert.equal(Number(before.toFixed(2)), 5.50);
  assert.equal(Number(after.toFixed(2)), 2.16);
  assert.equal(Number(savings.toFixed(2)), 3.34);
  assert.equal(Number((savings * 30).toFixed(2)), 100.20);

  console.log('Baseline:', before.toFixed(2), 'UAH');
  console.log('Optimized:', after.toFixed(2), 'UAH');
  console.log('Savings/day:', savings.toFixed(2), 'UAH');
  console.log('Savings/30 days:', (savings * 30).toFixed(2), 'UAH');
});
