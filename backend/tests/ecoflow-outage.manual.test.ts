import assert from 'node:assert/strict';
import test from 'node:test';
import { createBatteryStates } from '../src/math/energyCalculator';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('EcoFlow powers device during 10:00-12:00 outage', () => {
  const batteries = createBatteryStates([{
    id: 'ecoflow',
    title: 'EcoFlow',
    type: 'station',
    capacityWh: 1500,
    maxOutputWatts: 1800,
    chargeTimeMinutes: 90,
    initialChargePercent: 100,
  }]);

  const tasks: ApplianceTask[] = [{
    id: 'test-device',
    title: 'Continuous Test Device',
    powerWatts: 400,
    durationMinutes: 1440,
    operatingMode: 'continuous',
    allowBackupPower: true,
    priority: 1,
  }];

  const result = generateSmartSchedule(
    tasks,
    6,
    'cost_minimization',
    {
      outageHours: [10, 11],
      batteries,
      tariffType: 'custom',
      baseRateUah: 4.32,
      dayRateUah: 5.5,
      nightRateUah: 2.16,
      enableBatteryCharging: false,
    },
    true,
  );

  for (const hour of [10, 11]) {
    assert.equal(result.hourly[hour]!.gridLoadKw, 0);
    assert.equal(result.hourly[hour]!.batteryDischargeWh, 400);
  }

  assert.equal(batteries[0]!.dischargedWh, 800);
  assert.equal(batteries[0]!.remainingWh, 700);
  assert.equal(result.unmetMinutes, 0);
});
