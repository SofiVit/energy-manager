import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSmartSchedule, type ApplianceTask } from '../src/math/scheduler';

const openHoursOnly = (hours: number[]) =>
  Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => !hours.includes(hour));

const task = (
  id: string, watts: number, priority: number,
  operatingMode: 'scheduled' | 'flexible' = 'scheduled',
): ApplianceTask => ({
  id, title: id, powerWatts: watts,
  durationMinutes: 60, priority, operatingMode, allowBackupPower: false,
});

test('cost-min compares packings: two 500 W devices share cheap hour ahead of 700 W', () => {
  const tasks = [task('A', 700, 3), task('B', 500, 3), task('C', 500, 3)];
  const result = generateSmartSchedule(tasks, 1, 'cost_minimization', {
    outageHours: openHoursOnly([7, 8, 23]),
    tariffType: 'dual', baseRateUah: 4.32,
    enableBatteryCharging: false,
  });
  assert.equal(result.unmetMinutes, 0);
  assert.ok(Math.abs(result.totalCostRawUah - 5.184) < 0.0001);
  assert.ok(result.peakGridLoadKw! <= 1);
  const placements = new Map(result.devices.map((d) => [d.id, d.slots]));
  assert.equal(placements.get('B')![0]!.hour, 23);
  assert.equal(placements.get('C')![0]!.hour, 23);
});

test('cost-min never sacrifices a high-priority small scheduled device', () => {
  const result = generateSmartSchedule(
    [task('high', 100, 5), task('low', 1000, 1)],
    1, 'cost_minimization', {
      outageHours: openHoursOnly([12]),
      tariffType: 'single', baseRateUah: 4.32,
      enableBatteryCharging: false,
    },
  );
  assert.equal(result.devices.find((d) => d.id === 'high')!.unmetMinutes, 0);
  assert.equal(result.devices.find((d) => d.id === 'low')!.unmetMinutes, 60);
  assert.ok(Math.abs(result.totalCostRawUah - 0.432) < 0.0001);
});

test('high-priority flexible device is not displaced by low-priority scheduled device', () => {
  const result = generateSmartSchedule(
    [task('high', 100, 5, 'flexible'), task('low', 1000, 1, 'scheduled')],
    1, 'cost_minimization', {
      outageHours: openHoursOnly([12]),
      tariffType: 'single', baseRateUah: 4.32,
      enableBatteryCharging: false,
    },
  );
  assert.equal(result.devices.find((d) => d.id === 'high')!.unmetMinutes, 0);
  assert.equal(result.devices.find((d) => d.id === 'low')!.unmetMinutes, 60);
});

test('large load still wins cheap window when all priorities can be fulfilled', () => {
  const result = generateSmartSchedule(
    [task('high-small', 100, 5), task('low-large', 1000, 1)],
    1, 'cost_minimization', {
      outageHours: openHoursOnly([7, 23]),
      tariffType: 'dual', baseRateUah: 4.32,
      enableBatteryCharging: false,
    },
  );
  assert.equal(result.unmetMinutes, 0);
  assert.ok(Math.abs(result.totalCostRawUah - 2.592) < 0.0001);
});
