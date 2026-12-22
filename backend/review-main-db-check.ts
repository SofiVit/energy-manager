import "dotenv/config";
import assert from "node:assert/strict";
import { pool } from "./src/db";
import { calculatePlanningForUser } from "./src/services/planning.service";

async function main() {
  const db = await pool.query("SELECT current_database() AS name");

  assert.equal(
    db.rows[0]?.name,
    "energy_manager",
    "STOP: Wrong database!"
  );

  const users = await pool.query(`
    SELECT u.id, COUNT(d.id)::int AS active_devices
    FROM users u
    LEFT JOIN user_devices d
      ON d.user_id = u.id AND d.is_active = true
    GROUP BY u.id
    ORDER BY active_devices DESC, u.id
    LIMIT 1
  `);

  const user = users.rows[0];
  assert.ok(user, "No test user found");

  console.log("DATABASE:", db.rows[0].name);
  console.log("ACTIVE DEVICES:", user.active_devices);

  const result = await calculatePlanningForUser(user.id, {
    strategy: "cost_minimization",
    initialChargePercent: 100,
    daysHorizon: 30,
    persistSchedule: false,
  });

  console.log("RESULT:", {
    costBefore: result.optimization.costBeforeUah,
    costAfter: result.optimization.costAfterUah,
    peakBefore: result.optimization.peakKwBefore,
    peakAfter: result.optimization.peakKwAfter,
    unmetMinutes: result.schedule.unmetMinutes,
    batteryCount: result.batteries.length,
  });

  assert.equal(result.schedule.hourly.length, 24);

  console.log("MAIN DATABASE CALCULATION PASSED");
}

main()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
