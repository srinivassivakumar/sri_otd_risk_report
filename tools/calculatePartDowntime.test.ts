import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import { calculatePartDowntime } from "./calculatePartDowntime.js";

async function truncateAll() {
	await getDb().unsafe("TRUNCATE TABLE public.metrics_availability_15s RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");
}

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await truncateAll();
});

afterAll(async () => {
	await truncateAll().catch(() => {});
});

async function seedDowntimeScenario() {
	const [org] = (await getDb()`
		INSERT INTO organizations (name, slug)
		VALUES ('Downtime Org', 'downtime-org')
		RETURNING id, slug
	`) as { id: number; slug: string }[];

	if (!org) throw new Error("Missing org");

	const [machine] = (await getDb()`
		INSERT INTO machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES ('VMC-DT', '10.0.0.50', 'FANUC', 'VMC-DT', 'Milling', ${org.id})
		RETURNING id, name
	`) as { id: number; name: string }[];

	if (!machine) throw new Error("Missing machine");

	const [operation] = (await getDb()`
		INSERT INTO scheduled_operations (
			work_order_ref,
			part_no,
			operation_name,
			operation_number,
			target_quantity,
			planned_start_date,
			planned_finish_date,
			estimated_cycle_time_minutes,
			estimated_setup_time_minutes,
			assigned_machine_id,
			organization_id,
			status
		)
		VALUES (
			'WO-DT',
			'PART-DT',
			'MILLING',
			40,
			3,
			'2026-07-06T00:00:00Z',
			'2026-07-06T01:00:00Z',
			10,
			5,
			${machine.id},
			${org.id},
			'completed'
		)
		RETURNING id
	`) as { id: number }[];

	if (!operation) throw new Error("Missing operation");

	const [run] = (await getDb()`
		INSERT INTO production_runs (
			scheduled_operation_id,
			actual_start_time,
			actual_end_time,
			quantity_produced,
			status,
			operator_id,
			organization_id
		)
		VALUES (
			${operation.id},
			'2026-07-06T00:00:00Z',
			'2026-07-06T00:35:00Z',
			2,
			'completed',
			'operator-dt',
			${org.id}
		)
		RETURNING id
	`) as { id: number }[];

	if (!run) throw new Error("Missing run");

	await getDb()`
		INSERT INTO part_events (
			sample_time,
			organization_id,
			machine_id,
			controller_type,
			part_count,
			cycle_time,
			scheduled_operation_id,
			production_run_id,
			work_order_ref,
			part_no,
			operation_number,
			operation_name,
			target_quantity,
			estimated_cycle_time_minutes,
			classification,
			classification_reason
		)
		VALUES
			(
				'2026-07-06T00:10:00Z',
				${org.slug},
				${machine.name},
				'FANUC',
				101,
				300,
				${operation.id},
				${run.id},
				'WO-DT',
				'PART-DT',
				40,
				'MILLING',
				3,
				10,
				'STANDARD',
				'standard'
			),
			(
				'2026-07-06T00:20:00Z',
				${org.slug},
				${machine.name},
				'FANUC',
				102,
				300,
				${operation.id},
				${run.id},
				'WO-DT',
				'PART-DT',
				40,
				'MILLING',
				3,
				10,
				'REWORK',
				'rework'
			),
			(
				'2026-07-06T00:30:00Z',
				${org.slug},
				${machine.name},
				'FANUC',
				103,
				300,
				${operation.id},
				${run.id},
				'WO-DT',
				'PART-DT',
				40,
				'MILLING',
				3,
				10,
				'STANDARD',
				'standard'
			)
	`;

	await getDb()`
		INSERT INTO metrics_availability_15s (machine_id, organization_id, op_date, availability)
		VALUES
			(${machine.name}, ${org.slug}, '2026-07-06T00:05:00Z', 'ACTIVE'),
			(${machine.name}, ${org.slug}, '2026-07-06T00:10:00Z', 'READY'),
			(${machine.name}, ${org.slug}, '2026-07-06T00:15:00Z', 'ACTIVE'),
			(${machine.name}, ${org.slug}, '2026-07-06T00:20:00Z', 'READY'),
			(${machine.name}, ${org.slug}, '2026-07-06T00:25:00Z', 'ACTIVE'),
			(${machine.name}, ${org.slug}, '2026-07-06T00:30:00Z', 'READY')
	`;

	return { orgId: org.id };
}

test("calculates STANDARD part downtime from machine cycle time and excludes rework elapsed time", async () => {
	const { orgId } = await seedDowntimeScenario();

	const result = await calculatePartDowntime.run({
		input: {
			organizationId: orgId,
			partNo: "PART-DT",
			operationNumber: 40,
		},
	});

	expect(result.totalRawPartEvents).toBe(3);
	expect(result.totalPartEvents).toBe(2);
	expect(result.runs).toHaveLength(1);

	const run = result.runs[0];
	if (!run) throw new Error("Expected downtime run result");
	expect(run.parts).toHaveLength(2);
	const firstPart = run.parts[0];
	const secondPart = run.parts[1];
	if (!firstPart || !secondPart) throw new Error("Expected two part downtime results");

	expect(firstPart.setupDowntimeSeconds).toBe(300);
	expect(firstPart.interCycleDowntimeSeconds).toBeNull();
	expect(firstPart.intraCycleDowntimeSeconds).toBe(0);
	expect(firstPart.downtimeSeconds).toBe(300);

	expect(secondPart.setupDowntimeSeconds).toBeNull();
	expect(secondPart.interCycleDowntimeSeconds).toBe(300);
	expect(secondPart.excludedReworkSeconds).toBe(600);
	expect(secondPart.intraCycleDowntimeSeconds).toBe(0);
	expect(secondPart.downtimeSeconds).toBe(300);

	expect(run.aggregate.totalMachineCycleTimeSeconds).toBe(600);
	expect(run.aggregate.totalSetupDowntimeSeconds).toBe(300);
	expect(run.aggregate.totalInterCycleDowntimeSeconds).toBe(300);
	expect(run.aggregate.totalIntraCycleDowntimeSeconds).toBe(0);
	expect(run.aggregate.totalExcludedReworkSeconds).toBe(600);
	expect(run.aggregate.totalDowntimeSeconds).toBe(600);
	expect(run.aggregate.efficiencyPercent).toBe(50);
});
