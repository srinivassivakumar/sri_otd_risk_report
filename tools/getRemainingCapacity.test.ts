import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import {
	seedCapacityFixtures,
	seedCapacityHoliday,
	seedMachineUnavailability,
} from "./fixtures/seed";
import {
	computeShiftMinutesForDay,
	computeWorkingMinutesForLocalDay,
	getRemainingCapacity,
	overlapMinutes,
	zonedLocalDateTime,
} from "./getRemainingCapacity.js";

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

test("zonedLocalDateTime respects the factory calendar timezone", () => {
	expect(zonedLocalDateTime("2026-07-06", "06:00:00", "Asia/Kolkata").toISOString()).toBe(
		"2026-07-06T00:30:00.000Z",
	);
});

test("working capacity merges overlapping shifts and subtracts global breaks once", () => {
	const result = computeWorkingMinutesForLocalDay(
		"2026-07-06",
		"Asia/Kolkata",
		new Date("2026-07-06T00:30:00.000Z"),
		new Date("2026-07-06T11:00:00.000Z"),
		[
			{ id: 1, name: "First", start_local: "06:00:00", duration_minutes: 480 },
			{ id: 2, name: "General", start_local: "09:00:00", duration_minutes: 450 },
		],
		new Map(),
		[
			{
				id: 1,
				name: "Food break",
				start_time: "08:30:00",
				duration_minutes: 30,
			},
		],
	);
	expect(result).toBe(600);
});

let orgId: number;
let machineId: number;

async function truncateCapacityTables() {
	await getDb().unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_dates RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.weekly_off_rules RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_calendars RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shift_breaks RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.breaks RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shifts RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");
}

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await truncateCapacityTables();
});

afterAll(async () => {
	await truncateCapacityTables().catch(() => {});
});

test("plain window with no holidays or unavailability returns full working hours", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;

	const result = await getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-06T00:00:00Z",
			toTime: "2026-07-11T00:00:00Z",
		},
	});

	expect(result.remainingAvailableHours).toBe(75);
});

test("window covering a full holiday day subtracts that day's hours", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;
	await seedCapacityHoliday(getDb(), seeded.calendarId);

	const result = await getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-06T00:00:00Z",
			toTime: "2026-07-11T00:00:00Z",
		},
	});

	expect(result.remainingAvailableHours).toBe(60);
});

test("window with partial-day machine unavailability prorates correctly", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: "2026-07-08",
		reason: "Maintenance",
	});

	const result = await getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-08T00:00:00Z",
			toTime: "2026-07-08T12:00:00Z",
		},
	});

	expect(result.remainingAvailableHours).toBe(0);
});

test("partial-day window overlapping unavailability day returns prorated hours", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: "2026-07-08",
		reason: "Maintenance",
	});

	const result = await getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-07T00:00:00Z",
			toTime: "2026-07-09T00:00:00Z",
		},
	});

	expect(result.remainingAvailableHours).toBe(15);
});

test("result never goes negative when window falls entirely on a non-working day", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;

	const result = await getRemainingCapacity.run({
		input: {
			organizationId: orgId,
			machineId,
			fromTime: "2026-07-12T00:00:00Z",
			toTime: "2026-07-12T12:00:00Z",
		},
	});

	expect(result.remainingAvailableHours).toBe(0);
});
