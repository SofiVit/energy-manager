import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('Cost Minimization uses cheaper night tariff', () => {
  const tasks: ApplianceTask[] = [{
    id: 'test-washer',
    title: 'Test Washing Machine',
    powerWatts: 1000,
    durationMinutes: 60,
    operatingMode: 'flexible',
    isShiftable: true,
    allowBackupPower: false,
    priority: 3,
  }];

  const result = generateSmartSchedule(
    tasks,
    6,
    'cost_minimization',
    {
      outageHours: [],
      tariffType: 'custom',
      baseRateUah: 4.32,
      dayRateUah: 5.50,
      nightRateUah: 2.16,
      enableBatteryCharging: false,
    },
    true,
  );

  const daytimeCost = 5.50;
  const optimizedCost = result.totalCostRawUah;
  const potentialSavings = daytimeCost - optimizedCost;

  console.log('Daytime benchmark:', daytimeCost, 'UAH');
  console.log('Optimized cost:', optimizedCost, 'UAH');
  console.log('Potential savings/day:', potentialSavings.toFixed(2), 'UAH');
  console.log('Potential savings/30 days:', (potentialSavings * 30).toFixed(2), 'UAH');
  console.log('Scheduled slots:', result.devices[0]?.slots);

  assert.equal(result.unmetMinutes, 0);
  assert.ok(
    Math.abs(optimizedCost - 2.16) < 0.01,
    'Expected the device to use the cheapest night tariff'
  );
});
