import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isTaskOverdue, utcStartOfDay } from "../utils/taskDates.js";

describe("UTC due-date boundaries", () => {
  it("uses UTC midnight as the day boundary, including immediately around midnight", () => {
    const justBefore = new Date("2026-04-12T23:59:59.999Z");
    const justAfter = new Date("2026-04-13T00:00:00.001Z");
    assert.equal(utcStartOfDay(justBefore).toISOString(), "2026-04-12T00:00:00.000Z");
    assert.equal(utcStartOfDay(justAfter).toISOString(), "2026-04-13T00:00:00.000Z");
    assert.equal(isTaskOverdue("2026-04-12T00:00:00.000Z", "Pending", justBefore), false);
    assert.equal(isTaskOverdue("2026-04-12T00:00:00.000Z", "Pending", justAfter), true);
    assert.equal(isTaskOverdue("2026-04-13T00:00:00.000Z", "Pending", justAfter), false);
  });

  it("never treats completed tasks as overdue", () => {
    assert.equal(isTaskOverdue("2026-04-01T00:00:00.000Z", "Completed", new Date("2026-04-13T00:00:00Z")), false);
  });
});
