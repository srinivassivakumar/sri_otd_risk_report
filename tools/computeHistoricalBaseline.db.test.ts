import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import { computeHistoricalBaseline } from "./computeHistoricalBaseline.js";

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

test("builds a database-backed baseline from earlier completed comparable runs", async () => {
	const [organization] = (await getDb()`
		INSERT INTO organizations (name, slug)
		VALUES ('Baseline Org', 'baseline-org')
		RETURNING id, slug
	`) as { id: number; slug: string }[];
	if (!organization) throw new Error("Missing organization");
	const [machine] = (await getDb()`
		INSERT INTO machines (
			name, ip_address, controller_type, machine_model, category, organization_id
		)
		VALUES ('VMC-BASELINE', '10.0.0.81', 'FANUC', 'VMC-81', 'Milling', ${organization.id})
		RETURNING id, name
	`) as { id: number; name: string }[];
	if (!machine) throw new Error("Missing machine");
	const [operation] = (await getDb()`
		INSERT INTO scheduled_operations (
			work_order_ref, part_no, operation_name, operation_number, target_quantity,
			planned_start_date, planned_finish_date, estimated_cycle_time_minutes,
			estimated_setup_time_minutes, assigned_machine_id, organization_id, status
		)
		VALUES (
			'WO-BASELINE', 'PART-BASELINE', 'MILLING', 20, 4,
			'2026-07-01T08:00:00Z', '2026-07-05T10:00:00Z', 40,
			5, ${machine.id}, ${organization.id}, 'released'
		)
		RETURNING id
	`) as { id: number }[];
	if (!operation) throw new Error("Missing operation");
	const priorDurations = [2280, 2400, 2520];
	for (const [index, duration] of priorDurations.entries()) {
		const start = new Date(Date.UTC(2026, 6, index + 1, 8));
		const end = new Date(start.getTime() + duration * 1000);
		const [productionRun] = (await getDb()`
			INSERT INTO production_runs (
				scheduled_operation_id, actual_start_time, actual_end_time, quantity_produced,
				status, operator_id, organization_id
			)
			VALUES (
				${operation.id}, ${start}, ${end}, 1, 'completed',
				${`operator-${index + 1}`}, ${organization.id}
			)
			RETURNING id
		`) as { id: number }[];
		if (!productionRun) throw new Error("Missing prior run");
		await getDb()`
			INSERT INTO part_events (
				sample_time, organization_id, machine_id, controller_type, part_count,
				cycle_time, scheduled_operation_id, production_run_id, classification,
				classification_reason
			)
			VALUES (
				${end}, ${organization.slug}, ${machine.name}, 'FANUC', 1,
				${duration}, ${operation.id}, ${productionRun.id}, 'STANDARD', 'standard'
			)
		`;
		await getDb()`
			INSERT INTO metrics (
				batch_id, organization_id, machine_id, controller_type, metric_name,
				metric_value, collected_at, sample_time, schema_version
			)
			VALUES (
				${`baseline-${index}`}, ${organization.slug}, ${machine.name}, 'FANUC',
				'spindle_state', 1, ${start}, ${start}, '1'
			)
		`;
	}
	const [targetRun] = (await getDb()`
		INSERT INTO production_runs (
			scheduled_operation_id, actual_start_time, quantity_produced, status,
			operator_id, organization_id
		)
		VALUES (
			${operation.id}, '2026-07-05T08:00:00Z', 0, 'active',
			'operator-current', ${organization.id}
		)
		RETURNING id
	`) as { id: number }[];
	if (!targetRun) throw new Error("Missing target run");

	const result = await computeHistoricalBaseline.run({
		input: {
			organizationId: organization.id,
			productionRunId: targetRun.id,
		},
	});

	expect(result.target).toMatchObject({
		productionRunId: targetRun.id,
		partNo: "PART-BASELINE",
		operationNumber: 20,
	});
	expect(result.candidatePriorRunCount).toBe(3);
	expect(result.usableHistoryRunCount).toBe(3);
	expect(result.usableStandardCycleCount).toBe(3);
	expect(result.historicalMedianCycleDurationSeconds).toBe(2400);
	expect(result.variation).toMatchObject({
		minimumSeconds: 2280,
		maximumSeconds: 2520,
		spreadSeconds: 240,
		stability: "stable",
	});
	expect(result.confidenceScore).toBe(0.7);
	expect(result.confidenceLabel).toBe("medium");
	expect(result.issues).toEqual([]);

	const missing = await computeHistoricalBaseline.run({
		input: {
			organizationId: organization.id,
			productionRunId: 999999,
		},
	});
	expect(missing.target).toBeNull();
	expect(missing.historicalMedianCycleDurationSeconds).toBeNull();
	expect(missing.confidenceFactors).toEqual([
		"Target production run was not found for the organization",
	]);
	expect(missing.issues).toEqual([]);
});
