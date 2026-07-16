import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { minutesBetween, overlapMinutes, roundToTwoDecimals, toIso } from "./evidenceUtils.js";

export const getRunEvidence = defineTool({
	name: "getRunEvidence",
	description:
		"Returns detailed evidence for one production run: time logs, part events, overlapping downtime, and machine events. It computes factual totals only and does not assign root cause or severity.",
	input: v.object({
		organizationId: v.number(),
		productionRunId: v.number(),
	}),
	output: v.object({
		run: v.nullable(
			v.object({
				runId: v.number(),
				scheduledOperationId: v.number(),
				status: v.string(),
				operatorId: v.string(),
				machineId: v.nullable(v.number()),
				machineName: v.nullable(v.string()),
				organizationSlug: v.string(),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				durationMinutes: v.nullable(v.number()),
				quantityProduced: v.number(),
				actualDowntimeMinutes: v.number(),
				totalDowntimeMinutes: v.number(),
			}),
		),
		timeLogs: v.array(
			v.object({
				timeLogId: v.number(),
				eventType: v.string(),
				status: v.string(),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				durationMinutes: v.number(),
				spindleTimeMinutes: v.number(),
				quantityInSession: v.number(),
				actualDowntimeMinutes: v.number(),
			}),
		),
		partEvents: v.array(
			v.object({
				sampleTime: v.string(),
				partCount: v.number(),
				cycleTimeSeconds: v.nullable(v.number()),
				classification: v.string(),
				productionRunId: v.nullable(v.number()),
			}),
		),
		downtimeEvents: v.array(
			v.object({
				downtimeEventId: v.number(),
				source: v.string(),
				reason: v.nullable(v.string()),
				category: v.nullable(v.string()),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				durationMinutes: v.nullable(v.number()),
				overlapMinutes: v.number(),
				productionRunId: v.nullable(v.number()),
			}),
		),
		machineEvents: v.array(
			v.object({
				machineEventId: v.number(),
				eventType: v.string(),
				message: v.string(),
				isActive: v.boolean(),
				createdAt: v.string(),
			}),
		),
		facts: v.object({
			timeLogDurationMinutes: v.number(),
			timeLogSpindleMinutes: v.number(),
			timeLogQuantity: v.number(),
			partEventCount: v.number(),
			standardPartEventCount: v.number(),
			reworkPartEventCount: v.number(),
			downtimeEventCount: v.number(),
			downtimeOverlapMinutes: v.number(),
			hasTelemetryPartEvents: v.boolean(),
		}),
	}),
	async run({ input }) {
		const db = getDb();
		const [run] = await db`
			SELECT
				pr.id,
				pr.scheduled_operation_id,
				pr.status,
				pr.operator_id,
				pr.actual_start_time,
				pr.actual_end_time,
				pr.quantity_produced,
				pr.actual_downtime_minutes,
				pr.total_downtime_minutes,
				so.assigned_machine_id,
				m.name AS machine_name,
				o.slug AS organization_slug
			FROM production_runs pr
			JOIN scheduled_operations so
				ON so.id = pr.scheduled_operation_id
			JOIN organizations o
				ON o.id = pr.organization_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE pr.organization_id = ${input.organizationId}
				AND pr.id = ${input.productionRunId}
			LIMIT 1
		`;

		if (!run) {
			return {
				run: null,
				timeLogs: [],
				partEvents: [],
				downtimeEvents: [],
				machineEvents: [],
				facts: {
					timeLogDurationMinutes: 0,
					timeLogSpindleMinutes: 0,
					timeLogQuantity: 0,
					partEventCount: 0,
					standardPartEventCount: 0,
					reworkPartEventCount: 0,
					downtimeEventCount: 0,
					downtimeOverlapMinutes: 0,
					hasTelemetryPartEvents: false,
				},
			};
		}

		const runStart = run.actual_start_time;
		const runEnd = run.actual_end_time ?? new Date();

		const [timeLogs, rawPartEvents, rawDowntimeEvents, machineEvents] = await Promise.all([
			db`
				SELECT
					id,
					event_type,
					status,
					start_time,
					end_time,
					duration_minutes,
					spindle_time_minutes,
					quantity_in_session,
					actual_downtime_minutes
				FROM production_time_logs
				WHERE organization_id = ${input.organizationId}
					AND production_run_id = ${input.productionRunId}
				ORDER BY start_time, id
			`,
			db`
				SELECT
					sample_time,
					part_count,
					cycle_time,
					classification,
					production_run_id
				FROM part_events
				WHERE organization_id = ${run.organization_slug}
					AND (
						production_run_id = ${input.productionRunId}
						OR (
							scheduled_operation_id = ${run.scheduled_operation_id}
							AND machine_id = ${run.machine_name}
							AND sample_time >= ${runStart}
							AND sample_time <= ${runEnd}
						)
					)
				ORDER BY sample_time, part_count
			`,
			run.assigned_machine_id == null
				? Promise.resolve([])
				: db`
					SELECT
						de.id,
						de.source,
						dr.reason,
						dr.category,
						de.start_time,
						de.end_time,
						de.production_run_id
					FROM downtime_events de
					LEFT JOIN downtime_reasons dr
						ON dr.id = de.reason_id
					WHERE de.organization_id = ${input.organizationId}
						AND de.machine_id = ${run.assigned_machine_id}
						AND (
							de.production_run_id = ${input.productionRunId}
							OR (
								de.start_time < ${runEnd}
								AND COALESCE(de.end_time, NOW()) > ${runStart}
							)
						)
					ORDER BY de.start_time, de.id
				`,
			run.assigned_machine_id == null
				? Promise.resolve([])
				: db`
					SELECT
						id,
						event_type,
						message,
						is_active,
						created_at
					FROM machine_events
					WHERE organization_id = ${input.organizationId}
						AND machine_id = ${run.assigned_machine_id}
						AND created_at >= ${runStart}
						AND created_at <= ${runEnd}
					ORDER BY created_at, id
				`,
		]);

		const mappedTimeLogs = timeLogs.map((row: any) => ({
			timeLogId: row.id,
			eventType: row.event_type,
			status: row.status,
			startedAt: toIso(row.start_time) ?? "",
			endedAt: toIso(row.end_time),
			durationMinutes: row.duration_minutes,
			spindleTimeMinutes: row.spindle_time_minutes,
			quantityInSession: row.quantity_in_session,
			actualDowntimeMinutes: row.actual_downtime_minutes,
		}));

		const mappedPartEvents = rawPartEvents.map((row: any) => ({
			sampleTime: toIso(row.sample_time) ?? "",
			partCount: Number(row.part_count),
			cycleTimeSeconds: row.cycle_time == null ? null : Number(row.cycle_time),
			classification: row.classification,
			productionRunId: row.production_run_id,
		}));

		const mappedDowntimeEvents = rawDowntimeEvents.map((row: any) => {
			const eventEnd = row.end_time ?? runEnd;
			return {
				downtimeEventId: row.id,
				source: row.source,
				reason: row.reason,
				category: row.category,
				startedAt: toIso(row.start_time) ?? "",
				endedAt: toIso(row.end_time),
				durationMinutes:
					row.end_time == null
						? null
						: roundToTwoDecimals(minutesBetween(row.start_time, row.end_time)),
				overlapMinutes: overlapMinutes(runStart, runEnd, row.start_time, eventEnd),
				productionRunId: row.production_run_id,
			};
		});

		return {
			run: {
				runId: run.id,
				scheduledOperationId: run.scheduled_operation_id,
				status: run.status,
				operatorId: run.operator_id,
				machineId: run.assigned_machine_id,
				machineName: run.machine_name,
				organizationSlug: run.organization_slug,
				startedAt: toIso(run.actual_start_time) ?? "",
				endedAt: toIso(run.actual_end_time),
				durationMinutes:
					run.actual_end_time == null
						? null
						: roundToTwoDecimals(minutesBetween(run.actual_start_time, run.actual_end_time)),
				quantityProduced: run.quantity_produced,
				actualDowntimeMinutes: run.actual_downtime_minutes,
				totalDowntimeMinutes: run.total_downtime_minutes,
			},
			timeLogs: mappedTimeLogs,
			partEvents: mappedPartEvents,
			downtimeEvents: mappedDowntimeEvents,
			machineEvents: machineEvents.map((row: any) => ({
				machineEventId: row.id,
				eventType: row.event_type,
				message: row.message,
				isActive: row.is_active,
				createdAt: toIso(row.created_at) ?? "",
			})),
			facts: {
				timeLogDurationMinutes: mappedTimeLogs.reduce((sum, row) => sum + row.durationMinutes, 0),
				timeLogSpindleMinutes: mappedTimeLogs.reduce((sum, row) => sum + row.spindleTimeMinutes, 0),
				timeLogQuantity: mappedTimeLogs.reduce((sum, row) => sum + row.quantityInSession, 0),
				partEventCount: mappedPartEvents.length,
				standardPartEventCount: mappedPartEvents.filter((row) => row.classification === "STANDARD")
					.length,
				reworkPartEventCount: mappedPartEvents.filter((row) => row.classification === "REWORK")
					.length,
				downtimeEventCount: mappedDowntimeEvents.length,
				downtimeOverlapMinutes: roundToTwoDecimals(
					mappedDowntimeEvents.reduce((sum, row) => sum + row.overlapMinutes, 0),
				),
				hasTelemetryPartEvents: mappedPartEvents.length > 0,
			},
		};
	},
});
