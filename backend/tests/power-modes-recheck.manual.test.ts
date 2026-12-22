import { generateSmartSchedule } from '../src/math/scheduler';

for (const operatingMode of ['continuous', 'scheduled', 'flexible'] as const) {
  const result = generateSmartSchedule(
    [{
      id: 'test',
      title: '400W Device',
      powerWatts: 400,
      durationMinutes: 60,
      operatingMode,
      allowBackupPower: false,
      priority: 1,
    }],
    0.1,
    'cost_minimization',
    { enableBatteryCharging: false },
    true
  );

  console.log('\nMode:', operatingMode);
  console.log('Unmet minutes:', result.unmetMinutes);
  console.log('Slots:', result.devices[0]?.slots);
  console.log('Peak kW:', Math.max(...result.hourly.map(h => h.gridLoadKw)));
}
