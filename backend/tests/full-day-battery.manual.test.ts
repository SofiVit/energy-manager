import assert from 'node:assert/strict';
import test from 'node:test';

import { generateSmartSchedule } from '../src/math/scheduler';
import { createBatteryStates } from '../src/math/energyCalculator';

test('24h continuous device with EcoFlow and outage', () => {
  const tasks = [{
    id: 'heater',
    title: 'Continuous Heater',
    powerWatts: 400,
    durationMinutes: 1440,
    operatingMode: 'continuous' as const,
    allowBackupPower: true,
    priority: 1,
  }];

  const strategies = [
    'cost_minimization',
    'peak_reduction',
    'balanced_load',
  ] as const;

  for (const strategy of strategies) {
    const options = {
      outageHours: [10, 11],
      tariffType: 'custom' as const,
      baseRateUah: 4.32,
      dayRateUah: 5.50,
      nightRateUah: 2.16,
      enableBatteryCharging: false,
    };

    const withoutBattery = generateSmartSchedule(
      tasks, 3.5, strategy, options, true
    );

    const batteries = createBatteryStates([{
      id: 'ecoflow',
      title: 'EcoFlow',
      type: 'station',
      capacityWh: 1500,
      maxOutputWatts: 1800,
      chargeTimeMinutes: 90,
      initialChargePercent: 100,
    }]);

    const withBattery = generateSmartSchedule(
      tasks,
      3.5,
      strategy,
      { ...options, batteries },
      true
    );

    console.log(strategy, {
      withoutBatteryUnmet: withoutBattery.unmetMinutes,
      withBatteryUnmet: withBattery.unmetMinutes,
      outageGrid10: withBattery.hourly[10]?.gridLoadKw,
      outageGrid11: withBattery.hourly[11]?.gridLoadKw,
      totalCost: withBattery.totalCostRawUah,
    });

    assert.equal(withoutBattery.unmetMinutes, 120);
    assert.equal(withBattery.unmetMinutes, 0);

    assert.equal(withBattery.hourly[10]?.gridLoadKw, 0);
    assert.equal(withBattery.hourly[11]?.gridLoadKw, 0);

    assert.ok(
      Number.isFinite(withBattery.totalCostRawUah)
    );
  }
});
