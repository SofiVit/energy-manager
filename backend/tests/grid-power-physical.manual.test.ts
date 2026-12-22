import assert from 'node:assert/strict';
import test from 'node:test';
import { generateSmartSchedule } from '../src/math/scheduler';

test('400W device under 100W grid limit', () => {
  const result = generateSmartSchedule(
    [{
      id: 'test-device',
      title: '400W Device',
      powerWatts: 400,
      durationMinutes: 60,
      operatingMode: 'flexible',
      allowBackupPower: false,
      priority: 1,
    }],
    0.1,
    'cost_minimization',
    { enableBatteryCharging: false },
    true
  );

  console.log('Unmet minutes:', result.unmetMinutes);
  console.log('Scheduled slots:', result.devices[0]?.slots);
  console.log('Peak grid load:',
    Math.max(...result.hourly.map(h => h.gridLoadKw))
  );

  assert.equal(
    result.unmetMinutes,
    60,
    '400W device cannot operate under a physical 100W limit'
  );
});
