import { createBatteryStates } from './src/math/energyCalculator';
import { generateSmartSchedule } from './src/math/scheduler';

const tests = [
  { name: 'FULL BATTERY', output: 1800, backup: true },
  { name: 'BACKUP DISABLED', output: 1800, backup: false },
  { name: 'OUTPUT LIMIT 300W', output: 300, backup: true },
];

for (const test of tests) {
  const batteries = createBatteryStates([{
    id: 'eco',
    title: 'EcoFlow',
    type: 'station',
    capacityWh: 1500,
    maxOutputWatts: test.output,
    chargeTimeMinutes: 90,
  }], 100);

  const result = generateSmartSchedule([{
    id: 'heater',
    title: 'Test Heater',
    powerWatts: 400,
    durationMinutes: 240,
    operatingMode: 'continuous',
    isShiftable: false,
    allowBackupPower: test.backup,
    priority: 5,
  }], 1, 'cost_minimization', {
    outageHours: [2, 3],
    batteries,
    tariffType: 'single',
    baseRateUah: 4.32,
    enableBatteryCharging: false,
  }, true);

  console.log('\n=== ' + test.name + ' ===');
  console.log(JSON.stringify({
    slots: result.devices[0]?.slots,
    unmetMinutes: result.unmetMinutes,
    batteryRemainingWh: batteries[0]?.remainingWh,
    outageHours: result.hourly.filter(h => [2, 3].includes(h.hour)),
    warnings: result.warnings,
  }, null, 2));
}
