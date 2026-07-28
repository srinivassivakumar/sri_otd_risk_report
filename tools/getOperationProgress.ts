import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { classifyDurationRecordValue } from "./classifyDurationRecord.js";
import {
	assessCycleValueQuality,
	type CycleValueQuality,
	type RawCycleSample,
} from "./cycleValueQuality.js";

const CYCLE_TIME_SAMPLE_SIZE = 50;

export const getOperationProgress = defineTool({
	name: "getOperationProgress",
	description:
		"Returns production progress plus auditable recent cycle evidence. The compatibility avgCycleTimeSeconds field contains the validated median, with raw values, exclusions, percentiles, counter gaps, and telemetry freshness in cycleQuality.",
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
		durationClassifications: v.array(
			v.object({
				productionTimeLogId: v.number(),
				eventType: v.union([v.literal("setup"), v.literal("production"), v.literal("rework")]),
				durationMinutes: v.number(),
				classification: v.union([
					v.literal("normal"),
					v.literal("multi_shift"),
					v.literal("long_term_waiting"),
					v.literal("stale_unclosed"),
					v.literal("invalid"),
				]),
				elapsedHours: v.nullable(v.number()),
				countAsContinuousLoss: v.boolean(),
			}),
		),
		dataQualityIssues: v.array(v.string()),
		cycleQuality: v.any(),
		sourceRecords: v.array(v.string()),
		snapshotTime: v.string(),
	}),
	async run({ input }) {
		const db = getDb();
		const [snapshot] = await db`SELECT transaction_timestamp() AS snapshot_time`;
		const snapshotTime = snapshot?.snapshot_time
			? new Date(String(snapshot.snapshot_time)).toISOString()
			: new Date().toISOString();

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
				COALESCE(SUM(ptl.spindle_time_minutes), 0)::float AS spindle_time_minutes,
				COALESCE(SUM(
					CASE
						WHEN cnc_cutting_start_seconds IS NOT NULL
							AND cnc_cutting_end_seconds IS NOT NULL
							AND cnc_cutting_end_seconds >= cnc_cutting_start_seconds
						THEN (cnc_cutting_end_seconds - cnc_cutting_start_seconds) / 60
						ELSE 0
					END
				), 0)::float AS cutting_time_minutes
				, COUNT(*) FILTER (WHERE ptl.duration_minutes = 0)::int AS zero_duration_logs
				, COUNT(*) FILTER (WHERE ptl.duration_minutes > 1440)::int AS over_day_logs
				, COUNT(*) FILTER (
					WHERE ptl.status IN ('active', 'paused')
						AND ptl.start_time < transaction_timestamp() - INTERVAL '24 hours'
				)::int AS stale_open_logs
			FROM production_time_logs ptl
			JOIN production_runs pr ON pr.id = ptl.production_run_id
			WHERE ptl.organization_id = ${input.organizationId}
				AND pr.scheduled_operation_id = ${input.scheduledOperationId}
		`;
		const durationRows = (await db`
			SELECT ptl.id, ptl.event_type, ptl.start_time, ptl.end_time, ptl.duration_minutes
			FROM production_time_logs ptl
			JOIN production_runs pr ON pr.id = ptl.production_run_id
			WHERE ptl.organization_id = ${input.organizationId}
				AND pr.scheduled_operation_id = ${input.scheduledOperationId}
			ORDER BY ptl.start_time
		`) as unknown as Array<{
			id: number;
			event_type: "setup" | "production" | "rework";
			start_time: string | Date;
			end_time: string | Date | null;
			duration_minutes: number | string;
		}>;
		const durationClassifications = durationRows.map((row) => ({
			productionTimeLogId: Number(row.id),
			eventType: row.event_type,
			durationMinutes: Number(row.duration_minutes),
			...classifyDurationRecordValue({
				startTime: new Date(row.start_time).toISOString(),
				endTime: row.end_time === null ? null : new Date(row.end_time).toISOString(),
				asOfTime: snapshotTime,
			}),
		}));
		const trustedDuration = (eventType: "setup" | "production" | "rework"): number =>
			durationClassifications
				.filter(
					(record) =>
						record.eventType === eventType &&
						record.classification === "normal" &&
						record.durationMinutes >= 0,
				)
				.reduce((total, record) => total + record.durationMinutes, 0);
		const setupDurationMinutes = trustedDuration("setup");
		const productionDurationMinutes = trustedDuration("production");
		const reworkDurationMinutes = trustedDuration("rework");
		const spindleTimeMinutes = Number(timeLogRow?.spindle_time_minutes ?? 0);
		const cuttingTimeMinutes = Number(timeLogRow?.cutting_time_minutes ?? 0);
		const zeroDurationLogs = Number(timeLogRow?.zero_duration_logs ?? 0);
		const overDayLogs = Number(timeLogRow?.over_day_logs ?? 0);
		const staleOpenLogs = Number(timeLogRow?.stale_open_logs ?? 0);

		let cycleQuality: CycleValueQuality = assessCycleValueQuality([], null);

		const [opRow] = await db`
			SELECT o.slug AS org_slug, m.name AS machine_name
			FROM scheduled_operations so
			JOIN organizations o ON so.organization_id = o.id
			LEFT JOIN machines m ON so.assigned_machine_id = m.id
			WHERE so.id = ${input.scheduledOperationId}
				AND so.organization_id = ${input.organizationId}
		`;

		if (opRow?.machine_name != null) {
			const cycleRows = (await db`
				SELECT production_run_id, part_count, sample_time, cycle_time
				FROM (
					SELECT
						pe.production_run_id,
						pe.part_count,
						pe.sample_time,
						pe.cycle_time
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
				ORDER BY sample_time
			`) as unknown as Array<{
				production_run_id: number | null;
				part_count: number | string;
				sample_time: string | Date;
				cycle_time: number | string;
			}>;
			const samples: RawCycleSample[] = cycleRows.map((row) => ({
				productionRunId: row.production_run_id,
				partCount: Number(row.part_count),
				sampleTime: new Date(row.sample_time).toISOString(),
				cycleTimeSeconds: Number(row.cycle_time),
			}));
			const [operationPlan] = await db`
				SELECT estimated_cycle_time_minutes
				FROM scheduled_operations
				WHERE id = ${input.scheduledOperationId}
					AND organization_id = ${input.organizationId}
			`;
			cycleQuality = assessCycleValueQuality(
				samples,
				operationPlan?.estimated_cycle_time_minutes == null
					? null
					: Number(operationPlan.estimated_cycle_time_minutes),
				snapshotTime,
			);
		}
		const avgCycleTimeSeconds = cycleQuality.usable ? cycleQuality.medianCycleTimeSeconds : null;

		const dataQualityIssues: string[] = [];
		if (quantityProduced === 0) dataQualityIssues.push("no produced quantity recorded");
		if (avgCycleTimeSeconds === null) dataQualityIssues.push("no observed cycle time");
		if (actualStartTime === null) dataQualityIssues.push("no linked production-run start time");
		dataQualityIssues.push(...cycleQuality.issues);
		if (zeroDurationLogs > 0) {
			dataQualityIssues.push(`${zeroDurationLogs} production time logs have zero duration`);
		}
		if (overDayLogs > 0) {
			dataQualityIssues.push(
				`${overDayLogs} production time logs exceed 24 hours and are not treated as continuous productive time`,
			);
		}
		if (staleOpenLogs > 0) {
			dataQualityIssues.push(`${staleOpenLogs} production time logs appear stale and unclosed`);
		}
		const nonContinuousDurationRecords = durationClassifications.filter(
			(record) => !record.countAsContinuousLoss,
		);
		if (nonContinuousDurationRecords.length > 0) {
			dataQualityIssues.push(
				`${nonContinuousDurationRecords.length} multi-shift, long-term, stale, or invalid time-log durations were excluded from productive session totals`,
			);
		}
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
			durationClassifications,
			dataQualityIssues,
			cycleQuality,
			sourceRecords: [
				`scheduled_operations.id=${input.scheduledOperationId}`,
				`production_runs.scheduled_operation_id=${input.scheduledOperationId}`,
				`part_events.scheduled_operation_id=${input.scheduledOperationId}`,
				"production_time_logs.production_run_id",
			],
			snapshotTime,
		};
	},
});
