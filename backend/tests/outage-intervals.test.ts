import { test } from "node:test";
import assert from "node:assert/strict";
import { extractOutageHours } from "../src/services/outage-hours";

test("ordinary outage hours", () => {
  assert.deepEqual(extractOutageHours([3, 5, "07:00"]), [3, 5, 7]);
});

test("partial-hour outage 10:30–12:30", () => {
  assert.deepEqual(
    extractOutageHours([{ start: "10:30", end: "12:30" }]),
    [10, 11, 12]
  );
});

test("exact end boundary 10:00–12:00", () => {
  assert.deepEqual(
    extractOutageHours([{ start: "10:00", end: "12:00" }]),
    [10, 11]
  );
});

test("outage crossing midnight", () => {
  assert.deepEqual(
    extractOutageHours([{ start: "23:30", end: "01:15" }]),
    [0, 1, 23]
  );
});

test("nested hours and intervals", () => {
  assert.deepEqual(
    extractOutageHours({
      hours: [5],
      intervals: [{ start: "10:30", end: "12:30" }]
    }),
    [5, 10, 11, 12]
  );
});

test("zero-length interval", () => {
  assert.deepEqual(
    extractOutageHours([{ start: "10:00", end: "10:00" }]),
    []
  );
});
