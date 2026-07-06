import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getSql } from "../db";

const operationSchema = v.object({
	id: v.number(),
	work_order_ref: v.string(),
	part_no: v.string(),
	operation_name: v.string(),
	operation_number: v.number(),
	target_quantity: v.number(),
	planned_start_date: v.string(),
	planned_finish_date: v.string(),
	assigned_machine_id: v.nullable(v.number()),
});

export const getOpenOperations = defineTool({
	name: "getOpenOperations",
	description:
		"Returns active/in-play scheduled operations for a given organization. " +
		"Includes operations with status 'scheduled' or 'released', plus operations " +
		"with non-completed production runs. Excludes 'cancelled' and 'completed' operations.",
	input: v.object({
		organizationId: v.number(),
	}),
	output: v.array(operationSchema),
	async run({ input }) {
		const sql = getSql();

		const rows = await sql`
      SELECT so.id,
             so.work_order_ref,
             so.part_no,
             so.operation_name,
             so.operation_number,
             so.target_quantity,
             so.planned_start_date,
             so.planned_finish_date,
             so.assigned_machine_id
      FROM public.scheduled_operations so
      WHERE so.organization_id = ${input.organizationId}
        AND so.status NOT IN ('cancelled', 'completed')
        AND (
          so.status IN ('scheduled', 'released')
          OR EXISTS (
            SELECT 1
            FROM public.production_runs pr
            WHERE pr.scheduled_operation_id = so.id
              AND pr.status != 'completed'
          )
        )
    `;

		return rows.map((row: Record<string, unknown>) => ({
			...row,
			planned_start_date:
				row.planned_start_date instanceof Date
					? (row.planned_start_date as Date).toISOString()
					: String(row.planned_start_date),
			planned_finish_date:
				row.planned_finish_date instanceof Date
					? (row.planned_finish_date as Date).toISOString()
					: String(row.planned_finish_date),
		}));
	},
});
