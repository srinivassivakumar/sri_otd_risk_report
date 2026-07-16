import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { minutesBetween, roundToTwoDecimals, toIso } from "./evidenceUtils.js";

export const getPartOperationHistory = defineTool({
	name: "getPartOperationHistory",
	description:
		"Returns historical plan/run/part-event evidence for a part and operation number. Use it to compare whether an issue recurs across runs, machines, or operators. It returns factual history and summary counts, not recommendations.",
	input: v.object({
		organizationId: v.number(),
		partNo: v.string(),
		operationNumber: v.number(),
		targetQuantity: v.optional(v.number()),
		machineId: v.optional(v.number()),
		limit: v.optional(v.number()),
	}),
	output: v.object({
		query: v.object({
			partNo: v.string(),
			operationNumber: v.number(),
			targetQuantity: v.nullable(v.number()),
			machineId: v.nullable(v.number()),
			limit: v.number(),
		}),
		runs: v.array(
			v.object({
				scheduledOperationId: v.number(),
				runId: v.number(),
				workOrderRef: v.string(),
				operationName: v.string(),
				targetQuantity: v.number(),
				estimatedCycleTimeMinutes: v.number(),
				machineId: v.nullable(v.number()),
				machineName: v.nullable(v.string()),
				operatorId: v.string(),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				durationMinutes: v.nullable(v.number()),
				quantityProduced: v.number(),
				timeLogQuantity: v.number(),
				timeLogDurationMinutes: v.number(),
				timeLogSpindleMinutes: v.number(),
				partEventCount: v.number(),
				standardPartEventCount: v.number(),
				reworkPartEventCount: v.number(),
				avgCycleTimeSeconds: v.nullable(v.number()),
			}),
		),
	}),
	async run({ input }) {
		const db = getDb();
		const limit = Math.max(1, Math.min(input.limit ?? 10, 50));

		let runRows;
		if (input.targetQuantity !== undefined && input.machineId !== undefined) {
			runRows = await db`
				SELECT
					so.id AS scheduled_operation_id,
					so.work_order_ref,
					so.operation_name,
					so.target_quantity,
					so.estimated_cycle_time_minutes,
					so.assigned_machine_id,
					m.name AS machine_name,
					o.slug AS organization_slug,
					pr.id AS run_id,
					pr.operator_id,
					pr.actual_start_time,
					pr.actual_end_time,
					pr.quantity_produced
				FROM production_runs pr
				JOIN scheduled_operations so
					ON so.id = pr.scheduled_operation_id
				JOIN organizations o
					ON o.id = so.organization_id
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
					AND so.target_quantity = ${input.targetQuantity}
					AND so.assigned_machine_id = ${input.machineId}
				ORDER BY pr.actual_start_time DESC, pr.id DESC
				LIMIT ${limit}
			`;
		} else if (input.targetQuantity !== undefined) {
			runRows = await db`
				SELECT
					so.id AS scheduled_operation_id,
					so.work_order_ref,
					so.operation_name,
					so.target_quantity,
					so.estimated_cycle_time_minutes,
					so.assigned_machine_id,
					m.name AS machine_name,
					o.slug AS organization_slug,
					pr.id AS run_id,
					pr.operator_id,
					pr.actual_start_time,
					pr.actual_end_time,
					pr.quantity_produced
				FROM production_runs pr
				JOIN scheduled_operations so
					ON so.id = pr.scheduled_operation_id
				JOIN organizations o
					ON o.id = so.organization_id
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
					AND so.target_quantity = ${input.targetQuantity}
				ORDER BY pr.actual_start_time DESC, pr.id DESC
				LIMIT ${limit}
			`;
		} else if (input.machineId !== undefined) {
			runRows = await db`
				SELECT
					so.id AS scheduled_operation_id,
					so.work_order_ref,
					so.operation_name,
					so.target_quantity,
					so.estimated_cycle_time_minutes,
					so.assigned_machine_id,
					m.name AS machine_name,
					o.slug AS organization_slug,
					pr.id AS run_id,
					pr.operator_id,
					pr.actual_start_time,
					pr.actual_end_time,
					pr.quantity_produced
				FROM production_runs pr
				JOIN scheduled_operations so
					ON so.id = pr.scheduled_operation_id
				JOIN organizations o
					ON o.id = so.organization_id
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
					AND so.assigned_machine_id = ${input.machineId}
				ORDER BY pr.actual_start_time DESC, pr.id DESC
				LIMIT ${limit}
			`;
		} else {
			runRows = await db`
				SELECT
					so.id AS scheduled_operation_id,
					so.work_order_ref,
					so.operation_name,
					so.target_quantity,
					so.estimated_cycle_time_minutes,
					so.assigned_machine_id,
					m.name AS machine_name,
					o.slug AS organization_slug,
					pr.id AS run_id,
					pr.operator_id,
					pr.actual_start_time,
					pr.actual_end_time,
					pr.quantity_produced
				FROM production_runs pr
				JOIN scheduled_operations so
					ON so.id = pr.scheduled_operation_id
				JOIN organizations o
					ON o.id = so.organization_id
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
				ORDER BY pr.actual_start_time DESC, pr.id DESC
				LIMIT ${limit}
			`;
		}

		if (runRows.length === 0) {
			return {
				query: {
					partNo: input.partNo,
					operationNumber: input.operationNumber,
					targetQuantity: input.targetQuantity ?? null,
					machineId: input.machineId ?? null,
					limit,
				},
				runs: [],
			};
		}

		const runIds = runRows.map((row: any) => row.run_id);
		const [timeLogRows, partEventRows] = await Promise.all([
			db`
				SELECT
					production_run_id,
					COALESCE(SUM(quantity_in_session), 0)::int AS time_log_quantity,
					COALESCE(SUM(duration_minutes), 0)::int AS time_log_duration_minutes,
					COALESCE(SUM(spindle_time_minutes), 0)::int AS time_log_spindle_minutes
				FROM production_time_logs
				WHERE organization_id = ${input.organizationId}
					AND production_run_id IN ${db(runIds)}
				GROUP BY production_run_id
			`,
			db`
				SELECT
					production_run_id,
					COUNT(*)::int AS part_event_count,
					COUNT(*) FILTER (WHERE classification = 'STANDARD')::int AS standard_part_event_count,
					COUNT(*) FILTER (WHERE classification = 'REWORK')::int AS rework_part_event_count,
					AVG(cycle_time) FILTER (
						WHERE classification = 'STANDARD'
							AND cycle_time IS NOT NULL
							AND cycle_time > 0
					) AS avg_cycle_time_seconds
				FROM part_events
				WHERE production_run_id IN ${db(runIds)}
				GROUP BY production_run_id
			`,
		]);

		const timeLogsByRun = new Map(timeLogRows.map((row: any) => [row.production_run_id, row]));
		const partEventsByRun = new Map(partEventRows.map((row: any) => [row.production_run_id, row]));

		return {
			query: {
				partNo: input.partNo,
				operationNumber: input.operationNumber,
				targetQuantity: input.targetQuantity ?? null,
				machineId: input.machineId ?? null,
				limit,
			},
			runs: runRows.map((row: any) => {
				const timeLog = timeLogsByRun.get(row.run_id) as any;
				const partEvent = partEventsByRun.get(row.run_id) as any;
				return {
					scheduledOperationId: row.scheduled_operation_id,
					runId: row.run_id,
					workOrderRef: row.work_order_ref,
					operationName: row.operation_name,
					targetQuantity: row.target_quantity,
					estimatedCycleTimeMinutes: row.estimated_cycle_time_minutes,
					machineId: row.assigned_machine_id,
					machineName: row.machine_name,
					operatorId: row.operator_id,
					startedAt: toIso(row.actual_start_time) ?? "",
					endedAt: toIso(row.actual_end_time),
					durationMinutes:
						row.actual_end_time == null
							? null
							: roundToTwoDecimals(minutesBetween(row.actual_start_time, row.actual_end_time)),
					quantityProduced: row.quantity_produced,
					timeLogQuantity: timeLog?.time_log_quantity ?? 0,
					timeLogDurationMinutes: timeLog?.time_log_duration_minutes ?? 0,
					timeLogSpindleMinutes: timeLog?.time_log_spindle_minutes ?? 0,
					partEventCount: partEvent?.part_event_count ?? 0,
					standardPartEventCount: partEvent?.standard_part_event_count ?? 0,
					reworkPartEventCount: partEvent?.rework_part_event_count ?? 0,
					avgCycleTimeSeconds:
						partEvent?.avg_cycle_time_seconds == null
							? null
							: Number(partEvent.avg_cycle_time_seconds),
				};
			}),
		};
	},
});
