import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

const CYCLE_TIME_SAMPLE_SIZE = 20;

export const getOperationProgress = defineTool({
	name: "getOperationProgress",
	description:
		"Returns production progress for a scheduled operation: quantity produced, downtime, actual start time, and average cycle time from recent part events.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
	}),
	output: v.object({
		quantityProduced: v.number(),
		actualDowntimeMinutes: v.number(),
		actualStartTime: v.nullable(v.string()),
		avgCycleTimeSeconds: v.nullable(v.number()),
	}),
	async run({ input }) {
		const db = getDb();

		const [prodRow] = await db`
			SELECT
				COALESCE(SUM(quantity_produced), 0)::int AS quantity_produced,
				COALESCE(SUM(actual_downtime_minutes), 0)::int AS actual_downtime_minutes,
				MIN(actual_start_time) AS actual_start_time
			FROM production_runs
			WHERE organization_id = ${input.organizationId}
				AND scheduled_operation_id = ${input.scheduledOperationId}
		`;

		const quantityProduced = prodRow?.quantity_produced ?? 0;
		const actualDowntimeMinutes = prodRow?.actual_downtime_minutes ?? 0;
		const actualStartTime = prodRow?.actual_start_time?.toISOString() ?? null;

		let avgCycleTimeSeconds: number | null = null;

		const [opRow] = await db`
			SELECT o.slug AS org_slug, m.name AS machine_name
			FROM scheduled_operations so
			JOIN organizations o ON so.organization_id = o.id
			LEFT JOIN machines m ON so.assigned_machine_id = m.id
			WHERE so.id = ${input.scheduledOperationId}
				AND so.organization_id = ${input.organizationId}
		`;

		if (opRow?.machine_name != null) {
			const [cycleRow] = await db`
				SELECT AVG(cycle_time) AS avg_cycle_time
				FROM (
					SELECT pe.cycle_time
					FROM part_events pe
					WHERE pe.scheduled_operation_id = ${input.scheduledOperationId}
						AND pe.organization_id = ${opRow.org_slug}
						AND pe.machine_id = ${opRow.machine_name}
						AND pe.classification = 'STANDARD'
						AND pe.cycle_time IS NOT NULL
						AND pe.cycle_time > 0
					ORDER BY pe.sample_time DESC
					LIMIT ${CYCLE_TIME_SAMPLE_SIZE}
				) recent
			`;

			avgCycleTimeSeconds = cycleRow?.avg_cycle_time ?? null;
		}

		return {
			quantityProduced,
			actualDowntimeMinutes,
			actualStartTime,
			avgCycleTimeSeconds,
		};
	},
});
