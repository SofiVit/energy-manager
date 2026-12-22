import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateSmartSchedule,
  type ApplianceTask
} from '../src/math/scheduler';

test('High priority must receive power before Low', () => {
  const tasks: ApplianceTask[] = [
    {
      id: 'high',
      title: 'High Priority Device',
      powerWatts: 2000,
      durationMinutes: 1440,
      operatingMode: 'continuous',
      allowBackupPower: false,
      priority: 5,
    },
    {
      id: 'low',
      title: 'Low Priority Device',
      powerWatts: 2000,
      durationMinutes: 1440,
      operatingMode: 'continuous',
      allowBackupPower: false,
      priority: 1,
    },
  ];

  const strategies = [
    'cost_minimization',
    'peak_reduction',
    'balanced_load',
  ] as const;

  const rows = [];

  for (const strategy of strategies) {
    for (const reversed of [false, true]) {
      const result = generateSmartSchedule(
        reversed ? [...tasks].reverse() : tasks,
        3,
        strategy,
        {
          outageHours: [],
          enableBatteryCharging: false,
        },
        true
      );

      const high = result.devices.find(d => d.id === 'high')!;
      const low = result.devices.find(d => d.id === 'low')!;

      const supplied = (device: typeof high) =>
        device.slots
          .filter(s => s.powerSourceType === 'grid')
          .reduce((sum, s) => sum + s.minutes, 0);

      rows.push({
        strategy,
        inputOrder: reversed ? 'Low first' : 'High first',
        highSupplied: supplied(high),
        lowSupplied: supplied(low),
        highUnmet: high.unmetMinutes,
        lowUnmet: low.unmetMinutes,
      });
    }
  }

  console.table(rows);

  for (const row of rows) {
    assert.equal(
      row.highSupplied,
      1440,
      `${row.strategy}: High priority was not protected`
    );

    assert.equal(
      row.lowSupplied,
      0,
      `${row.strategy}: Low priority received power first`
    );
  }
});
