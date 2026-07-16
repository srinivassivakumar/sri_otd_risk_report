import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

const HISTORY_RUN_COUNT = 10;

export const runCycleProfile = defineTool({
	name: "runCycleProfile",
	description:
		"Returns raw cycle-time data from up to the 10 most recent completed STANDARD runs for the same organization, part, operation number, and exact target quantity across all machines. Use this data to analyze how cycle times evolve during a production run — whether they slow down, speed up, drift, or stay flat. Does not perform any computation or detection.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
		expectedPartNo: v.optional(v.string()),
	}),
	output: v.object({
		target: v.nullable(
			v.object({
				scheduledOperationId: v.number(),
				partNo: v.string(),
				operationNumber: v.number(),
				operationName: v.string(),
				targetQuantity: v.number(),
				estimatedCycleTimeMinutes: v.number(),
				assignedMachineId: v.nullable(v.number()),
				assignedMachineName: v.nullable(v.string()),
			}),
		),
		history: v.object({
			requestedRuns: v.number(),
			matchingRunsFound: v.number(),
			runs: v.array(
				v.object({
					runId: v.number(),
					startedAt: v.string(),
					endedAt: v.string(),
					machineName: v.string(),
					cycleTimesSec: v.array(v.number()),
				}),
			),
		}),
	}),
	async run({ input }) {
		const db = getDb();

		const emptyTarget = () => null;

		const emptyResult = () => ({
			target: emptyTarget(),
			history: {
				requestedRuns: HISTORY_RUN_COUNT,
				matchingRunsFound: 0,
				runs: [] as {
				runId: number;
				startedAt: string;
				endedAt: string;
				machineName: string;
				cycleTimesSec: number[];
			}[],
			},
		});

		const [target] = await db`
			SELECT
				so.id,
				so.part_no,
				so.operation_number,
				so.operation_name,
				so.target_quantity,
				so.estimated_cycle_time_minutes,
				so.assigned_machine_id,
				m.name AS assigned_machine_name,
				so.rework
			FROM scheduled_operations so
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE so.id = ${input.scheduledOperationId}
				AND so.organization_id = ${input.organizationId}
		`;

		if (!target) return emptyResult();

		if (input.expectedPartNo !== undefined && input.expectedPartNo !== target.part_no) {
			return emptyResult();
		}

		if (target.rework) {
			return emptyResult();
		}

		const targetResult = {
			scheduledOperationId: target.id,
			partNo: target.part_no,
			operationNumber: target.operation_number,
			operationName: target.operation_name,
			targetQuantity: target.target_quantity,
			estimatedCycleTimeMinutes: target.estimated_cycle_time_minutes,
			assignedMachineId: target.assigned_machine_id,
			assignedMachineName: target.assigned_machine_name,
		};

		const historyRows = await db`
			SELECT
				pr.id AS production_run_id,
				pr.actual_start_time,
				pr.actual_end_time,
				m.name AS assigned_machine_name
			FROM production_runs pr
			JOIN scheduled_operations so
				ON so.id = pr.scheduled_operation_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE so.organization_id = ${input.organizationId}
				AND so.part_no = ${target.part_no}
				AND so.operation_number = ${target.operation_number}
				AND so.target_quantity = ${target.target_quantity}
				AND so.rework = false
				AND pr.status = 'completed'
				AND pr.actual_end_time IS NOT NULL
			ORDER BY pr.actual_end_time DESC
			LIMIT ${HISTORY_RUN_COUNT}
		`;

		if (historyRows.length === 0) {
			return {
				target: targetResult,
				history: {
					requestedRuns: HISTORY_RUN_COUNT,
					matchingRunsFound: 0,
					runs: [],
				},
			};
		}

		const runIds = historyRows.map((row: any) => row.production_run_id);

		const partEvents = await db`
			SELECT
				pe.production_run_id,
				pe.sample_time,
				pe.part_count,
				pe.cycle_time
			FROM part_events pe
			WHERE pe.production_run_id IN ${db(runIds)}
				AND pe.classification = 'STANDARD'
				AND pe.cycle_time IS NOT NULL
				AND pe.cycle_time > 0
			ORDER BY pe.production_run_id, pe.sample_time, pe.part_count
		`;

		const eventsByRun = new Map<number, any[]>();
		for (const event of partEvents) {
			const events = eventsByRun.get(event.production_run_id) ?? [];
			events.push(event);
			eventsByRun.set(event.production_run_id, events);
		}

		const runs: {
			runId: number;
			startedAt: string;
			endedAt: string;
			machineName: string;
			cycleTimesSec: number[];
		}[] = [];

		for (const row of historyRows) {
			const rawEvents = eventsByRun.get(row.production_run_id) ?? [];
			if (rawEvents.length === 0) continue;

			// Keep the first positive-cycle sample for each part_count.
			const uniqueByPartCount = new Map<string, any>();
			for (const event of rawEvents) {
				const key = String(event.part_count);
				if (!uniqueByPartCount.has(key)) uniqueByPartCount.set(key, event);
			}

			const events = [...uniqueByPartCount.values()].sort(
				(a: any, b: any) =>
					new Date(a.sample_time).getTime() - new Date(b.sample_time).getTime(),
			);

			const cycleTimesSec = events.map((event: any) => Number(event.cycle_time));

			runs.push({
				runId: row.production_run_id,
				startedAt: row.actual_start_time instanceof Date
					? row.actual_start_time.toISOString()
					: new Date(row.actual_start_time).toISOString(),
				endedAt: row.actual_end_time instanceof Date
					? row.actual_end_time.toISOString()
					: new Date(row.actual_end_time).toISOString(),
				machineName: row.assigned_machine_name ?? "Unassigned",
				cycleTimesSec,
			});
		}

		return {
			target: targetResult,
			history: {
				requestedRuns: HISTORY_RUN_COUNT,
				matchingRunsFound: historyRows.length,
				runs,
			},
		};
	},
});
