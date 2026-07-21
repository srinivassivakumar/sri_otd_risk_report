import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import { classifyCycleBurden } from "./classifyCycleBurden.js";

async function truncateAll() {
	await getDb().unsafe("TRUNCATE TABLE public.metrics_availability_15s RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.metrics RESTART IDENTITY CASCADE");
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

test("classifies database-backed STANDARD, warmup, and rework evidence", async () => {
	const [organization] = (await getDb()`
		INSERT INTO organizations (name, slug)
		VALUES ('Burden Org', 'burden-org')
		RETURNING id, slug
	`) as { id: number; slug: string }[];
	if (!organization) throw new Error("Missing organization");

	const [machine] = (await getDb()`
		INSERT INTO machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES ('VMC-BURDEN', '10.0.0.71', 'FANUC', 'VMC-71', 'Milling', ${organization.id})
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
			'WO-BURDEN',
			'PART-BURDEN',
			'MILLING',
			20,
			2,
			'2026-07-06T08:00:00Z',
			'2026-07-06T10:00:00Z',
			40,
			5,
			${machine.id},
			${organization.id},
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
			'2026-07-06T08:00:00Z',
			'2026-07-06T09:30:00Z',
			2,
			'completed',
			'operator-burden',
			${organization.id}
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
			classification,
			classification_reason
		)
		VALUES
			(
				'2026-07-06T08:02:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				1,
				60,
				${operation.id},
				${run.id},
				'STANDARD',
				'short startup event'
			),
			(
				'2026-07-06T08:40:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				2,
				1500,
				${operation.id},
				${run.id},
				'STANDARD',
				'standard'
			),
			(
				'2026-07-06T08:50:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				3,
				300,
				${operation.id},
				${run.id},
				'REWORK',
				'rework'
			),
			(
				'2026-07-06T09:30:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				4,
				1500,
				${operation.id},
				${run.id},
				'STANDARD',
				'standard'
			)
	`;

	await getDb()`
		INSERT INTO metrics (
			batch_id,
			organization_id,
			machine_id,
			controller_type,
			metric_name,
			metric_value,
			collected_at,
			sample_time,
			schema_version
		)
		VALUES
			('burden-0', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 0, '2026-07-06T08:00:00Z', '2026-07-06T08:00:00Z', '1'),
			('burden-1', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 1, '2026-07-06T08:01:00Z', '2026-07-06T08:01:00Z', '1'),
			('burden-2', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 0, '2026-07-06T08:02:00Z', '2026-07-06T08:02:00Z', '1'),
			('burden-3', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 1, '2026-07-06T08:10:00Z', '2026-07-06T08:10:00Z', '1'),
			('burden-4', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 0, '2026-07-06T08:35:00Z', '2026-07-06T08:35:00Z', '1'),
			('burden-5', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 1, '2026-07-06T08:45:00Z', '2026-07-06T08:45:00Z', '1'),
			('burden-6', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 0, '2026-07-06T08:50:00Z', '2026-07-06T08:50:00Z', '1'),
			('burden-7', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 1, '2026-07-06T09:00:00Z', '2026-07-06T09:00:00Z', '1'),
			('burden-8', ${organization.slug}, ${machine.name}, 'FANUC', 'spindle_state', 0, '2026-07-06T09:25:00Z', '2026-07-06T09:25:00Z', '1')
	`;

	const result = await classifyCycleBurden.run({
		input: {
			organizationId: organization.id,
			productionRunId: run.id,
		},
	});

	expect(result.run).toMatchObject({
		productionRunId: run.id,
		runStart: "2026-07-06T08:00:00.000Z",
		runEnd: "2026-07-06T09:30:00.000Z",
		machineId: machine.id,
		machineName: machine.name,
		plannedCycleDurationSeconds: 2400,
		quantityProduced: 2,
	});
	expect(result.classification.setupWarmupCandidates).toHaveLength(1);
	expect(result.classification.setupWarmupCandidates[0]).toMatchObject({
		cycleIndex: 1,
		spindleActiveSeconds: 60,
	});
	expect(result.classification.acceptedStandardCycles).toHaveLength(2);
	expect(result.classification.acceptedStandardCycles[0]).toMatchObject({
		cycleIndex: 2,
		originalCycleStart: "2026-07-06T08:01:00.000Z",
		paceCycleStart: "2026-07-06T08:10:00.000Z",
	});
	expect(result.classification.acceptedStandardCycles[1]).toMatchObject({
		cycleIndex: 3,
		originalCycleStart: "2026-07-06T08:45:00.000Z",
		paceCycleStart: "2026-07-06T09:00:00.000Z",
	});
	expect(result.classification.reworkBurden).toMatchObject({
		totalElapsedSeconds: 600,
		totalSpindleActiveSeconds: 300,
		totalMachineCycleTimeSeconds: 300,
	});
	expect(result.classification.invalidCycles).toEqual([]);
	expect(result.classification.unclassifiedShortCycleBurden.events).toEqual([]);
	expect(result.runIssues).toEqual([]);
});
