import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import { classifyCycleBurden } from "./classifyCycleBurden.js";

async function truncateAll() {
	await getDb().unsafe("TRUNCATE TABLE public.downtime_events RESTART IDENTITY CASCADE");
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
		cycleDurationSeconds: 60,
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
		totalMachineCycleTimeSeconds: 300,
	});
	expect(result.classification.invalidCycles).toEqual([]);
	expect(result.classification.unclassifiedShortCycleBurden.events).toEqual([]);
	expect(result.runIssues).toEqual([]);
});

test("detects null-run downtime events and emits linkage issues", async () => {
	const [organization] = (await getDb()`
		INSERT INTO organizations (name, slug)
		VALUES ('Linkage Org', 'linkage-org')
		RETURNING id, slug
	`) as { id: number; slug: string }[];
	if (!organization) throw new Error("Missing organization");

	const [machine] = (await getDb()`
		INSERT INTO machines (
			name, ip_address, controller_type, machine_model, category, organization_id
		)
		VALUES ('VMC-LINKAGE', '10.0.0.91', 'FANUC', 'VMC-91', 'Milling', ${organization.id})
		RETURNING id, name
	`) as { id: number; name: string }[];
	if (!machine) throw new Error("Missing machine");

	const [operation1] = (await getDb()`
		INSERT INTO scheduled_operations (
			work_order_ref, part_no, operation_name, operation_number, target_quantity,
			planned_start_date, planned_finish_date, estimated_cycle_time_minutes,
			estimated_setup_time_minutes, assigned_machine_id, organization_id, status
		)
		VALUES (
			'WO-LINK-1', 'PART-LINK', 'MILLING', 10, 2,
			'2026-07-01T08:00:00Z', '2026-07-01T12:00:00Z', 60, 10,
			${machine.id}, ${organization.id}, 'completed'
		)
		RETURNING id
	`) as { id: number }[];
	if (!operation1) throw new Error("Missing operation1");

	const [operation2] = (await getDb()`
		INSERT INTO scheduled_operations (
			work_order_ref, part_no, operation_name, operation_number, target_quantity,
			planned_start_date, planned_finish_date, estimated_cycle_time_minutes,
			estimated_setup_time_minutes, assigned_machine_id, organization_id, status
		)
		VALUES (
			'WO-LINK-2', 'PART-LINK', 'MILLING', 20, 2,
			'2026-07-02T08:00:00Z', '2026-07-02T12:00:00Z', 60, 10,
			${machine.id}, ${organization.id}, 'completed'
		)
		RETURNING id
	`) as { id: number }[];
	if (!operation2) throw new Error("Missing operation2");

	const [run1] = (await getDb()`
		INSERT INTO production_runs (
			scheduled_operation_id, actual_start_time, actual_end_time, quantity_produced,
			status, operator_id, organization_id
		)
		VALUES (
			${operation1.id}, '2026-07-01T08:00:00Z', '2026-07-01T10:00:00Z', 2,
			'completed', 'operator-a', ${organization.id}
		)
		RETURNING id
	`) as { id: number }[];
	if (!run1) throw new Error("Missing run1");

	const [run2] = (await getDb()`
		INSERT INTO production_runs (
			scheduled_operation_id, actual_start_time, actual_end_time, quantity_produced,
			status, operator_id, organization_id
		)
		VALUES (
			${operation2.id}, '2026-07-01T11:00:00Z', '2026-07-01T14:00:00Z', 2,
			'completed', 'operator-b', ${organization.id}
		)
		RETURNING id
	`) as { id: number }[];
	if (!run2) throw new Error("Missing run2");

	await getDb()`
		INSERT INTO downtime_events (
			organization_id, machine_id, source, start_time, end_time, production_run_id
		)
		VALUES
			(
				${organization.id}, ${machine.id}, 'auto',
				'2026-07-01T08:30:00Z', '2026-07-01T08:45:00Z',
				NULL
			),
			(
				${organization.id}, ${machine.id}, 'auto',
				'2026-07-01T09:30:00Z', '2026-07-01T11:30:00Z',
				NULL
			);
	`;

	const [downtimeA] = (await getDb()`
		SELECT id FROM downtime_events
		WHERE organization_id = ${organization.id}
			AND machine_id = ${machine.id}
			AND start_time = '2026-07-01T08:30:00Z'
		LIMIT 1
	`) as { id: number }[];

	const [downtimeB] = (await getDb()`
		SELECT id FROM downtime_events
		WHERE organization_id = ${organization.id}
			AND machine_id = ${machine.id}
			AND start_time = '2026-07-01T09:30:00Z'
		LIMIT 1
	`) as { id: number }[];
	if (!downtimeA || !downtimeB) throw new Error("Missing downtime events");

	const result1 = await classifyCycleBurden.run({
		input: { organizationId: organization.id, productionRunId: run1.id },
	});

	const missingLinkIssues = result1.runIssues.filter(
		(i) => i.code === "downtime_missing_run_link",
	);
	expect(missingLinkIssues).toHaveLength(1);
	expect(missingLinkIssues[0]).toMatchObject({
		code: "downtime_missing_run_link",
		severity: "medium",
		scope: "downtime_event",
		confidenceImpact: "moderate",
	});
	expect(missingLinkIssues[0]?.evidence).toMatchObject({
		downtimeEventId: downtimeA.id,
		machineId: machine.id,
		inferredProductionRunId: run1.id,
	});

	const ambiguousForRun1 = result1.runIssues.filter(
		(i) => i.code === "downtime_ambiguous_run_link",
	);
	expect(ambiguousForRun1).toHaveLength(1);
	expect(ambiguousForRun1[0]?.evidence).toMatchObject({
		downtimeEventId: downtimeB.id,
		machineId: machine.id,
		candidates: expect.arrayContaining([
			expect.objectContaining({ productionRunId: run1.id }),
			expect.objectContaining({ productionRunId: run2.id }),
		]),
	});

	const result2 = await classifyCycleBurden.run({
		input: { organizationId: organization.id, productionRunId: run2.id },
	});

	const ambiguousForRun2 = result2.runIssues.filter(
		(i) => i.code === "downtime_ambiguous_run_link",
	);
	expect(ambiguousForRun2).toHaveLength(1);
	expect(ambiguousForRun2[0]?.evidence).toMatchObject({
		downtimeEventId: downtimeB.id,
		machineId: machine.id,
		candidates: expect.arrayContaining([
			expect.objectContaining({ productionRunId: run1.id }),
			expect.objectContaining({ productionRunId: run2.id }),
		]),
	});
});
