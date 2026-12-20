import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chargeBatteriesFromGrid,
  createBatteryStates,
  dischargeBatteriesForDeviceSlot,
} from '../src/math/energyCalculator';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('3.1: 400W heater cannot run from 300W / 1500Wh battery', () => {
  const batteries = createBatteryStates([
    {
      id: 'ecoflow',
      title: 'EcoFlow',
      type: 'station',
      capacityWh: 1500,
      maxOutputWatts: 300,
      chargeTimeMinutes: 120,
      initialChargePercent: 100,
    },
  ]);

  const usedWatts = new Map<string, number>();
  const res = dischargeBatteriesForDeviceSlot(batteries, usedWatts, {
    devicePowerWatts: 400,
    durationMinutes: 60,
    allowBackupPower: true,
  });

  assert.equal(res.suppliedMinutes, 0);
  assert.equal(res.unmetMinutes, 60);
  assert.equal(res.reason, 'INSUFFICIENT_OUTPUT_POWER');
  assert.equal(batteries[0]!.remainingWh, 1500);
});

test('3.2: two 200W devices cannot both draw full hour from 300W battery', () => {
  const batteries = createBatteryStates([
    {
      id: 'bat-1',
      title: 'Battery 300W',
      type: 'station',
      capacityWh: 1000,
      maxOutputWatts: 300,
      chargeTimeMinutes: 180,
      initialChargePercent: 100,
    },
  ]);

  const usedWatts = new Map<string, number>();
  const first = dischargeBatteriesForDeviceSlot(batteries, usedWatts, {
    devicePowerWatts: 200,
    durationMinutes: 60,
    allowBackupPower: true,
  });
  const second = dischargeBatteriesForDeviceSlot(batteries, usedWatts, {
    devicePowerWatts: 200,
    durationMinutes: 60,
    allowBackupPower: true,
  });

  assert.equal(first.suppliedMinutes, 60);
  assert.equal(second.suppliedMinutes, 0);
  assert.equal(second.reason, 'INSUFFICIENT_OUTPUT_POWER');
});

test('2 & 8: outage hours keep gridLoadKw at 0 and respect midnight wrap', () => {
  const tasks: ApplianceTask[] = [
    {
      id: 'heater',
      title: 'Heater',
      powerWatts: 400,
      durationMinutes: 240,
      operatingMode: 'scheduled',
      allowBackupPower: false,
      priority: 1,
    },
  ];

  const outageHours = [2, 3, 10, 11];
  const res = generateSmartSchedule(
    tasks,
    3.5,
    'cost_minimization',
    {
      outageHours,
      tariffType: 'custom',
      baseRateUah: 4.32,
      dayRateUah: 5.5,
      nightRateUah: 2.16,
      enableBatteryCharging: false,
    },
    true,
  );

  for (const h of outageHours) {
    assert.equal(res.hourly[h]!.gridLoadKw, 0);
  }
  assert.equal(res.unmetMinutes, 0);
});

test('7: chargeBatteriesFromGrid respects efficiency and zero grid during outage', () => {
  const batteries = createBatteryStates([
    {
      id: 'bat',
      title: 'Bat',
      type: 'station',
      capacityWh: 1500,
      maxOutputWatts: 1000,
      chargeTimeMinutes: 240,
      initialChargePercent: 50,
    },
  ]);

  const noGrid = chargeBatteriesFromGrid(batteries, 0, 4.32, 0.9);
  assert.equal(noGrid.totalChargeWh, 0);
  assert.equal(batteries[0]!.remainingWh, 750);

  const lowPower = chargeBatteriesFromGrid(batteries, 0.3, 4.32, 0.9);
  assert.equal(lowPower.totalChargeWh, 270);
  assert.equal(batteries[0]!.remainingWh, 1020);
});