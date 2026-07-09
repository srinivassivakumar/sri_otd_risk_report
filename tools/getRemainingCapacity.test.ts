import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import {
	overlapMinutes,
	computeShiftMinutesForDay,
	getRemainingCapacity,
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

let orgId: number;
let machineId: number;

async function truncateCapacityTables() {
	await getDb().unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_dates RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.weekly_off_rules RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_calendars RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shift_breaks RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shifts RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");
}

async function seedCapacityFixtures(
	options: { hasHoliday?: boolean; hasUnavailability?: boolean } = {},
) {
	const [organization] = (await getDb()`
		INSERT INTO public.organizations (name, slug)
		VALUES ('Capacity Test Organization', 'capacity-test')
		RETURNING id
	`) as { id: number }[];

	if (!organization) {
		throw new Error("Fixture setup failed: organization not created");
	}

	const [machine] = (await getDb()`
		INSERT INTO public.machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES (
			'Capacity Machine',
			'10.0.0.7',
			'Fanuc',
			'VMC-500',
			'Milling',
			${organization.id}
		)
		RETURNING id
	`) as { id: number }[];

	if (!machine) {
		throw new Error("Fixture setup failed: machine not created");
	}

	orgId = organization.id;
	machineId = machine.id;

	const [morningShift] = (await getDb()`
		INSERT INTO public.shifts (name, start_local, duration_minutes, organization_id)
		VALUES ('Morning Shift', '08:00:00', 480, ${orgId})
		RETURNING id
	`) as { id: number }[];

	const [eveningShift] = (await getDb()`
		INSERT INTO public.shifts (name, start_local, duration_minutes, organization_id)
		VALUES ('Evening Shift', '16:00:00', 480, ${orgId})
		RETURNING id
	`) as { id: number }[];

	if (!morningShift || !eveningShift) {
		throw new Error("Fixture setup failed: shifts not created");
	}

	await getDb()`
		INSERT INTO public.shift_breaks (
			break_name,
			start_minutes_from_shift_start,
			duration_minutes,
			is_mandatory,
			break_order,
			shift_id,
			organization_id
		)
		VALUES
			('Morning Break', 240, 30, true, 1, ${morningShift.id}, ${orgId}),
			('Evening Break', 240, 30, true, 1, ${eveningShift.id}, ${orgId})
	`;

	const [calendar] = (await getDb()`
		INSERT INTO public.holiday_calendars (
			name,
			timezone,
			effective_from,
			effective_to,
			organization_id
		)
		VALUES ('Capacity Calendar', 'UTC', '2026-01-01', '2026-12-31', ${orgId})
		RETURNING id
	`) as { id: number }[];

	if (!calendar) {
		throw new Error("Fixture setup failed: calendar not created");
	}

	await getDb()`
		INSERT INTO public.weekly_off_rules (weekday, calendar_id)
		VALUES (0, ${calendar.id})
	`;

	if (options.hasHoliday) {
		await getDb()`
			INSERT INTO public.holiday_dates (name, date, calendar_id)
			VALUES ('Capacity Holiday', '2026-07-08', ${calendar.id})
		`;
	}

	if (options.hasUnavailability) {
		await getDb()`
			INSERT INTO public.machine_unavailabilities (
				organization_id,
				machine_id,
				unavailable_date,
				reason
			)
			VALUES (${orgId}, ${machineId}, '2026-07-08', 'Maintenance')
		`;
	}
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
	await seedCapacityFixtures();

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
	await seedCapacityFixtures({ hasHoliday: true });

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
	await seedCapacityFixtures({ hasUnavailability: true });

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
	await seedCapacityFixtures({ hasUnavailability: true });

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
	await seedCapacityFixtures();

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
