import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSmartSchedule } from '../src/math/scheduler';

test('Partial-hour scheduling and energy calculation', () => {
  const durations = [30, 45, 90];
  const modes = ['scheduled', 'flexible'] as const;
  const strategies = [
    'cost_minimization',
    'peak_reduction',
    'balanced_load',
  ] as const;

  const rows = [];

  for (const mode of modes) {
    for (const minutes of durations) {
      for (const strategy of strategies) {
        const result = generateSmartSchedule(
          [{
            id: 'device',
            title: '400W Test Device',
            powerWatts: 400,
            durationMinutes: minutes,
            operatingMode: mode,
            allowBackupPower: false,
            priority: 1,
          }],
          3.5,
          strategy,
          {
            outageHours: [],
            tariffType: 'single',
            baseRateUah: 4.32,
            enableBatteryCharging: false,
          },
          true
        );

        const slots = result.devices[0]?.slots ?? [];

        const scheduledMinutes = slots
          .filter(s => s.powerSourceType === 'grid')
          .reduce((sum, s) => sum + s.minutes, 0);

        const expectedKwh = 0.4 * minutes / 60;

        const actualKwh = result.hourly.reduce(
          (sum, h) => sum + h.gridLoadKw, 0
        );

        rows.push({
          mode,
          minutes,
          strategy,
          scheduledMinutes,
          unmetMinutes: result.unmetMinutes,
          expectedKwh: expectedKwh.toFixed(3),
          actualKwh: actualKwh.toFixed(3),
          costUah: result.totalCostRawUah.toFixed(2),
        });

        assert.equal(
          scheduledMinutes + result.unmetMinutes,
          minutes,
          'Incorrect accounting of minutes'
        );

        assert.equal(
          result.unmetMinutes,
          0,
          'Device should be fully scheduled'
        );

        assert.ok(
          Math.abs(actualKwh - expectedKwh) < 0.001,
          'Incorrect energy calculation'
        );
      }
    }
  }

  console.table(rows);
});
