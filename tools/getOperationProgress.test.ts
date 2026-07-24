import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client";
import { seedFixtures } from "./fixtures/seed";
import { getOperationProgress } from "./getOperationProgress";

let scheduledOperationId: number;
let machineName: string;
let orgSlug: string;

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");

	await seedFixtures(getDb());

	const [row] = (await getDb()`
		SELECT so.id AS op_id, m.name AS machine_name, o.slug AS org_slug
		FROM scheduled_operations so
		JOIN organizations o ON so.organization_id = o.id
		LEFT JOIN machines m ON so.assigned_machine_id = m.id
		WHERE so.work_order_ref = '2250'
	`) as { op_id: number; machine_name: string; org_slug: string }[];

	if (!row) {
		throw new Error("Fixture setup failed: operation 2250 not found");
	}

	scheduledOperationId = row.op_id;
	machineName = row.machine_name;
	orgSlug = row.org_slug;

	const baseTime = new Date("2026-07-06T00:00:00.000Z");
	for (let i = 0; i < 20; i++) {
		const cycleTime = i < 10 ? 30.0 : 50.0;
		await getDb()`
			INSERT INTO public.part_events (
				sample_time,
				organization_id,
				machine_id,
				controller_type,
				part_count,
				cycle_time,
				scheduled_operation_id
			)
			VALUES (
				${new Date(baseTime.getTime() + i * 60000)},
				${orgSlug},
				${machineName},
				'Fanuc',
				${(i + 1) * 10},
				${cycleTime},
				${scheduledOperationId}
			)
		`;
	}
});

afterAll(async () => {
	await getDb()
		.unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE")
		.catch(() => {});
});

test("returns zero progress for an operation with no production runs", async () => {
	const result = await getOperationProgress.run({
		input: { organizationId: 99999, scheduledOperationId: 99999 },
	});

	expect(result.quantityProduced).toBe(0);
	expect(result.actualDowntimeMinutes).toBe(0);
	expect(result.actualStartTime).toBeNull();
	expect(result.avgCycleTimeSeconds).toBeNull();
});

test("returns progress for an operation with production runs and part events", async () => {
	const result = await getOperationProgress.run({
		input: { organizationId: 1, scheduledOperationId },
	});

	expect(result.quantityProduced).toBe(50);
	expect(result.actualDowntimeMinutes).toBe(15);
	expect(result.actualStartTime).toBeString();
	expect(result.avgCycleTimeSeconds).toBe(35);
	expect(result.cycleQuality.medianCycleTimeSeconds).toBe(35);
	expect(result.cycleQuality.rawSampleCount).toBeGreaterThanOrEqual(20);
});

test("returns null cycle time for an operation with no assigned machine", async () => {
	const [row] = (await getDb()`
		SELECT id FROM scheduled_operations WHERE work_order_ref = '2263'
	`) as { id: number }[];

	if (!row) {
		throw new Error("Fixture setup failed: operation 2263 not found");
	}

	const result = await getOperationProgress.run({
		input: { organizationId: 1, scheduledOperationId: row.id },
	});

	expect(result.avgCycleTimeSeconds).toBeNull();
});

test("returns consistent types for a full cycle-time scenario", async () => {
	const result = await getOperationProgress.run({
		input: { organizationId: 1, scheduledOperationId },
	});

	expect(typeof result.quantityProduced).toBe("number");
	expect(typeof result.actualDowntimeMinutes).toBe("number");
	expect(typeof result.avgCycleTimeSeconds).toBe("number");
	expect(result.actualStartTime).toBeString();

	const startTime = new Date(result.actualStartTime as string);
	expect(startTime.getTime()).toBeGreaterThan(0);
});

test("output matches declared schema shape", async () => {
	const result = await getOperationProgress.run({
		input: { organizationId: 1, scheduledOperationId },
	});

	expect(result).toHaveProperty("quantityProduced");
	expect(result).toHaveProperty("actualDowntimeMinutes");
	expect(result).toHaveProperty("actualStartTime");
	expect(result).toHaveProperty("avgCycleTimeSeconds");

	expect(typeof result.quantityProduced).toBe("number");
	expect(typeof result.actualDowntimeMinutes).toBe("number");
	expect(typeof result.actualStartTime === "string" || result.actualStartTime === null).toBeTrue();
	expect(
		typeof result.avgCycleTimeSeconds === "number" || result.avgCycleTimeSeconds === null,
	).toBeTrue();
});
