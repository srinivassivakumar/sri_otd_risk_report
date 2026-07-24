import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import {
	type OperationPlanValidation,
	validateOperationPlanValueInput,
} from "./validateOperationPlanValues.js";

interface OpRow {
	id: number;
	work_order_ref: string;
	part_no: string;
	operation_name: string;
	operation_number: number;
	target_quantity: number;
	planned_start_date: string;
	planned_finish_date: string;
	estimated_cycle_time_minutes: number;
	estimated_setup_time_minutes: number;
	assigned_machine_id: number | null;
	machine_name: string | null;
	status: string;
	rework: boolean;
	nc_program_name: string | null;
	snapshot_time: string | Date;
}

export const getOpenOperations = defineTool({
	name: "getOpenOperations",
	description:
		"Returns the list of operations that are still 'in play' for an organization. Includes operations with status 'scheduled' or 'released', and any operation that has a non-completed (active/paused) production run. Never returns operations with status 'cancelled' or 'completed'.",
	input: v.object({
		organizationId: v.number(),
	}),
	output: v.object({
		count: v.number(),
		operations: v.array(
			v.object({
				id: v.number(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationName: v.string(),
				operationNumber: v.number(),
				targetQuantity: v.number(),
				plannedStartDate: v.string(),
				plannedFinishDate: v.string(),
				estimatedCycleTimeMinutes: v.number(),
				estimatedSetupTimeMinutes: v.number(),
				assignedMachineId: v.nullable(v.number()),
				machineName: v.nullable(v.string()),
				status: v.string(),
				rework: v.boolean(),
				ncProgramName: v.nullable(v.string()),
				databaseStatus: v.string(),
				sourceRecord: v.string(),
				snapshotTime: v.string(),
				planValidation: v.any(),
			}),
		),
	}),
	async run({ input }) {
		const sql = getDb();

		const rows = (await sql`
      SELECT
        so.id,
        so.work_order_ref,
        so.part_no,
        so.operation_name,
        so.operation_number,
        so.target_quantity,
        so.planned_start_date,
        so.planned_finish_date,
        so.estimated_cycle_time_minutes,
        so.estimated_setup_time_minutes,
        so.assigned_machine_id,
        m.name AS machine_name,
        so.status,
        so.rework,
        so.nc_program_name,
        transaction_timestamp() AS snapshot_time
      FROM scheduled_operations so
      LEFT JOIN machines m
        ON m.id = so.assigned_machine_id
        AND m.organization_id = so.organization_id
      WHERE so.organization_id = ${input.organizationId}
        AND so.status NOT IN ('cancelled', 'completed')
        AND (
          so.status IN ('scheduled', 'released')
          OR EXISTS (
            SELECT 1
            FROM production_runs pr
            WHERE pr.scheduled_operation_id = so.id
              AND pr.organization_id = so.organization_id
              AND pr.status IN ('active', 'paused')
          )
        )
      ORDER BY so.planned_finish_date ASC
    `) as unknown as OpRow[];

		const operations = rows.map((r) => {
			const plannedStartDate = new Date(r.planned_start_date).toISOString();
			const plannedFinishDate = new Date(r.planned_finish_date).toISOString();
			const planValidation: OperationPlanValidation = validateOperationPlanValueInput({
				scheduledOperationId: r.id,
				targetQuantity: r.target_quantity,
				plannedStartDate,
				plannedFinishDate,
				estimatedCycleTimeMinutes: r.estimated_cycle_time_minutes,
				estimatedSetupTimeMinutes: r.estimated_setup_time_minutes,
				assignedMachineId: r.assigned_machine_id,
			});
			return {
				id: r.id,
				workOrderRef: r.work_order_ref,
				partNo: r.part_no,
				operationName: r.operation_name,
				operationNumber: r.operation_number,
				targetQuantity: r.target_quantity,
				plannedStartDate,
				plannedFinishDate,
				estimatedCycleTimeMinutes: r.estimated_cycle_time_minutes,
				estimatedSetupTimeMinutes: r.estimated_setup_time_minutes,
				assignedMachineId: r.assigned_machine_id,
				machineName: r.machine_name,
				status: r.status,
				rework: r.rework,
				ncProgramName: r.nc_program_name,
				databaseStatus: r.status,
				sourceRecord: `scheduled_operations.id=${r.id}`,
				snapshotTime: new Date(r.snapshot_time).toISOString(),
				planValidation,
			};
		});

		return { count: operations.length, operations };
	},
});
