import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBatteryStates,
  dischargeBatteriesForDeviceSlot,
  dischargeBatteriesForMinutes,
  chargeBatteriesFromGrid,
} from '../src/math/energyCalculator';

const source = (overrides: Record<string, number> = {}) => ({
  id: 'home', title: 'Home Battery', type: 'inverter_battery',
  capacityWh: 3000, maxOutputWatts: 2200, chargeTimeMinutes: 180,
  chargeEfficiencyPercent: 90, dischargeEfficiencyPercent: 85,
  minChargePercent: 10, ...overrides,
});

test('85% discharge efficiency: 850 Wh output draws 1000 Wh of storage', () => {
  const [battery] = createBatteryStates([source()]);
  assert.ok(battery);
  const result = dischargeBatteriesForDeviceSlot([battery], new Map(), {
    devicePowerWatts: 850, durationMinutes: 60, allowBackupPower: true,
  });
  assert.equal(result.suppliedMinutes, 60);
  assert.equal(result.suppliedWh, 850);
  assert.equal(battery.remainingWh, 2000);
  assert.equal(battery.dischargedWh, 1000);
  assert.equal(result.allocations[0]?.wh, 850);
});

test('reserve: battery cannot go below 10%, available output <= 2295 Wh', () => {
  const [battery] = createBatteryStates([source()]);
  assert.ok(battery);
  const result = dischargeBatteriesForDeviceSlot([battery], new Map(), {
    devicePowerWatts: 1000, durationMinutes: 180, allowBackupPower: true,
  });
  assert.equal(result.suppliedMinutes, 137);
  assert.equal(result.unmetMinutes, 43);
  assert.ok(result.suppliedWh <= 2295);
  assert.ok(battery.remainingWh >= 300);
});

test('at the minimum reserve no further discharge is possible', () => {
  const [battery] = createBatteryStates([source()], 10);
  assert.ok(battery);
  const result = dischargeBatteriesForDeviceSlot([battery], new Map(), {
    devicePowerWatts: 500, durationMinutes: 60, allowBackupPower: true,
  });
  assert.equal(result.suppliedMinutes, 0);
  assert.equal(result.unmetMinutes, 60);
  assert.equal(battery.remainingWh, 300);
});

test('legacy discharge helper respects reserve and efficiency', () => {
  const [battery] = createBatteryStates([source()]);
  assert.ok(battery);
  const result = dischargeBatteriesForMinutes([battery], 850, true);
  assert.equal(result.suppliedWh, 850);
  assert.equal(battery.remainingWh, 2000);
});

test('charging uses individual battery charge efficiency from DB', () => {
  const [battery] = createBatteryStates([source({ chargeEfficiencyPercent: 80 })], 50);
  assert.ok(battery);
  const result = chargeBatteriesFromGrid([battery], 3.5, 4.32, 0.9);
  assert.equal(result.totalChargeWh, 800);
  assert.equal(result.totalGridDrawKw, 1);
  assert.equal(battery.remainingWh, 2300);
});

test('old inputs without new DB fields preserve legacy behavior', () => {
  const [battery] = createBatteryStates([{
    id: 'old', title: 'Old Battery', type: 'station',
    capacityWh: 1000, maxOutputWatts: 1000, chargeTimeMinutes: 60,
  }]);
  assert.ok(battery);
  const result = dischargeBatteriesForDeviceSlot([battery], new Map(), {
    devicePowerWatts: 500, durationMinutes: 60, allowBackupPower: true,
  });
  assert.equal(result.suppliedWh, 500);
  assert.equal(battery.remainingWh, 500);
});
