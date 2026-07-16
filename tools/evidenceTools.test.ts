import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client.js";
import {
	seedCapacityFixtures,
	seedCapacityHoliday,
	seedFixtures,
	seedMachineUnavailability,
} from "./fixtures/seed.js";
import { getOperationContext } from "./getOperationContext.js";
import { getPartOperationHistory } from "./getPartOperationHistory.js";
import { getRunEvidence } from "./getRunEvidence.js";
import { getTimeWindowContext } from "./getTimeWindowContext.js";

async function truncateAll() {
	await getDb().unsafe("TRUNCATE TABLE public.machine_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.downtime_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.downtime_reasons RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_time_logs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_dates RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.weekly_off_rules RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.holiday_calendars RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shift_breaks RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shifts RESTART IDENTITY CASCADE");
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

async function seedEvidenceScenario() {
	const ids = await seedFixtures(getDb());
	const [context] = (await getDb()`
		SELECT
			so.id AS scheduled_operation_id,
			so.organization_id,
			so.assigned_machine_id,
			m.name AS machine_name,
			o.slug AS organization_slug
		FROM scheduled_operations so
		JOIN organizations o
			ON o.id = so.organization_id
		JOIN machines m
			ON m.id = so.assigned_machine_id
		WHERE so.id = ${ids.op6}
	`) as {
		scheduled_operation_id: number;
		organization_id: number;
		assigned_machine_id: number;
		machine_name: string;
		organization_slug: string;
	}[];

	if (!context) throw new Error("Fixture setup failed: op6 context missing");

	const [run] = (await getDb()`
		INSERT INTO production_runs (
			scheduled_operation_id,
			actual_start_time,
			actual_end_time,
			quantity_produced,
			status,
			operator_id,
			organization_id,
			total_downtime_minutes,
			actual_downtime_minutes
		)
		VALUES (
			${context.scheduled_operation_id},
			'2026-07-06T02:00:00Z',
			'2026-07-06T06:00:00Z',
			2,
			'completed',
			'operator-1',
			${context.organization_id},
			40,
			30
		)
		RETURNING id
	`) as { id: number }[];

	if (!run) throw new Error("Fixture setup failed: run missing");

	await getDb()`
		INSERT INTO production_time_logs (
			production_run_id,
			organization_id,
			operator_id,
			start_time,
			end_time,
			event_type,
			status,
			duration_minutes,
			spindle_time_minutes,
			quantity_in_session,
			actual_downtime_minutes
		)
		VALUES
			(
				${run.id},
				${context.organization_id},
				'operator-1',
				'2026-07-06T02:00:00Z',
				'2026-07-06T03:00:00Z',
				'setup',
				'completed',
				60,
				15,
				0,
				10
			),
			(
				${run.id},
				${context.organization_id},
				'operator-1',
				'2026-07-06T03:00:00Z',
				'2026-07-06T06:00:00Z',
				'production',
				'completed',
				180,
				90,
				2,
				20
			)
	`;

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
			classification
		)
		VALUES
			(
				'2026-07-06T03:30:00Z',
				${context.organization_slug},
				${context.machine_name},
				'FANUC',
				2001,
				300,
				${context.scheduled_operation_id},
				${run.id},
				'2250',
				'FLANGE-02',
				30,
				'Turning',
				150,
				10,
				'STANDARD'
			),
			(
				'2026-07-06T04:30:00Z',
				${context.organization_slug},
				${context.machine_name},
				'FANUC',
				2002,
				420,
				${context.scheduled_operation_id},
				${run.id},
				'2250',
				'FLANGE-02',
				30,
				'Turning',
				150,
				10,
				'REWORK'
			)
	`;

	const [reason] = (await getDb()`
		INSERT INTO downtime_reasons (reason, category, organization_id)
		VALUES ('Feed hold', 'performance', ${context.organization_id})
		RETURNING id
	`) as { id: number }[];

	await getDb()`
		INSERT INTO downtime_events (
			organization_id,
			machine_id,
			source,
			reason_id,
			description,
			start_time,
			end_time
		)
		VALUES (
			${context.organization_id},
			${context.assigned_machine_id},
			'auto',
			${reason?.id},
			'Controller feed hold',
			'2026-07-06T04:00:00Z',
			'2026-07-06T04:30:00Z'
		)
	`;

	await getDb()`
		INSERT INTO machine_events (
			organization_id,
			machine_id,
			user_id,
			event_type,
			message,
			is_active,
			created_at
		)
		VALUES (
			${context.organization_id},
			${context.assigned_machine_id},
			'system',
			'PRODUCTION_COMPLETED',
			'2250, FLANGE-02, 30, Produced Quantity: 2',
			false,
			'2026-07-06T05:55:00Z'
		)
	`;

	return { ...context, runId: run.id };
}

test("getOperationContext returns planned operation and related runs", async () => {
	const seeded = await seedEvidenceScenario();

	const result = await getOperationContext.run({
		input: {
			organizationId: seeded.organization_id,
			scheduledOperationId: seeded.scheduled_operation_id,
		},
	});

	expect(result.operation?.workOrderRef).toBe("2250");
	expect(result.operation?.assignedMachineName).toBe(seeded.machine_name);
	expect(result.runs.some((run) => run.runId === seeded.runId)).toBeTrue();
});

test("getRunEvidence returns run-level time, telemetry, downtime, and machine evidence", async () => {
	const seeded = await seedEvidenceScenario();

	const result = await getRunEvidence.run({
		input: {
			organizationId: seeded.organization_id,
			productionRunId: seeded.runId,
		},
	});

	expect(result.run?.durationMinutes).toBe(240);
	expect(result.timeLogs).toHaveLength(2);
	expect(result.partEvents).toHaveLength(2);
	expect(result.downtimeEvents).toHaveLength(1);
	expect(result.machineEvents).toHaveLength(1);
	expect(result.facts.timeLogDurationMinutes).toBe(240);
	expect(result.facts.timeLogSpindleMinutes).toBe(105);
	expect(result.facts.reworkPartEventCount).toBe(1);
	expect(result.facts.downtimeOverlapMinutes).toBe(30);
});

test("getTimeWindowContext returns shift, break, holiday, weekly off, and unavailability evidence", async () => {
	const seeded = await seedCapacityFixtures(getDb());
	await seedCapacityHoliday(getDb(), seeded.calendarId);
	await seedMachineUnavailability(getDb(), {
		organizationId: seeded.orgId,
		machineId: seeded.machineId,
		unavailableDate: "2026-07-08",
		reason: "Maintenance",
	});

	const result = await getTimeWindowContext.run({
		input: {
			organizationId: seeded.orgId,
			machineId: seeded.machineId,
			startTime: "2026-07-08T08:00:00Z",
			endTime: "2026-07-08T18:00:00Z",
		},
	});

	expect(result.facts.shiftOverlapMinutes).toBe(600);
	expect(result.facts.breakOverlapMinutes).toBe(30);
	expect(result.facts.holidayCount).toBe(1);
	expect(result.facts.machineUnavailabilityCount).toBe(1);
});

test("getPartOperationHistory returns comparable run evidence for a part operation", async () => {
	const seeded = await seedEvidenceScenario();

	const result = await getPartOperationHistory.run({
		input: {
			organizationId: seeded.organization_id,
			partNo: "FLANGE-02",
			operationNumber: 30,
			limit: 5,
		},
	});

	const seededRun = result.runs.find((run) => run.runId === seeded.runId);
	expect(seededRun?.machineName).toBe(seeded.machine_name);
	expect(seededRun?.timeLogQuantity).toBe(2);
	expect(seededRun?.partEventCount).toBe(2);
	expect(seededRun?.reworkPartEventCount).toBe(1);
	expect(seededRun?.avgCycleTimeSeconds).toBe(300);
});
