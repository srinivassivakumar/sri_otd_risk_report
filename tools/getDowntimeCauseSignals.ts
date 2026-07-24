import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export interface DowntimeCauseSignal {
	label: string;
	lostHours: number;
	observedOverlapHours: number;
	eventCount: number;
	source: "downtime_events" | "production_time_logs" | "machine_events";
	captureSource: "manual" | "auto" | "unknown";
	truthTier: 1 | 2 | 3 | 4;
	truthLabel:
		| "direct manual run evidence"
		| "direct automatic stopped-state evidence"
		| "unique machine/time attribution"
		| "ambiguous machine/time correlation";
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

export interface DowntimeQualityExclusion {
	eventCount: number;
	eventIds: number[];
	reason: "multi-shift, invalid, or stale unclosed duration";
	truthTier: 5;
}

export interface DowntimeEvidenceResult {
	signals: DowntimeCauseSignal[];
	excludedEvents: DowntimeQualityExclusion | null;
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
	capture_source: "manual" | "auto" | "unknown";
}

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

export function classifyDowntimeTruthTier(
	captureSource: DowntimeCauseSignal["captureSource"],
	attributionMethod: DowntimeCauseSignal["attributionMethod"],
): Pick<DowntimeCauseSignal, "truthTier" | "truthLabel"> {
	const direct = attributionMethod === "direct production-run link";
	const unique = attributionMethod === "unique machine/time overlap";
	const truthTier: DowntimeCauseSignal["truthTier"] =
		direct && captureSource === "manual" ? 1 : direct ? 2 : unique ? 3 : 4;
	return {
		truthTier,
		truthLabel:
			truthTier === 1
				? "direct manual run evidence"
				: truthTier === 2
					? "direct automatic stopped-state evidence"
					: truthTier === 3
						? "unique machine/time attribution"
						: "ambiguous machine/time correlation",
	};
}

export const getDowntimeCauseSignals = defineTool({
	name: "getDowntimeCauseSignals",
	description:
		"Attributes quality-approved downtime to an operation using a direct production-run link first, a unique machine/time overlap second, and otherwise returns only a low-confidence correlated signal. Multi-shift and stale unclosed events are never counted as continuous loss.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
		machineId: v.number(),
	}),
	output: v.any(),
	async run({ input }): Promise<DowntimeEvidenceResult> {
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
					COALESCE(de.source::text, 'unknown') AS capture_source,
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
					AND COALESCE(de.end_time, NOW()) >= de.start_time
					AND COALESCE(de.end_time, NOW()) - de.start_time <= INTERVAL '8 hours'
			),
			unlinked_candidates AS (
				SELECT
					de.id,
					dr.reason,
					dr.category,
					COALESCE(de.source::text, 'unknown') AS capture_source,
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
					AND COALESCE(de.end_time, NOW()) >= de.start_time
					AND COALESCE(de.end_time, NOW()) - de.start_time <= INTERVAL '8 hours'
				GROUP BY de.id, dr.reason, dr.category, de.source, de.start_time, de.end_time
				HAVING MAX(CASE WHEN target_pr.id IS NOT NULL THEN 1 ELSE 0 END) = 1
			),
			all_attributions AS (
				SELECT
					id,
					reason,
					category,
					capture_source,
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
					capture_source,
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
				capture_source,
				COUNT(id)::int AS event_count,
				COALESCE(SUM(overlap_hours), 0)::float AS lost_hours,
				COALESCE(SUM(observed_overlap_hours), 0)::float AS observed_overlap_hours,
				ARRAY_AGG(id) AS ids,
				MAX(candidate_run_count)::int AS candidate_run_count,
				attribution_method
			FROM all_attributions
			WHERE observed_overlap_hours > 0
			GROUP BY reason, category, capture_source, attribution_method
			ORDER BY lost_hours DESC, observed_overlap_hours DESC
			LIMIT 10
		`) as unknown as DowntimeRow[];

		const signals: DowntimeCauseSignal[] = rows.map((row) => {
			const direct = row.attribution_method === "direct production-run link";
			const unique = row.attribution_method === "unique machine/time overlap";
			const captureSource =
				row.capture_source === "manual" || row.capture_source === "auto"
					? row.capture_source
					: "unknown";
			const label = row.reason ?? row.category ?? "unclassified downtime";
			const { truthTier, truthLabel } = classifyDowntimeTruthTier(
				captureSource,
				row.attribution_method,
			);
			return {
				label,
				lostHours: roundToTwoDecimals(row.lost_hours),
				observedOverlapHours: roundToTwoDecimals(row.observed_overlap_hours),
				eventCount: row.event_count,
				source: "downtime_events",
				captureSource,
				truthTier,
				truthLabel,
				proofStrength: direct && captureSource === "manual" ? "recorded" : "indicator",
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
		const [excludedRow] = await getDb()`
			WITH target_runs AS (
				SELECT actual_start_time AS run_start, COALESCE(actual_end_time, NOW()) AS run_end
				FROM production_runs
				WHERE organization_id = ${input.organizationId}
					AND scheduled_operation_id = ${input.scheduledOperationId}
			)
			SELECT
				COUNT(DISTINCT de.id)::int AS event_count,
				COALESCE(ARRAY_AGG(DISTINCT de.id), '{}') AS ids
			FROM downtime_events de
			JOIN target_runs tr
				ON de.start_time < tr.run_end
				AND COALESCE(de.end_time, NOW()) > tr.run_start
			WHERE de.organization_id = ${input.organizationId}
				AND de.machine_id = ${input.machineId}
				AND (
					COALESCE(de.end_time, NOW()) < de.start_time
					OR COALESCE(de.end_time, NOW()) - de.start_time > INTERVAL '8 hours'
				)
		`;
		const excludedCount = Number(excludedRow?.event_count ?? 0);
		return {
			signals,
			excludedEvents:
				excludedCount === 0
					? null
					: {
							eventCount: excludedCount,
							eventIds: (excludedRow?.ids ?? []).map(Number),
							reason: "multi-shift, invalid, or stale unclosed duration",
							truthTier: 5,
						},
		};
	},
});
