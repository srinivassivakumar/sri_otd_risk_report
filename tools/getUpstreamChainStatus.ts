import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { buildRoutingContext, type RoutingOperation } from "./getRoutingContext.js";

export const getUpstreamChainStatus = defineTool({
	name: "getUpstreamChainStatus",
	description:
		"Checks whether any upstream operations in the same work order are incomplete, which would block this operation from progressing.",
	input: v.object({
		organizationId: v.number(),
		workOrderRef: v.string(),
		operationNumber: v.number(),
	}),
	output: v.object({
		isBlocked: v.boolean(),
		blockingOperation: v.nullable(
			v.object({
				operation_name: v.string(),
				operation_number: v.number(),
				status: v.string(),
			}),
		),
	}),
	async run({ input }) {
		const db = getDb();
		const [rows, [snapshot]] = await Promise.all([
			db`
			SELECT
				so.id,
				so.operation_name,
				so.operation_number,
				so.status,
				so.planned_start_date,
				so.planned_finish_date,
				MIN(pr.actual_start_time) AS actual_start_time,
				COALESCE(SUM(pr.quantity_produced), 0)::int AS quantity_produced,
				NULL::text AS machine_name
			FROM scheduled_operations so
			LEFT JOIN production_runs pr
				ON pr.scheduled_operation_id = so.id
				AND pr.organization_id = so.organization_id
			WHERE so.work_order_ref = ${input.workOrderRef}
				AND so.organization_id = ${input.organizationId}
			GROUP BY
				so.id,
				so.operation_name,
				so.operation_number,
				so.status,
				so.planned_start_date,
				so.planned_finish_date
			ORDER BY so.operation_number
		`,
			db`SELECT transaction_timestamp() AS snapshot_time`,
		]);
		const typedRows = rows as unknown as Array<{
			id: number;
			operation_name: string;
			operation_number: number;
			status: string;
			planned_start_date: string | Date;
			planned_finish_date: string | Date;
			actual_start_time: string | Date | null;
			quantity_produced: number;
			machine_name: string | null;
		}>;

		const routing = buildRoutingContext(
			typedRows.map(
				(row): RoutingOperation => ({
					scheduledOperationId: row.id,
					operationName: row.operation_name,
					operationNumber: row.operation_number,
					status: row.status,
					machineName: row.machine_name,
					plannedStartDate: new Date(row.planned_start_date).toISOString(),
					plannedFinishDate: new Date(row.planned_finish_date).toISOString(),
					actualStartTime:
						row.actual_start_time === null ? null : new Date(row.actual_start_time).toISOString(),
					quantityProduced: Number(row.quantity_produced),
				}),
			),
			input.operationNumber,
			new Date(String(snapshot?.snapshot_time ?? new Date().toISOString())),
		);

		const blockingOperation = routing.blockingUpstreamOperations[0];
		if (!blockingOperation) {
			return { isBlocked: false, blockingOperation: null };
		}

		return {
			isBlocked: true,
			blockingOperation: {
				operation_name: blockingOperation.operationName,
				operation_number: blockingOperation.operationNumber,
				status: blockingOperation.status,
			},
		};
	},
});
