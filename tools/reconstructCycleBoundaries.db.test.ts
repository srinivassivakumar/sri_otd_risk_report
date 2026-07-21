import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import { reconstructCycleBoundaries } from "./reconstructCycleBoundaries.js";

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

test("reconstructs database-backed cycles from raw spindle-state telemetry", async () => {
	const [organization] = (await getDb()`
		INSERT INTO organizations (name, slug)
		VALUES ('Boundary Org', 'boundary-org')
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
		VALUES ('VMC-BOUNDARY', '10.0.0.70', 'FANUC', 'VMC-70', 'Milling', ${organization.id})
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
			'WO-BOUNDARY',
			'PART-BOUNDARY',
			'MILLING',
			10,
			2,
			'2026-07-06T08:00:00Z',
			'2026-07-06T09:00:00Z',
			10,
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
			'2026-07-06T08:40:00Z',
			2,
			'completed',
			'operator-boundary',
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
				'2026-07-06T08:20:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				1,
				900,
				${operation.id},
				${run.id},
				'STANDARD',
				'standard'
			),
			(
				'2026-07-06T08:40:00Z',
				${organization.slug},
				${machine.name},
				'FANUC',
				2,
				960,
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
			(
				'batch-boundary-0',
				${organization.slug},
				${machine.name},
				'FANUC',
				'spindle_state',
				0,
				'2026-07-06T08:04:00Z',
				'2026-07-06T08:04:00Z',
				'1'
			),
			(
				'batch-boundary-1',
				${organization.slug},
				${machine.name},
				'FANUC',
				'spindle_state',
				1,
				'2026-07-06T08:05:00Z',
				'2026-07-06T08:05:00Z',
				'1'
			),
			(
				'batch-boundary-1-following',
				${organization.slug},
				${machine.name},
				'FANUC',
				'spindle_state',
				1,
				'2026-07-06T08:06:00Z',
				'2026-07-06T08:06:00Z',
				'1'
			),
			(
				'batch-boundary-2',
				${organization.slug},
				${machine.name},
				'FANUC',
				'spindle_state',
				1,
				'2026-07-06T08:24:00Z',
				'2026-07-06T08:24:00Z',
				'1'
			)
	`;

	const result = await reconstructCycleBoundaries.run({
		input: {
			organizationId: organization.id,
			productionRunId: run.id,
		},
	});

	expect(result.run).toMatchObject({
		productionRunId: run.id,
		runStart: "2026-07-06T08:00:00.000Z",
		machineId: machine.id,
		machineName: machine.name,
		machineKey: machine.name,
	});
	expect(result.cycles).toHaveLength(2);
	expect(result.cycles[0]).toMatchObject({
		productionRunId: run.id,
		cycleIndex: 1,
		searchBoundary: "2026-07-06T08:00:00.000Z",
		searchBoundarySource: "production_runs.actual_start_time",
		previousAcceptedBoundary: "2026-07-06T08:00:00.000Z",
		cycleStart: "2026-07-06T08:05:00.000Z",
		inferredCycleStart: "2026-07-06T08:05:00.000Z",
		cycleEnd: "2026-07-06T08:20:00.000Z",
		inferenceSource: "spindle_state",
		firstActiveSpindleValue: 1,
		nearestPriorSpindleSample: {
			sampleTime: "2026-07-06T08:04:00.000Z",
			metricValue: 0,
		},
		nearestFollowingSpindleSample: {
			sampleTime: "2026-07-06T08:06:00.000Z",
			metricValue: 1,
		},
		totalSpindleSamplesInWindow: 3,
		activeSpindleSamplesInWindow: 2,
		accepted: true,
	});
	expect(result.cycles[1]).toMatchObject({
		cycleIndex: 2,
		searchBoundarySource: "previous_accepted_standard_cycle_end",
		previousAcceptedBoundary: "2026-07-06T08:20:00.000Z",
		cycleStart: "2026-07-06T08:24:00.000Z",
		cycleEnd: "2026-07-06T08:40:00.000Z",
		inferenceSource: "spindle_state",
		accepted: true,
	});
	expect(result.runIssues).toEqual([]);
});
