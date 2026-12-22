import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createBatteryStates,
  dischargeBatteriesForDeviceSlot,
  chargeBatteriesFromGrid,
} from '../src/math/energyCalculator';

test('EcoFlow discharge and recharge cycle', () => {
  const batteries = createBatteryStates([{
    id: 'ecoflow',
    title: 'EcoFlow',
    type: 'station',
    capacityWh: 1500,
    maxOutputWatts: 1800,
    chargeTimeMinutes: 90,
    initialChargePercent: 100,
  }]);

  assert.equal(batteries[0]!.remainingWh, 1500);

  // 10:00–11:00: устройство получает питание от аккумулятора
  const first = dischargeBatteriesForDeviceSlot(
    batteries,
    new Map<string, number>(),
    {
      devicePowerWatts: 400,
      durationMinutes: 60,
      allowBackupPower: true,
    }
  );

  // 11:00–12:00: второй час отключения
  const second = dischargeBatteriesForDeviceSlot(
    batteries,
    new Map<string, number>(),
    {
      devicePowerWatts: 400,
      durationMinutes: 60,
      allowBackupPower: true,
    }
  );

  assert.equal(first.suppliedMinutes, 60);
  assert.equal(second.suppliedMinutes, 60);

  console.log('After outage:', batteries[0]!.remainingWh, 'Wh');
  assert.equal(batteries[0]!.remainingWh, 700);

  // Во время отключения зарядка из сети невозможна
  const noGrid = chargeBatteriesFromGrid(
    batteries, 0, 2.16, 0.9
  );

  assert.equal(noGrid.totalChargeWh, 0);
  assert.equal(batteries[0]!.remainingWh, 700);

  // После восстановления сети: 500 Вт, КПД 90%
  const charging = chargeBatteriesFromGrid(
    batteries, 0.5, 2.16, 0.9
  );

  console.log('Energy charged:', charging.totalChargeWh, 'Wh');
  console.log('Final charge:', batteries[0]!.remainingWh, 'Wh');

  assert.equal(charging.totalChargeWh, 450);
  assert.equal(batteries[0]!.remainingWh, 1150);
  assert.ok(batteries[0]!.remainingWh <= 1500);
});
