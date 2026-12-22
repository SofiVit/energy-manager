import assert from 'node:assert/strict';
import test from 'node:test';

import { generateBaselineSchedule } from '../src/math/baseline';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

test('Compare strategies under grid limits and outages', () => {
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
      title: 'Washing Machine',
      powerWatts: 1200,
      durationMinutes: 120,
      operatingMode: 'flexible',
      allowBackupPower: false,
      priority: 2,
    },
    {
      id: 'dishwasher',
      title: 'Dishwasher',
      powerWatts: 900,
      durationMinutes: 180,
      operatingMode: 'flexible',
      allowBackupPower: false,
      priority: 3,
    },
  ];

  const maxGridKw = 2.5;
  const outageHours = [8, 9, 10, 11, 18, 19];

  const options = {
    outageHours,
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

  const baseline = generateBaselineSchedule(tasks, maxGridKw, options);

  const peak = (hours: typeof baseline.hourly) =>
    Math.max(...hours.map(h => h.gridLoadKw));

  const results = [
    { name: 'Baseline', result: baseline },
    ...strategies.map(name => ({
      name,
      result: generateSmartSchedule(
        tasks, maxGridKw, name, options, true
      ),
    })),
  ];

  for (const { name, result } of results) {
    assert.equal(result.hourly.length, 24);

    for (const hour of outageHours) {
      assert.equal(result.hourly[hour]!.gridLoadKw, 0);
    }

    assert.ok(
      result.hourly.every(h => h.gridLoadKw <= maxGridKw + 0.0001),
      `${name}: grid power limit exceeded`
    );

    assert.ok(result.unmetMinutes >= 0);
    assert.ok(Number.isFinite(result.totalCostRawUah));
  }

  const costResult = results.find(
    x => x.name === 'cost_minimization'
  )!.result;

  const balancedResult = results.find(
    x => x.name === 'balanced_load'
  )!.result;

  console.table(
    Array.from({ length: 24 }, (_, hour) => ({
      hour,
      costKw: costResult.hourly[hour]!.gridLoadKw,
      balancedKw: balancedResult.hourly[hour]!.gridLoadKw,
      costUah: costResult.hourly[hour]!.costRawUah,
      balancedUah: balancedResult.hourly[hour]!.costRawUah,
    })).filter(
      x => x.costKw > 0 || x.balancedKw > 0
    )
  );
  console.table(results.map(({ name, result }) => ({
    strategy: name,
    costUAH: result.totalCostRawUah.toFixed(2),
    peakKW: peak(result.hourly).toFixed(2),
    unmetMinutes: result.unmetMinutes,
    spreadScore: Number(result.hourly.reduce(
      (sum, h) => sum + h.gridLoadKw ** 2, 0
    ).toFixed(3)),
    activeHours: result.hourly.filter(
      h => h.gridLoadKw > 0
    ).length,
  })));
});


