import {
  createBatteryStates,
  chargeBatteriesFromGrid,
} from './src/math/energyCalculator';

const tests = [
  { name: 'HALF CHARGE - 1KW GRID', gridKw: 1 },
  { name: 'GRID UNAVAILABLE', gridKw: 0 },
  { name: 'GRID LIMIT 300W', gridKw: 0.3 },
];

for (const test of tests) {
  const batteries = createBatteryStates([{
    id: 'eco',
    title: 'EcoFlow',
    type: 'station',
    capacityWh: 1500,
    maxOutputWatts: 1800,
    chargeTimeMinutes: 90,
  }], 50);

  const before = batteries[0]!.remainingWh;

  const result = chargeBatteriesFromGrid(
    batteries,
    test.gridKw,
    4.32,
    0.9
  );

  console.log('\n=== ' + test.name + ' ===');
  console.log(JSON.stringify({
    initialWh: before,
    finalWh: batteries[0]!.remainingWh,
    chargedWh: result.totalChargeWh,
    gridDrawKw: result.totalGridDrawKw,
    chargingCostUah: result.totalChargingCostRawUah,
    allocations: result.allocations,
  }, null, 2));
}
