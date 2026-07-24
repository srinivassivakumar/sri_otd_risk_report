import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export interface DowntimeCauseSignal {
	label: string;
	lostHours: number;
	observedOverlapHours: number;
	eventCount: number;
	source: "downtime_events" | "production_time_logs" | "machine_events";
	proofStrength: "recorded" | "indicator";
	evidenceLevel: "proven" | "inferred" | "correlated";
	confidence: "high" | "moderate" | "low";
	attributionMethod:
		| "direct production-run link"
		| "unique machine/time overlap"
		| "ambiguous overlap";
	candidateRunCount: number;
	unsupportedConclusion?: string;
	limitationReason?: string;
	missingRelationships: string[];
	sourceRecords: string[];
}

interface DowntimeRow {
	reason: string | null;
	category: string | null;
	event_count: number;
	lost_hours: number;
	observed_overlap_hours: number;
	ids: number[];
	candidate_run_count: number;
	attribution_method: DowntimeCauseSignal["attributionMethod"];
}

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

export const getDowntimeCauseSignals = defineTool({
	name: "getDowntimeCauseSignals",
	description:
		"Attributes downtime to an operation using a direct production-run link first, a unique machine/time overlap second, and otherwise returns only a low-confidence correlated signal.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
		machineId: v.number(),
	}),
	output: v.any(),
	async run({ input }) {
		const rows = (await getDb()`
			WITH target_runs AS (
				SELECT
					pr.id,
					pr.actual_start_time AS run_start,
					COALESCE(pr.actual_end_time, NOW()) AS run_end
				FROM production_runs pr
				WHERE pr.organization_id = ${input.organizationId}
					AND pr.scheduled_operation_id = ${input.scheduledOperationId}
			),
			direct_events AS (
				SELECT
					de.id,
					dr.reason,
					dr.category,
					GREATEST(
						0,
						EXTRACT(EPOCH FROM (
							LEAST(COALESCE(de.end_time, NOW()), tr.run_end)
							- GREATEST(de.start_time, tr.run_start)
						)) / 3600
					) AS overlap_hours,
					1::int AS candidate_run_count,
					'direct production-run link'::text AS attribution_method
				FROM downtime_events de
				JOIN target_runs tr ON tr.id = de.production_run_id
				LEFT JOIN downtime_reasons dr ON dr.id = de.reason_id
				WHERE de.organization_id = ${input.organizationId}
					AND de.machine_id = ${input.machineId}
			),
			unlinked_candidates AS (
				SELECT
					de.id,
					dr.reason,
					dr.category,
					de.start_time,
					COALESCE(de.end_time, NOW()) AS event_end,
					COUNT(DISTINCT all_pr.id)::int AS candidate_run_count,
					MAX(
						CASE WHEN target_pr.id IS NOT NULL THEN
							GREATEST(
								0,
								EXTRACT(EPOCH FROM (
									LEAST(COALESCE(de.end_time, NOW()), COALESCE(target_pr.actual_end_time, NOW()))
									- GREATEST(de.start_time, target_pr.actual_start_time)
								)) / 3600
							)
						ELSE 0 END
					) AS target_overlap_hours
				FROM downtime_events de
				LEFT JOIN downtime_reasons dr ON dr.id = de.reason_id
				JOIN scheduled_operations all_so
					ON all_so.organization_id = de.organization_id
					AND all_so.assigned_machine_id = de.machine_id
				JOIN production_runs all_pr
					ON all_pr.organization_id = de.organization_id
					AND all_pr.scheduled_operation_id = all_so.id
					AND de.start_time < COALESCE(all_pr.actual_end_time, NOW())
					AND COALESCE(de.end_time, NOW()) > all_pr.actual_start_time
				LEFT JOIN production_runs target_pr
					ON target_pr.id = all_pr.id
					AND target_pr.scheduled_operation_id = ${input.scheduledOperationId}
				WHERE de.organization_id = ${input.organizationId}
					AND de.machine_id = ${input.machineId}
					AND de.production_run_id IS NULL
				GROUP BY de.id, dr.reason, dr.category, de.start_time, de.end_time
				HAVING MAX(CASE WHEN target_pr.id IS NOT NULL THEN 1 ELSE 0 END) = 1
			),
			all_attributions AS (
				SELECT
					id,
					reason,
					category,
					overlap_hours,
					overlap_hours AS observed_overlap_hours,
					candidate_run_count,
					attribution_method
				FROM direct_events
				UNION ALL
				SELECT
					id,
					reason,
					category,
					CASE WHEN candidate_run_count = 1 THEN target_overlap_hours ELSE 0 END,
					target_overlap_hours,
					candidate_run_count,
					CASE
						WHEN candidate_run_count = 1 THEN 'unique machine/time overlap'
						ELSE 'ambiguous overlap'
					END
				FROM unlinked_candidates
			)
			SELECT
				reason,
				category,
				COUNT(id)::int AS event_count,
				COALESCE(SUM(overlap_hours), 0)::float AS lost_hours,
				COALESCE(SUM(observed_overlap_hours), 0)::float AS observed_overlap_hours,
				ARRAY_AGG(id) AS ids,
				MAX(candidate_run_count)::int AS candidate_run_count,
				attribution_method
			FROM all_attributions
			WHERE observed_overlap_hours > 0
			GROUP BY reason, category, attribution_method
			ORDER BY lost_hours DESC, observed_overlap_hours DESC
			LIMIT 10
		`) as unknown as DowntimeRow[];

		const signals: DowntimeCauseSignal[] = rows.map((row) => {
			const direct = row.attribution_method === "direct production-run link";
			const unique = row.attribution_method === "unique machine/time overlap";
			const label = row.reason ?? row.category ?? "unclassified downtime";
			return {
				label,
				lostHours: roundToTwoDecimals(row.lost_hours),
				observedOverlapHours: roundToTwoDecimals(row.observed_overlap_hours),
				eventCount: row.event_count,
				source: "downtime_events",
				proofStrength: direct ? "recorded" : "indicator",
				evidenceLevel: direct ? "proven" : unique ? "inferred" : "correlated",
				confidence: direct ? "high" : unique ? "moderate" : "low",
				attributionMethod: row.attribution_method,
				candidateRunCount: row.candidate_run_count,
				...(direct || unique
					? {}
					: {
							unsupportedConclusion: `The downtime belongs to Operation ${input.scheduledOperationId}.`,
							limitationReason:
								"The downtime event is not linked to a production run and multiple production runs overlap on the machine.",
						}),
				missingRelationships: direct ? [] : ["downtime event to production run"],
				sourceRecords: row.ids.map((id) => `downtime_events.id=${id}`),
			};
		});

		return { signals };
	},
});
