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
		setupDurationMinutes: v.number(),
		productionDurationMinutes: v.number(),
		reworkDurationMinutes: v.number(),
		spindleTimeMinutes: v.number(),
		cuttingTimeMinutes: v.number(),
		activeRunIds: v.array(v.number()),
		dataQualityIssues: v.array(v.string()),
	}),
	async run({ input }) {
		const db = getDb();

		const [prodRow] = await db`
			SELECT
				COALESCE(SUM(quantity_produced), 0)::int AS quantity_produced,
				COALESCE(SUM(actual_downtime_minutes), 0)::int AS actual_downtime_minutes,
				MIN(actual_start_time) AS actual_start_time,
				COALESCE(ARRAY_AGG(id) FILTER (WHERE status IN ('active', 'paused')), '{}') AS active_run_ids
			FROM production_runs
			WHERE organization_id = ${input.organizationId}
				AND scheduled_operation_id = ${input.scheduledOperationId}
		`;

		const quantityProduced = prodRow?.quantity_produced ?? 0;
		const actualDowntimeMinutes = prodRow?.actual_downtime_minutes ?? 0;
		const actualStartTime = prodRow?.actual_start_time?.toISOString() ?? null;
		const activeRunIds = ((prodRow?.active_run_ids ?? []) as unknown[]).flatMap((value) =>
			typeof value === "number" ? [value] : [],
		);

		const [timeLogRow] = await db`
			SELECT
				COALESCE(SUM(duration_minutes) FILTER (WHERE event_type = 'setup'), 0)::float AS setup_duration_minutes,
				COALESCE(SUM(duration_minutes) FILTER (WHERE event_type = 'production'), 0)::float AS production_duration_minutes,
				COALESCE(SUM(duration_minutes) FILTER (WHERE event_type = 'rework'), 0)::float AS rework_duration_minutes,
				COALESCE(SUM(spindle_time_minutes), 0)::float AS spindle_time_minutes,
				COALESCE(SUM(
					CASE
						WHEN cnc_cutting_start_seconds IS NOT NULL
							AND cnc_cutting_end_seconds IS NOT NULL
							AND cnc_cutting_end_seconds >= cnc_cutting_start_seconds
						THEN (cnc_cutting_end_seconds - cnc_cutting_start_seconds) / 60
						ELSE 0
					END
				), 0)::float AS cutting_time_minutes
			FROM production_time_logs ptl
			JOIN production_runs pr ON pr.id = ptl.production_run_id
			WHERE ptl.organization_id = ${input.organizationId}
				AND pr.scheduled_operation_id = ${input.scheduledOperationId}
		`;
		const setupDurationMinutes = Number(timeLogRow?.setup_duration_minutes ?? 0);
		const productionDurationMinutes = Number(timeLogRow?.production_duration_minutes ?? 0);
		const reworkDurationMinutes = Number(timeLogRow?.rework_duration_minutes ?? 0);
		const spindleTimeMinutes = Number(timeLogRow?.spindle_time_minutes ?? 0);
		const cuttingTimeMinutes = Number(timeLogRow?.cutting_time_minutes ?? 0);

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
					ORDER BY pe.sample_time DESC
					LIMIT ${CYCLE_TIME_SAMPLE_SIZE}
				) recent
			`;

			avgCycleTimeSeconds = cycleRow?.avg_cycle_time ?? null;
		}

		const dataQualityIssues: string[] = [];
		if (quantityProduced === 0) dataQualityIssues.push("no produced quantity recorded");
		if (avgCycleTimeSeconds === null) dataQualityIssues.push("no observed cycle time");
		if (actualStartTime === null) dataQualityIssues.push("no actual start time");

		return {
			quantityProduced,
			actualDowntimeMinutes,
			actualStartTime,
			avgCycleTimeSeconds,
			setupDurationMinutes,
			productionDurationMinutes,
			reworkDurationMinutes,
			spindleTimeMinutes,
			cuttingTimeMinutes,
			activeRunIds,
			dataQualityIssues,
		};
	},
});
