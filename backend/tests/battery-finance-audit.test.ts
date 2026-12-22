import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBatteryStates } from '../src/math/energyCalculator';
import { generateSmartSchedule } from '../src/math/scheduler';
import { generateBaselineSchedule } from '../src/math/baseline';

const blackout = Array.from({ length: 24 }, (_, i) => i);
const makeBattery = (settings: Record<string, number> = {}) =>
  createBatteryStates([{
    id: 'audit-ecoflow',
    title: 'Audit EcoFlow',
    type: 'station',
    capacityWh: 1500,
    maxOutputWatts: 1800,
    chargeTimeMinutes: 90,
    ...settings,
  }]);

const device = (
  mode: 'continuous' | 'scheduled' | 'flexible',
  allowBackupPower = true,
  fixedHours?: number[],
) => ({
  id: 'audit-device',
  title: '500 W audit heater',
  powerWatts: 500,
  durationMinutes: 60,
  operatingMode: mode,
  priority: 3,
  allowBackupPower,
  ...(fixedHours ? { fixedHours } : {}),
});

const options = (batteries: ReturnType<typeof makeBattery>, outageHours = blackout) => ({
  batteries,
  outageHours,
  tariffType: 'custom' as const,
  baseRateUah: 4.32,
  dayRateUah: 5.6,
  nightRateUah: 2.16,
  chargeEfficiency: 0.9,
  enableBatteryCharging: true,
});

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, tolerance = 0.001) =>
  assert.ok(Math.abs(a - b) <= tolerance, `Expected ${a} ≈ ${b} (±${tolerance})`);

for (const mode of ['continuous', 'scheduled', 'flexible'] as const) {
  test(`${mode}: 24 h blackout supplies 500 Wh from EcoFlow, 0 grid purchase`, () => {
    const batteries = makeBattery();
    const out = generateSmartSchedule(
      [device(mode, true, mode === 'continuous' ? [0] : undefined)],
      3.5, 'cost_minimization', options(batteries),
    );
    assert.equal(out.unmetMinutes, 0);
    assert.equal(sum(out.hourly.map(h => h.batteryDischargeWh)), 500);
    assert.equal(sum(out.hourly.map(h => h.gridLoadKw)), 0);
    assert.equal(sum(out.hourly.map(h => h.batteryChargeWh)), 0);
    assert.equal(batteries[0]!.remainingWh, 1000);
    assert.equal(out.totalCostRawUah, 0);
    const futureRechargeCostUah = (1500 - batteries[0]!.remainingWh) / 1000 / 0.9 * 4.32;
    near(futureRechargeCostUah, 2.4);
    assert.ok(out.devices[0]!.slots.every(s => s.powerSourceType === 'battery'));
  });
}

test('backup explicitly disabled: no fictional service or battery discharge', () => {
  const batteries = makeBattery();
  const out = generateSmartSchedule([device('scheduled', false)], 3.5, 'cost_minimization', options(batteries));
  assert.equal(out.unmetMinutes, 60);
  assert.equal(batteries[0]!.remainingWh, 1500);
  assert.equal(sum(out.hourly.map(h => h.batteryDischargeWh)), 0);
});

test('output power below 500 W: battery cannot run 500 W heater', () => {
  const batteries = makeBattery({ maxOutputWatts: 400 });
  const out = generateSmartSchedule([device('scheduled')], 3.5, 'cost_minimization', options(batteries));
  assert.equal(out.unmetMinutes, 60);
  assert.equal(batteries[0]!.remainingWh, 1500);
});

test('85% discharge efficiency and 10% reserve correctly reduce stored energy', () => {
  const batteries = makeBattery({ dischargeEfficiencyPercent: 85, minChargePercent: 10 });
  const out = generateSmartSchedule([device('scheduled')], 3.5, 'cost_minimization', options(batteries));
  assert.equal(out.unmetMinutes, 0);
  near(batteries[0]!.remainingWh, 911.76, 0.011);
  near((1500 - batteries[0]!.remainingWh) / 1000 / 0.9 * 4.32, 2.8236, 0.0002);
});

test('recharge occurs AFTER 08:00 discharge and costs 1.20 UAH at night', () => {
  const batteries = makeBattery();
  const out = generateSmartSchedule([device('continuous', true, [8])], 3.5,
    'cost_minimization', options(batteries, [8]));
  assert.equal(out.unmetMinutes, 0);
  assert.equal(out.hourly[8]!.batteryDischargeWh, 500);
  assert.equal(out.hourly[23]!.batteryChargeWh, 500);
  assert.equal(batteries[0]!.remainingWh, 1500);
  near(batteries[0]!.chargedFromGridWh, 555.56, 0.02);
  near(out.totalCostRawUah, 1.2, 0.002);
  near(out.chargingCostRawUah, 1.2, 0.002);
  assert.equal(sum(out.hourly.slice(0, 9).map(h => h.batteryChargeWh)), 0);
});

test('23:00 discharge never invents an earlier recharge on the same day', () => {
  const batteries = makeBattery();
  const out = generateSmartSchedule([device('continuous', true, [23])], 3.5,
    'cost_minimization', options(batteries, [23]));
  assert.equal(out.unmetMinutes, 0);
  assert.equal(out.hourly[23]!.batteryDischargeWh, 500);
  assert.equal(sum(out.hourly.map(h => h.batteryChargeWh)), 0);
  assert.equal(batteries[0]!.remainingWh, 1000);
});

test('full-blackout scheduled baseline is incomplete and is NOT comparable savings', () => {
  const baselineBattery = makeBattery();
  const optimizedBattery = makeBattery();
  const baseline = generateBaselineSchedule([device('scheduled')], 3.5, {
    ...options(baselineBattery), enableBatteryCharging: false,
  });
  const optimized = generateSmartSchedule([device('scheduled')], 3.5,
    'cost_minimization', options(optimizedBattery));
  assert.equal(baseline.unmetMinutes, 60);
  assert.equal(optimized.unmetMinutes, 0);
  // In planning.service, savings must be null because baseline is incomplete.
  assert.notEqual(baseline.unmetMinutes, optimized.unmetMinutes);
});
