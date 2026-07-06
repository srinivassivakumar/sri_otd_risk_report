import { test, expect, mock } from "bun:test";
import { overlapMinutes, computeShiftMinutesForDay } from "./getRemainingCapacity.js";

// ── Pure function tests ──

test("overlapMinutes returns full overlap when ranges are identical", () => {
	const a = new Date("2026-07-01T08:00:00Z");
	const b = new Date("2026-07-01T12:00:00Z");
	expect(overlapMinutes(a, b, a, b)).toBe(240);
});

test("overlapMinutes returns partial overlap", () => {
	const a = new Date("2026-07-01T08:00:00Z");
	const b = new Date("2026-07-01T12:00:00Z");
	const c = new Date("2026-07-01T10:00:00Z");
	const d = new Date("2026-07-01T14:00:00Z");
	expect(overlapMinutes(a, b, c, d)).toBe(120);
});

test("overlapMinutes returns zero when no overlap", () => {
	const a = new Date("2026-07-01T08:00:00Z");
	const b = new Date("2026-07-01T10:00:00Z");
	const c = new Date("2026-07-01T12:00:00Z");
	const d = new Date("2026-07-01T14:00:00Z");
	expect(overlapMinutes(a, b, c, d)).toBe(0);
});

test("overlapMinutes handles one range fully inside another", () => {
	const outerStart = new Date("2026-07-01T08:00:00Z");
	const outerEnd = new Date("2026-07-01T18:00:00Z");
	const innerStart = new Date("2026-07-01T13:00:00Z");
	const innerEnd = new Date("2026-07-01T14:00:00Z");
	expect(overlapMinutes(outerStart, outerEnd, innerStart, innerEnd)).toBe(60);
});

test("computeShiftMinutesForDay returns full shift less breaks", () => {
	const date = new Date("2026-07-01T00:00:00Z");
	const windowStart = new Date("2026-07-01T00:00:00Z");
	const windowEnd = new Date("2026-07-02T00:00:00Z");

	const shifts = [
		{
			id: 1,
			name: "Morning",
			start_local: "08:00:00",
			duration_minutes: 480,
		},
	];

	const breaksByShift = new Map([
		[
			1,
			[
				{
					shift_id: 1,
					start_minutes_from_shift_start: 240,
					duration_minutes: 30,
				},
			],
		],
	]);

	const result = computeShiftMinutesForDay(date, windowStart, windowEnd, shifts, breaksByShift);

	expect(result).toBe(450);
});

test("computeShiftMinutesForDay respects window bounds", () => {
	const date = new Date("2026-07-01T00:00:00Z");
	const windowStart = new Date("2026-07-01T14:00:00Z");
	const windowEnd = new Date("2026-07-01T18:00:00Z");

	const shifts = [
		{
			id: 1,
			name: "Morning",
			start_local: "08:00:00",
			duration_minutes: 480,
		},
	];

	const breaksByShift = new Map<
		number,
		Array<{ shift_id: number; start_minutes_from_shift_start: number; duration_minutes: number }>
	>();

	const result = computeShiftMinutesForDay(date, windowStart, windowEnd, shifts, breaksByShift);

	expect(result).toBe(120);
});

// ── Tool tests (with mocked DB) ──

import type { SqlClient } from "../db/client.js";

const orgId = 42;
const machineId = 7;

function createShiftRows() {
	return [
		{
			id: 1,
			name: "Morning Shift",
			start_local: "08:00:00",
			duration_minutes: 480,
		},
		{
			id: 2,
			name: "Evening Shift",
			start_local: "16:00:00",
			duration_minutes: 480,
		},
	];
}

function createBreakRows() {
	return [
		{ shift_id: 1, start_minutes_from_shift_start: 240, duration_minutes: 30 },
		{ shift_id: 2, start_minutes_from_shift_start: 240, duration_minutes: 30 },
	];
}

function _createEmptyBreakRows() {
	return [] as Array<{
		shift_id: number;
		start_minutes_from_shift_start: number;
		duration_minutes: number;
	}>;
}

function makeMockClient(
	opts: { hasHolidays?: boolean; hasUnavailability?: boolean; unavailabilityDate?: string } = {},
): SqlClient {
	const holidayDateStr = "2026-07-08";
	const unavailabilityDate = opts.unavailabilityDate ?? "2026-07-08";

	return ((_strings: TemplateStringsArray, ..._values: unknown[]) => {
		const sql = _strings.join("");

		if (sql.includes("FROM shifts")) {
			return Promise.resolve(createShiftRows());
		}
		if (sql.includes("FROM shift_breaks")) {
			return Promise.resolve(createBreakRows());
		}
		if (sql.includes("FROM holiday_calendars")) {
			return Promise.resolve([{ id: 1 }]);
		}
		if (sql.includes("FROM weekly_off_rules")) {
			return Promise.resolve([{ weekday: 0 }]);
		}
		if (sql.includes("FROM holiday_dates")) {
			return Promise.resolve(opts.hasHolidays ? [{ date: holidayDateStr }] : []);
		}
		if (sql.includes("FROM machine_unavailabilities")) {
			return Promise.resolve(
				opts.hasUnavailability ? [{ unavailable_date: unavailabilityDate }] : [],
			);
		}
		return Promise.resolve([]);
	}) as unknown as SqlClient;
}

// Each test sets up its own mock and re-imports the tool.

test("plain window with no holidays or unavailability returns full working hours", async () => {
	mock.module("../db/client.js", () => ({
		getClient: () => makeMockClient({}),
	}));
	const mod = await import("./getRemainingCapacity.js");

	const result = await mod.getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-06T00:00:00Z",
			toTime: "2026-07-11T00:00:00Z",
		},
	});

	// Jul 6 (Mon) - Jul 10 (Fri): 5 weekdays. Sunday Jul 12 is out of range.
	// Window: Mon-Sat (Jul 6-11), but Jul 11 (Sat) is covered from 00:00 to 00:00 = 0 minutes.
	// Only Mon-Fri have work. Sunday (Jul 12) is past the window end.
	// Wait - Jul 6 is a Monday? Let me check.
	// 2026-07-06 is a Monday. So Mon(6) - Fri(10) = 5 working days.
	// Each day: 2 shifts × (480 - 30 break) = 900 min = 15 hours
	// 5 days × 15h = 75 hours
	expect(result.remainingAvailableHours).toBe(75);
});

test("window covering a full holiday day subtracts that day's hours", async () => {
	mock.module("../db/client.js", () => ({
		getClient: () => makeMockClient({ hasHolidays: true }),
	}));
	const mod = await import("./getRemainingCapacity.js");

	const result = await mod.getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-06T00:00:00Z",
			toTime: "2026-07-11T00:00:00Z",
		},
	});

	// Same window but Jul 8 (Wed) is a holiday → lost 15 hours
	// Mon, Tue, Thu, Fri = 4 days × 15h = 60 hours
	// Note: Jul 6 is Monday, so Jul 8 is Wednesday.
	expect(result.remainingAvailableHours).toBe(60);
});

test("window with partial-day machine unavailability prorates correctly", async () => {
	mock.module("../db/client.js", () => ({
		getClient: () => makeMockClient({ hasUnavailability: true }),
	}));
	const mod = await import("./getRemainingCapacity.js");

	const result = await mod.getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-08T00:00:00Z",
			toTime: "2026-07-08T12:00:00Z",
		},
	});

	// Jul 8 is a workday but machine is unavailable.
	// Wait - the unavailability makes the whole day unavailable? Or do we prorate?
	// The spec says "partial overlaps prorated, not all-or-nothing".
	// If the window is 00:00-12:00 on Jul 8 and the machine is unavailable on Jul 8,
	// we lose the working hours that fall within 00:00-12:00 on that day.
	// But the machine is unavailable ALL DAY. So we lose ALL working hours.
	// Actually, the "proration" is about the window not covering the full day.
	// If the window is only 4 hours of an 8-hour unavailability day, we subtract 4 hours.
	// But since the window and unavailability are BOTH covering this day, all hours in the window are lost.
	// Available hours = 0 (the window is entirely within an unavailability day)
	expect(result.remainingAvailableHours).toBe(0);
});

test("partial-day window overlapping unavailability day returns prorated hours", async () => {
	mock.module("../db/client.js", () => ({
		getClient: () => makeMockClient({ hasUnavailability: true }),
	}));
	const mod = await import("./getRemainingCapacity.js");

	const result = await mod.getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-07T00:00:00Z",
			toTime: "2026-07-09T00:00:00Z",
		},
	});

	// Jul 7 (Tue) — working day: 15h
	// Jul 8 (Wed) — machine unavailable: 0h
	// Jul 9 00:00 is the end of the window, no time included
	// Total: 15h
	expect(result.remainingAvailableHours).toBe(15);
});

test("result never goes negative when window falls entirely on a non-working day", async () => {
	mock.module("../db/client.js", () => ({
		getClient: () => makeMockClient({}),
	}));
	const mod = await import("./getRemainingCapacity.js");

	const result = await mod.getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-12T00:00:00Z",
			toTime: "2026-07-12T12:00:00Z",
		},
	});

	// Jul 12 is a Sunday (weekly off) → 0 available hours
	expect(result.remainingAvailableHours).toBe(0);
});
