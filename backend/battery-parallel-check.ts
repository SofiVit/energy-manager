import { createBatteryStates } from './src/math/energyCalculator';
import { generateSmartSchedule } from './src/math/scheduler';

const batteries = createBatteryStates([{
  id: 'eco',
  title: 'EcoFlow',
  type: 'station',
  capacityWh: 1500,
  maxOutputWatts: 300,
  chargeTimeMinutes: 90,
}], 100);

const devices = [
  {
    id: 'device1',
    title: 'Device A',
    powerWatts: 200,
    durationMinutes: 60,
    operatingMode: 'continuous' as const,
    isShiftable: false,
    allowBackupPower: true,
    priority: 5,
  },
  {
    id: 'device2',
    title: 'Device B',
    powerWatts: 200,
    durationMinutes: 60,
    operatingMode: 'continuous' as const,
    isShiftable: false,
    allowBackupPower: true,
    priority: 5,
  },
];

const result = generateSmartSchedule(
  devices,
  1,
  'cost_minimization',
  {
    outageHours: [0],
    batteries,
    tariffType: 'single',
    baseRateUah: 4.32,
    enableBatteryCharging: false,
  },
  true
);

console.log('\n=== DEVICE SCHEDULE ===');

for (const device of result.devices) {
  console.log(device.title, JSON.stringify({
    slots: device.slots,
    unmetMinutes: device.unmetMinutes,
  }, null, 2));
}

console.log('\n=== BATTERY ===');
console.log('Remaining Wh:', batteries[0]?.remainingWh);

console.log('\n=== HOURLY ===');
console.log(JSON.stringify(result.hourly[0], null, 2));

console.log('\n=== WARNINGS ===');
console.log(JSON.stringify(result.warnings, null, 2));
