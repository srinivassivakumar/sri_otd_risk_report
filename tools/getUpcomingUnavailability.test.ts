import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client";
import { seedMachineUnavailability, seedUpcomingUnavailabilityFixtures } from "./fixtures/seed";
import { getUpcomingUnavailability } from "./getUpcomingUnavailability";

let orgId: number;
let machineId: number;
let otherOrgId: number;
let otherMachineId: number;

function dateOffset(daysFromNow: number): Date {
	const d = new Date();
	d.setUTCHours(0, 0, 0, 0);
	d.setUTCDate(d.getUTCDate() + daysFromNow);
	return d;
}

function dateStr(daysFromNow: number): string {
	return dateOffset(daysFromNow).toISOString().slice(0, 10);
}

function isoAtNoon(daysFromNow: number): string {
	const d = dateOffset(daysFromNow);
	d.setUTCHours(12, 0, 0, 0);
	return d.toISOString();
}

async function truncateTables() {
	await getDb().unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");
}

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await truncateTables();
	const seeded = await seedUpcomingUnavailabilityFixtures(getDb());
	orgId = seeded.orgId;
	machineId = seeded.machineId;
	otherOrgId = seeded.otherOrgId;
	otherMachineId = seeded.otherMachineId;
});

afterAll(async () => {
	await truncateTables().catch(() => {});
});

test("returns records inside the window", async () => {
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: dateStr(5),
		reason: "Preventive maintenance",
	});

	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([
		{
			startTime: `${dateStr(5)}T00:00:00.000Z`,
			endTime: `${dateStr(5)}T23:59:59.999Z`,
			reason: "Preventive maintenance",
		},
	]);
});

test("excludes records entirely outside the window", async () => {
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: dateStr(20),
		reason: "Holiday",
	});

	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([]);
});

test("excludes records in the past", async () => {
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: dateStr(-1),
		reason: "Past maintenance",
	});

	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([]);
});

test("returns empty array when no upcoming unavailability", async () => {
	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([]);
});

test("excludes rows for another machine or organization", async () => {
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: dateStr(5),
		reason: "M1 maintenance",
	});
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId: otherMachineId,
		unavailableDate: dateStr(6),
		reason: "Other machine",
	});
	await seedMachineUnavailability(getDb(), {
		organizationId: otherOrgId,
		machineId,
		unavailableDate: dateStr(7),
		reason: "Other org",
	});

	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([
		{
			startTime: `${dateStr(5)}T00:00:00.000Z`,
			endTime: `${dateStr(5)}T23:59:59.999Z`,
			reason: "M1 maintenance",
		},
	]);
});

test("handles null reason", async () => {
	await seedMachineUnavailability(getDb(), {
		organizationId: orgId,
		machineId,
		unavailableDate: dateStr(5),
		reason: null,
	});

	const result = await getUpcomingUnavailability.run({
		input: { organizationId: orgId, machineId, windowEnd: isoAtNoon(10) },
	});

	expect(result.records).toEqual([
		{
			startTime: `${dateStr(5)}T00:00:00.000Z`,
			endTime: `${dateStr(5)}T23:59:59.999Z`,
			reason: null,
		},
	]);
});
