import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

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
		const rows = await db`
			SELECT operation_name, operation_number, status
			FROM scheduled_operations
			WHERE work_order_ref = ${input.workOrderRef}
				AND organization_id = ${input.organizationId}
				AND operation_number < ${input.operationNumber}
				AND status != 'completed'
			ORDER BY operation_number
			LIMIT 1
		`;

		const blockingOperation = rows[0];
		if (!blockingOperation) {
			return { isBlocked: false, blockingOperation: null };
		}

		return {
			isBlocked: true,
			blockingOperation: {
				operation_name: blockingOperation.operation_name,
				operation_number: blockingOperation.operation_number,
				status: blockingOperation.status,
			},
		};
	},
});
