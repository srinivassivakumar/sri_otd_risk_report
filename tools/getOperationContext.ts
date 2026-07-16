import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { toIso } from "./evidenceUtils.js";

export const getOperationContext = defineTool({
	name: "getOperationContext",
	description:
		"Returns plan and run context for one scheduled operation. This is an evidence seed tool: it identifies the planned operation, assigned machine, target, estimates, and related production runs without assigning a diagnosis.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.optional(v.number()),
		workOrderRef: v.optional(v.string()),
		partNo: v.optional(v.string()),
		operationNumber: v.optional(v.number()),
	}),
	output: v.object({
		operation: v.nullable(
			v.object({
				scheduledOperationId: v.number(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationNumber: v.number(),
				operationName: v.string(),
				status: v.string(),
				rework: v.boolean(),
				targetQuantity: v.number(),
				plannedStartDate: v.string(),
				plannedFinishDate: v.string(),
				estimatedCycleTimeMinutes: v.number(),
				estimatedSetupTimeMinutes: v.number(),
				assignedMachineId: v.nullable(v.number()),
				assignedMachineName: v.nullable(v.string()),
			}),
		),
		runs: v.array(
			v.object({
				runId: v.number(),
				status: v.string(),
				operatorId: v.string(),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				quantityProduced: v.number(),
				actualDowntimeMinutes: v.number(),
				totalDowntimeMinutes: v.number(),
			}),
		),
	}),
	async run({ input }) {
		const db = getDb();

		let operationRows;
		if (input.scheduledOperationId !== undefined) {
			operationRows = await db`
				SELECT
					so.id,
					so.work_order_ref,
					so.part_no,
					so.operation_number,
					so.operation_name,
					so.status,
					so.rework,
					so.target_quantity,
					so.planned_start_date,
					so.planned_finish_date,
					so.estimated_cycle_time_minutes,
					so.estimated_setup_time_minutes,
					so.assigned_machine_id,
					m.name AS assigned_machine_name
				FROM scheduled_operations so
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.id = ${input.scheduledOperationId}
				LIMIT 1
			`;
		} else if (
			input.workOrderRef !== undefined &&
			input.partNo !== undefined &&
			input.operationNumber !== undefined
		) {
			operationRows = await db`
				SELECT
					so.id,
					so.work_order_ref,
					so.part_no,
					so.operation_number,
					so.operation_name,
					so.status,
					so.rework,
					so.target_quantity,
					so.planned_start_date,
					so.planned_finish_date,
					so.estimated_cycle_time_minutes,
					so.estimated_setup_time_minutes,
					so.assigned_machine_id,
					m.name AS assigned_machine_name
				FROM scheduled_operations so
				LEFT JOIN machines m
					ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.work_order_ref = ${input.workOrderRef}
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
				LIMIT 1
			`;
		} else {
			throw new Error(
				"Provide either scheduledOperationId or workOrderRef + partNo + operationNumber",
			);
		}

		const row = operationRows[0];
		if (!row) {
			return { operation: null, runs: [] };
		}

		const runs = await db`
			SELECT
				id,
				status,
				operator_id,
				actual_start_time,
				actual_end_time,
				quantity_produced,
				actual_downtime_minutes,
				total_downtime_minutes
			FROM production_runs
			WHERE organization_id = ${input.organizationId}
				AND scheduled_operation_id = ${row.id}
			ORDER BY actual_start_time, id
		`;

		return {
			operation: {
				scheduledOperationId: row.id,
				workOrderRef: row.work_order_ref,
				partNo: row.part_no,
				operationNumber: row.operation_number,
				operationName: row.operation_name,
				status: row.status,
				rework: row.rework,
				targetQuantity: row.target_quantity,
				plannedStartDate: toIso(row.planned_start_date) ?? "",
				plannedFinishDate: toIso(row.planned_finish_date) ?? "",
				estimatedCycleTimeMinutes: row.estimated_cycle_time_minutes,
				estimatedSetupTimeMinutes: row.estimated_setup_time_minutes,
				assignedMachineId: row.assigned_machine_id,
				assignedMachineName: row.assigned_machine_name,
			},
			runs: runs.map((run: any) => ({
				runId: run.id,
				status: run.status,
				operatorId: run.operator_id,
				startedAt: toIso(run.actual_start_time) ?? "",
				endedAt: toIso(run.actual_end_time),
				quantityProduced: run.quantity_produced,
				actualDowntimeMinutes: run.actual_downtime_minutes,
				totalDowntimeMinutes: run.total_downtime_minutes,
			})),
		};
	},
});
