import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chargeBatteriesFromGrid,
  createBatteryStates,
  dischargeBatteriesForDeviceSlot,
} from '../src/math/energyCalculator';
import { generateBaselineSchedule } from '../src/math/baseline';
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

test('baseline vs strategies: no tariff optimization and strategy comparison', () => {
  const tasks: ApplianceTask[] = [
    {
      id: 'boiler',
      title: 'Boiler',
      powerWatts: 1500,
      durationMinutes: 180,
      operatingMode: 'scheduled',
      allowBackupPower: false,
      priority: 1,
    },
    {
      id: 'washer',
      title: 'Washer',
      powerWatts: 1200,
      durationMinutes: 120,
      operatingMode: 'flexible',
      allowBackupPower: false,
      priority: 2,
    },
  ];

  const opts = {
    outageHours: [2, 3],
    tariffType: 'custom' as const,
    baseRateUah: 4.32,
    dayRateUah: 5.5,
    nightRateUah: 2.16,
    enableBatteryCharging: false,
  };

  const baseline = generateBaselineSchedule(tasks, 3.5, opts);
  const costMin = generateSmartSchedule(tasks, 3.5, 'cost_minimization', opts, true);
  const peakRed = generateSmartSchedule(tasks, 3.5, 'peak_reduction', opts, true);
  const balanced = generateSmartSchedule(tasks, 3.5, 'balanced_load', opts, true);

  assert.equal(baseline.unmetMinutes, 0);
  assert.ok(costMin.totalCostRawUah <= baseline.totalCostRawUah);

  const peakBaseline = Math.max(...baseline.hourly.map((h) => h.peakGridLoadKw ?? h.gridLoadKw));
  const peakReduced = Math.max(...peakRed.hourly.map((h) => h.peakGridLoadKw ?? h.gridLoadKw));
  assert.ok(peakReduced <= peakBaseline);
  assert.ok(balanced.hourly.length === 24);
});

test('power limit: 3000W + 150W (60m) + 1600W (10m) must never exceed 3500W instantaneously', () => {
  const result = generateSmartSchedule(
    [
      {
        id: 'ev',
        title: 'EV Charger',
        powerWatts: 3000,
        durationMinutes: 60,
        operatingMode: 'continuous',
        fixedHours: [2],
        priority: 3,
      },
      {
        id: 'fridge',
        title: 'Refrigerator',
        powerWatts: 150,
        durationMinutes: 60,
        operatingMode: 'continuous',
        fixedHours: [2],
        priority: 5,
      },
      {
        id: 'dishwasher',
        title: 'Dishwasher',
        powerWatts: 1600,
        durationMinutes: 10,
        operatingMode: 'flexible',
        priority: 2,
      },
    ],
    3.5,
    'cost_minimization',
    { tariffType: 'single', baseRateUah: 4.32 },
  );

  assert.ok((result.peakGridLoadKw ?? 0) <= 3.5 + 1e-6);
  assert.ok(result.hourly.every((h) => (h.peakGridLoadKw ?? h.gridLoadKw) <= 3.5 + 1e-6));
  assert.equal(result.hourly.find((h) => h.hour === 2)!.activeDevices.includes('Dishwasher'), false);
});

test('sequential partial-hour devices: two 1500W x 30m fit inside one hour at 1.5 kW limit', () => {
  const result = generateSmartSchedule(
    [
      {
        id: 'd1',
        title: 'Device 1',
        powerWatts: 1500,
        durationMinutes: 30,
        operatingMode: 'flexible',
        priority: 3,
      },
      {
        id: 'd2',
        title: 'Device 2',
        powerWatts: 1500,
        durationMinutes: 30,
        operatingMode: 'flexible',
        priority: 3,
      },
    ],
    1.5,
    'balanced_load',
    { tariffType: 'single', baseRateUah: 4.32 },
  );

  assert.equal(result.unmetMinutes, 0);
  assert.ok((result.peakGridLoadKw ?? 0) <= 1.5 + 1e-6);
});

test('priority sorting: high (5) gets power before low (1) under 3 kW limit', () => {
  const result = generateSmartSchedule(
    [
      {
        id: 'low-dev',
        title: 'Low Priority Heater',
        powerWatts: 2000,
        durationMinutes: 1440,
        operatingMode: 'continuous',
        priority: 1,
      },
      {
        id: 'high-dev',
        title: 'High Priority Fridge',
        powerWatts: 2000,
        durationMinutes: 1440,
        operatingMode: 'continuous',
        priority: 5,
      },
    ],
    3.0,
    'balanced_load',
    { tariffType: 'single', baseRateUah: 4.32 },
  );

  const high = result.devices.find((d) => d.id === 'high-dev')!;
  const low = result.devices.find((d) => d.id === 'low-dev')!;

  assert.equal(high.unmetMinutes, 0);
  assert.equal(low.unmetMinutes, 1440);
});