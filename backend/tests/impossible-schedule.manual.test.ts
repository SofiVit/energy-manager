import assert from 'node:assert/strict';
import test from 'node:test';

import { generateBaselineSchedule } from '../src/math/baseline';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('Impossible schedule: 24h outage', () => {
  const tasks: ApplianceTask[] = [{
    id: 'heater',
    title: 'Test Heater',
    powerWatts: 400,
    durationMinutes: 120,
    operatingMode: 'scheduled',
    allowBackupPower: false,
    priority: 1,
  }];

  const options = {
    outageHours: Array.from({ length: 24 }, (_, i) => i),
    tariffType: 'custom' as const,
    baseRateUah: 4.32,
    dayRateUah: 5.50,
    nightRateUah: 2.16,
    enableBatteryCharging: false,
  };

  const strategies = [
    'cost_minimization',
    'peak_reduction',
    'balanced_load',
  ] as const;

  const baseline = generateBaselineSchedule(tasks, 3.5, options);

  assert.equal(baseline.unmetMinutes, 120);

  for (const strategy of strategies) {
    const result = generateSmartSchedule(
      tasks, 3.5, strategy, options, true
    );

    console.log(strategy, {
      unmetMinutes: result.unmetMinutes,
      cost: result.totalCostRawUah,
    });

    assert.equal(result.unmetMinutes, 120);
    assert.ok(result.hourly.every(h => h.gridLoadKw === 0));
  }
});
