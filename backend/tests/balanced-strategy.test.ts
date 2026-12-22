import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSmartSchedule,
  type ApplianceTask,
} from "../src/math/scheduler";

test("Balanced Load uses a distinct smoothing objective", () => {
  const tasks: ApplianceTask[] = [
    {
      id: "steady",
      title: "Steady load",
      powerWatts: 1200,
      durationMinutes: 60,
      operatingMode: "continuous",
      fixedHours: [0],
      priority: 5,
    },
    {
      id: "short",
      title: "Short load",
      powerWatts: 1200,
      durationMinutes: 5,
      operatingMode: "continuous",
      fixedHours: [1],
      priority: 5,
    },
    {
      id: "flex",
      title: "Flexible load",
      powerWatts: 500,
      durationMinutes: 60,
      operatingMode: "flexible",
      priority: 3,
    },
  ];

  const options = {
    outageHours: Array.from({ length: 22 }, (_, i) => i + 2),
    tariffType: "single" as const,
    baseRateUah: 4.32,
  };

  const peak = generateSmartSchedule(
    tasks, 2, "peak_reduction", options
  );

  const balanced = generateSmartSchedule(
    tasks, 2, "balanced_load", options
  );

  const scheduledHour = (result: typeof peak) =>
    result.devices
      .find(device => device.id === "flex")!
      .slots
      .find(slot => slot.powerSourceType === "grid")?.hour;

  assert.equal(peak.unmetMinutes, 0);
  assert.equal(balanced.unmetMinutes, 0);

  assert.equal(scheduledHour(peak), 0);
  assert.equal(scheduledHour(balanced), 1);

  const unevenness = (result: typeof peak) =>
    result.hourly.reduce(
      (sum, hour) => sum + hour.gridLoadKw ** 2, 0
    );

  assert.ok(unevenness(balanced) < unevenness(peak));
});
