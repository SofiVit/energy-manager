import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSmartSchedule } from '../src/math/scheduler';
import { generateBaselineSchedule } from '../src/math/baseline';
import { createBatteryStates } from '../src/math/energyCalculator';
import { getTariffRateForHour } from '../src/math/tariffCalculator';

const fullBlackout = Array.from({ length: 24 }, (_, i) => i);
const battery = () => createBatteryStates([{
  id: 'bat', title: 'Battery', type: 'station',
  capacityWh: 2000, maxOutputWatts: 1500, chargeTimeMinutes: 120,
}]);

test('cost-min chooses heavy task for cheap window rather than raising daily costs', () => {
  const tasks = [
    {id:'small', title:'Small', powerWatts:100, durationMinutes:60, operatingMode:'scheduled' as const, priority:5},
    {id:'large', title:'Large', powerWatts:1000, durationMinutes:60, operatingMode:'scheduled' as const, priority:1},
  ];
  const opts = {
    outageHours: Array.from({length:24},(_,h)=>h).filter((h)=>h!==7 && h!==23),
    tariffType:'dual' as const,baseRateUah:4.32,enableBatteryCharging:false,
  };
  const baseline = generateBaselineSchedule(tasks,1,opts);
  const optimized = generateSmartSchedule(tasks,1,'cost_minimization',opts);
  assert.equal(optimized.unmetMinutes,0);
  assert.equal(optimized.totalCostRawUah,2.592);
  assert.ok(optimized.totalCostRawUah <= baseline.totalCostRawUah);
});

test('scheduled appliance can run uninterrupted from backup during outage', () => {
  const b = battery();
  const result = generateSmartSchedule([{
    id:'scheduled', title:'Scheduled', powerWatts:500, durationMinutes:60,
    operatingMode:'scheduled', priority:3, allowBackupPower:true,
  }],3.5,'cost_minimization',{
    outageHours:fullBlackout,batteries:b,enableBatteryCharging:false,
  });
  assert.equal(result.unmetMinutes,0);
  assert.equal(result.hourly.reduce((n,h)=>n+h.gridLoadKw,0),0);
  assert.equal(result.devices[0]?.slots[0]?.powerSourceType,'battery');
  assert.equal(b[0]?.remainingWh,1500);
});

test('flexible appliance can use backup when there is no grid supply', () => {
  const b = battery();
  const result = generateSmartSchedule([{
    id:'flex', title:'Flex', powerWatts:500,durationMinutes:60,
    operatingMode:'flexible', priority:3,allowBackupPower:true,
  }],3.5,'cost_minimization',{
    outageHours:fullBlackout,batteries:b,enableBatteryCharging:false,
  });
  assert.equal(result.unmetMinutes,0);
  assert.equal(result.devices[0]?.slots[0]?.powerSourceType,'battery');
});

test('no battery fallback if backup is explicitly disabled', () => {
  for(const mode of ['scheduled','flexible'] as const){
    const result = generateSmartSchedule([{
      id:'dev',title:'Device',powerWatts:500,durationMinutes:60,
      operatingMode:mode,priority:3,allowBackupPower:false,
    }],3.5,'cost_minimization',{
      outageHours:fullBlackout,batteries:battery(),enableBatteryCharging:false,
    });
    assert.equal(result.unmetMinutes,60);
  }
});

test('recharging after a late discharge cannot appear earlier in the day', () => {
  const b = battery();
  const result = generateSmartSchedule([{
    id:'load',title:'Load',powerWatts:500,durationMinutes:60,
    operatingMode:'continuous',fixedHours:[23],priority:3,allowBackupPower:true,
  }],3.5,'cost_minimization',{
    outageHours:[23],batteries:b,tariffType:'dual',baseRateUah:4.32,enableBatteryCharging:true,
  });
  assert.equal(result.unmetMinutes,0);
  assert.equal(result.hourly[23]?.batteryDischargeWh,500);
  assert.equal(result.hourly.reduce((n,h)=>n+h.batteryChargeWh,0),0);
  assert.equal(b[0]?.remainingWh,1500);
});

test('explicit zero-cost custom rate remains zero rather than silently using base', () => {
  assert.equal(getTariffRateForHour({tariffType:'custom',baseRateUah:4.32,dayRateUah:0,nightRateUah:2,hourOfDay:12}),0);
});
