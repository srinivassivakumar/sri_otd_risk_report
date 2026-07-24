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
		const rows = (await db`
			SELECT id, operation_name, operation_number, status, NULL::text AS machine_name
			FROM scheduled_operations
			WHERE work_order_ref = ${input.workOrderRef}
				AND organization_id = ${input.organizationId}
			ORDER BY operation_number
		`) as unknown as Array<{
			id: number;
			operation_name: string;
			operation_number: number;
			status: string;
			machine_name: string | null;
		}>;

		const routing = buildRoutingContext(
			rows.map(
				(row): RoutingOperation => ({
					scheduledOperationId: row.id,
					operationName: row.operation_name,
					operationNumber: row.operation_number,
					status: row.status,
					machineName: row.machine_name,
				}),
			),
			input.operationNumber,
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
