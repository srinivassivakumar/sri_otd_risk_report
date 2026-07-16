import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { roundToTwoDecimals, toIso } from "./evidenceUtils.js";

function normalizeState(raw: string): string {
	const normalized = raw.toUpperCase().replace(/ /g, "_");
	return normalized === "ACTIVE" ? "ACTIVE" : normalized;
}

function findCycleStart(
	buckets: Array<{ time: string; state: string }>,
	sampleTimeMs: number,
	cycleTimeMs: number,
): number | null {
	if (cycleTimeMs <= 0) return null;

	let remaining = cycleTimeMs;
	let cursor = sampleTimeMs;

	let i = buckets.length - 1;
	while (i >= 0) {
		const bucket = buckets[i];
		if (!bucket) {
			i--;
			continue;
		}
		const bucketTime = new Date(bucket.time).getTime();
		if (bucketTime >= sampleTimeMs) {
			i--;
			continue;
		}
		break;
	}

	for (; i >= 0; i--) {
		if (remaining <= 0) break;
		const bucket = buckets[i];
		if (!bucket) continue;
		const bucketTime = new Date(bucket.time).getTime();
		const interval = cursor - bucketTime;
		if (interval <= 0) {
			cursor = bucketTime;
			continue;
		}
		if (bucket.state === "ACTIVE") {
			if (interval >= remaining) return cursor - remaining;
			remaining -= interval;
		}
		cursor = bucketTime;
	}
	return null;
}

function emptyResult(input: any, limit: number) {
	return {
		query: {
			partNo: input.partNo,
			operationNumber: input.operationNumber,
			startTime: input.startTime ?? null,
			endTime: input.endTime ?? null,
			limit,
		},
		estimatedCycleTimeMinutes: null,
		totalPartEvents: 0,
		totalRawPartEvents: 0,
		runs: [],
	};
}

function isConsideredStandardCycle(event: any): boolean {
	return (
		event.classification === "STANDARD" &&
		event.cycle_time != null &&
		Number(event.cycle_time) > 0 &&
		event.production_run_id != null
	);
}

export const calculatePartDowntime = defineTool({
	name: "calculatePartDowntime",
	description:
		"Calculates per-part cycle duration and downtime for STANDARD considered cycles across production runs. Downtime = cycle duration - machine cycle time. Setup downtime is first-cycle pre-machine time, inter-cycle downtime is load/unload between STANDARD cycles, intra-cycle downtime is interruption inside the machine cycle window, and REWORK elapsed time is excluded.",
	input: v.object({
		organizationId: v.number(),
		partNo: v.string(),
		operationNumber: v.number(),
		startTime: v.optional(v.string()),
		endTime: v.optional(v.string()),
		limit: v.optional(v.number()),
	}),
	output: v.object({
		query: v.object({
			partNo: v.string(),
			operationNumber: v.number(),
			startTime: v.nullable(v.string()),
			endTime: v.nullable(v.string()),
			limit: v.number(),
		}),
		estimatedCycleTimeMinutes: v.nullable(v.number()),
		totalPartEvents: v.number(),
		totalRawPartEvents: v.number(),
		runs: v.array(
			v.object({
				productionRunId: v.number(),
				machineName: v.string(),
				workOrderRef: v.string(),
				startedAt: v.string(),
				endedAt: v.nullable(v.string()),
				estimatedCycleTimeMinutes: v.nullable(v.number()),
				expectedCycleTimeSeconds: v.number(),
				parts: v.array(
					v.object({
						partIndex: v.number(),
						sampleTime: v.string(),
						partCount: v.number(),
						classification: v.string(),
						machineCycleTimeSeconds: v.nullable(v.number()),
						expectedCycleTimeSeconds: v.number(),
						cycleStart: v.nullable(v.string()),
						cycleEnd: v.string(),
						cycleDurationSeconds: v.nullable(v.number()),
						setupDowntimeSeconds: v.nullable(v.number()),
						interCycleDowntimeSeconds: v.nullable(v.number()),
						intraCycleDowntimeSeconds: v.nullable(v.number()),
						excludedReworkSeconds: v.number(),
						downtimeSeconds: v.nullable(v.number()),
						fallbackMethod: v.nullable(v.string()),
					}),
				),
				aggregate: v.object({
					partCount: v.number(),
					totalDurationSeconds: v.number(),
					totalMachineCycleTimeSeconds: v.number(),
					totalExpectedSeconds: v.number(),
					totalSetupDowntimeSeconds: v.number(),
					totalInterCycleDowntimeSeconds: v.number(),
					totalIntraCycleDowntimeSeconds: v.number(),
					totalExcludedReworkSeconds: v.number(),
					totalDowntimeSeconds: v.nullable(v.number()),
					totalGainSeconds: v.nullable(v.number()),
					totalLossSeconds: v.nullable(v.number()),
					avgCycleDurationSeconds: v.nullable(v.number()),
					avgDowntimeSeconds: v.nullable(v.number()),
					efficiencyPercent: v.number(),
				}),
			}),
		),
	}),
	async run({ input }) {
		const db = getDb();
		const limit = Math.max(1, Math.min(input.limit ?? 500, 5000));

		const [org] = await db`
			SELECT slug FROM organizations WHERE id = ${input.organizationId} LIMIT 1
		`;
		if (!org) return emptyResult(input, limit);

		let rawPartEvents: any[];
		if (input.startTime && input.endTime) {
			rawPartEvents = await db`
				SELECT
					pe.sample_time,
					pe.part_count,
					pe.classification,
					pe.cycle_time,
					pe.production_run_id,
					pe.machine_id
				FROM part_events pe
				WHERE pe.organization_id = ${org.slug}
					AND pe.part_no = ${input.partNo}
					AND pe.operation_number = ${input.operationNumber}
					AND pe.production_run_id IS NOT NULL
					AND pe.sample_time >= ${input.startTime}
					AND pe.sample_time <= ${input.endTime}
				ORDER BY pe.sample_time
				LIMIT ${limit}
			`;
		} else if (input.startTime) {
			rawPartEvents = await db`
				SELECT
					pe.sample_time,
					pe.part_count,
					pe.classification,
					pe.cycle_time,
					pe.production_run_id,
					pe.machine_id
				FROM part_events pe
				WHERE pe.organization_id = ${org.slug}
					AND pe.part_no = ${input.partNo}
					AND pe.operation_number = ${input.operationNumber}
					AND pe.production_run_id IS NOT NULL
					AND pe.sample_time >= ${input.startTime}
				ORDER BY pe.sample_time
				LIMIT ${limit}
			`;
		} else if (input.endTime) {
			rawPartEvents = await db`
				SELECT
					pe.sample_time,
					pe.part_count,
					pe.classification,
					pe.cycle_time,
					pe.production_run_id,
					pe.machine_id
				FROM part_events pe
				WHERE pe.organization_id = ${org.slug}
					AND pe.part_no = ${input.partNo}
					AND pe.operation_number = ${input.operationNumber}
					AND pe.production_run_id IS NOT NULL
					AND pe.sample_time <= ${input.endTime}
				ORDER BY pe.sample_time
				LIMIT ${limit}
			`;
		} else {
			rawPartEvents = await db`
				SELECT
					pe.sample_time,
					pe.part_count,
					pe.classification,
					pe.cycle_time,
					pe.production_run_id,
					pe.machine_id
				FROM part_events pe
				WHERE pe.organization_id = ${org.slug}
					AND pe.part_no = ${input.partNo}
					AND pe.operation_number = ${input.operationNumber}
					AND pe.production_run_id IS NOT NULL
				ORDER BY pe.sample_time
				LIMIT ${limit}
			`;
		}

		if (rawPartEvents.length === 0) return emptyResult(input, limit);

		const consideredPartEvents = rawPartEvents.filter(isConsideredStandardCycle);
		if (consideredPartEvents.length === 0) {
			return {
				...emptyResult(input, limit),
				totalRawPartEvents: rawPartEvents.length,
			};
		}

		const eventsByRun = new Map<number, any[]>();
		const runIds = new Set<number>();
		for (const pe of rawPartEvents) {
			const rid = pe.production_run_id;
			const arr = eventsByRun.get(rid) ?? [];
			arr.push(pe);
			eventsByRun.set(rid, arr);
		}
		for (const pe of consideredPartEvents) {
			runIds.add(pe.production_run_id);
		}

		const runs: any[] = await db`
			SELECT
				pr.id AS production_run_id,
				pr.actual_start_time,
				pr.actual_end_time,
				so.estimated_cycle_time_minutes,
				so.work_order_ref,
				m.name AS machine_name
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE pr.id IN ${db([...runIds])}
		`;
		const runMap: Map<number, any> = new Map(runs.map((r: any) => [r.production_run_id, r]));

		const allEstimates = runs
			.map((r: any) => r.estimated_cycle_time_minutes)
			.filter((e: any) => e != null);
		const estimatedCycleTimeMinutes = allEstimates.length > 0 ? allEstimates[0] : null;

		const runResults: any[] = [];
		for (const [runId, events] of eventsByRun) {
			const run: any = runMap.get(runId);
			if (!run) continue;

			const estimatedMinutes = run.estimated_cycle_time_minutes ?? null;
			const expectedCycleTimeSeconds = estimatedMinutes != null ? estimatedMinutes * 60 : 0;
			const machineName = run.machine_name ?? "Unknown";

			const runStart = run.actual_start_time;
			const runEnd = run.actual_end_time ?? new Date().toISOString();

			const rawBuckets = await db`
				SELECT op_date::text AS time, availability
				FROM metrics_availability_15s
				WHERE machine_id = ${machineName}
					AND organization_id = ${org.slug}
					AND op_date >= ${runStart}
					AND op_date <= ${runEnd}
				ORDER BY op_date ASC
			`;
			const buckets = rawBuckets.map((b: any) => ({
				time: b.time,
				state: normalizeState(b.availability ?? "UNKNOWN"),
			}));

			const sorted = [...events].sort(
				(a: any, b: any) => new Date(a.sample_time).getTime() - new Date(b.sample_time).getTime(),
			);

			const parts: any[] = [];
			let previousConsideredCycleEndMs: number | null = null;
			let ignoredBoundaryEndMs: number | null = null;

			for (const pe of sorted) {
				const sampleTimeMs = new Date(pe.sample_time).getTime();
				const machineCycleTimeSeconds = pe.cycle_time == null ? null : Number(pe.cycle_time);
				const isConsidered = isConsideredStandardCycle(pe);

				let cycleStart: string | null = null;
				let cycleStartMs: number | null = null;
				let fallbackMethod: string | null = null;

				if (machineCycleTimeSeconds != null && machineCycleTimeSeconds > 0 && buckets.length > 0) {
					const startMs = findCycleStart(buckets, sampleTimeMs, machineCycleTimeSeconds * 1000);
					if (startMs != null) {
						cycleStartMs = startMs;
						cycleStart = new Date(startMs).toISOString();
						fallbackMethod = "findCycleStart";
					}
				}

				if (!isConsidered) {
					ignoredBoundaryEndMs = sampleTimeMs;
					continue;
				}

				const runStartMs = new Date(runStart).getTime();
				const baseBoundaryMs = previousConsideredCycleEndMs ?? runStartMs;
				const hasIgnoredElapsed =
					ignoredBoundaryEndMs != null && ignoredBoundaryEndMs > baseBoundaryMs;
				const effectiveBoundaryMs: number = hasIgnoredElapsed
					? (ignoredBoundaryEndMs as number)
					: baseBoundaryMs;
				const excludedReworkSeconds = hasIgnoredElapsed
					? roundToTwoDecimals((effectiveBoundaryMs - baseBoundaryMs) / 1000)
					: 0;

				let cycleDurationSeconds: number | null = null;
				let setupDowntimeSeconds: number | null = null;
				let interCycleDowntimeSeconds: number | null = null;
				let intraCycleDowntimeSeconds: number | null = null;

				if (cycleStartMs != null) {
					const preCycleSeconds = roundToTwoDecimals(
						Math.max(0, (cycleStartMs - effectiveBoundaryMs) / 1000),
					);
					if (previousConsideredCycleEndMs == null) {
						setupDowntimeSeconds = preCycleSeconds;
					} else {
						interCycleDowntimeSeconds = preCycleSeconds;
					}

					intraCycleDowntimeSeconds = roundToTwoDecimals(
						(sampleTimeMs - cycleStartMs) / 1000 - (machineCycleTimeSeconds ?? 0),
					);
					cycleDurationSeconds = roundToTwoDecimals(
						preCycleSeconds + (sampleTimeMs - cycleStartMs) / 1000,
					);
				} else {
					cycleDurationSeconds = roundToTwoDecimals(
						Math.max(0, (sampleTimeMs - effectiveBoundaryMs) / 1000),
					);
					fallbackMethod =
						previousConsideredCycleEndMs == null ? "runStartElapsed" : "previousConsideredCycleEnd";
				}

				const downtimeSeconds =
					cycleDurationSeconds != null && machineCycleTimeSeconds != null
						? roundToTwoDecimals(cycleDurationSeconds - machineCycleTimeSeconds)
						: null;

				parts.push({
					partIndex: parts.length,
					sampleTime: toIso(pe.sample_time) ?? "",
					partCount: Number(pe.part_count),
					classification: pe.classification ?? "STANDARD",
					machineCycleTimeSeconds,
					expectedCycleTimeSeconds,
					cycleStart,
					cycleEnd: toIso(pe.sample_time) ?? "",
					cycleDurationSeconds:
						cycleDurationSeconds != null ? roundToTwoDecimals(cycleDurationSeconds) : null,
					setupDowntimeSeconds,
					interCycleDowntimeSeconds,
					intraCycleDowntimeSeconds,
					excludedReworkSeconds,
					downtimeSeconds,
					fallbackMethod,
				});

				previousConsideredCycleEndMs = sampleTimeMs;
				ignoredBoundaryEndMs = null;
			}

			const durations = parts
				.map((p) => p.cycleDurationSeconds)
				.filter((d): d is number => d != null);
			const machineCycleTimes = parts
				.map((p) => p.machineCycleTimeSeconds)
				.filter((d): d is number => d != null);
			const downtimes = parts.map((p) => p.downtimeSeconds).filter((d): d is number => d != null);
			const setupDowntimes = parts
				.map((p) => p.setupDowntimeSeconds)
				.filter((d): d is number => d != null);
			const interCycleDowntimes = parts
				.map((p) => p.interCycleDowntimeSeconds)
				.filter((d): d is number => d != null);
			const intraCycleDowntimes = parts
				.map((p) => p.intraCycleDowntimeSeconds)
				.filter((d): d is number => d != null);

			const totalDurationSeconds = roundToTwoDecimals(durations.reduce((s, d) => s + d, 0));
			const totalMachineCycleTimeSeconds = roundToTwoDecimals(
				machineCycleTimes.reduce((s, d) => s + d, 0),
			);
			const totalExpectedSeconds =
				expectedCycleTimeSeconds > 0
					? roundToTwoDecimals(parts.length * expectedCycleTimeSeconds)
					: 0;
			const totalSetupDowntimeSeconds = roundToTwoDecimals(
				setupDowntimes.reduce((s, d) => s + d, 0),
			);
			const totalInterCycleDowntimeSeconds = roundToTwoDecimals(
				interCycleDowntimes.reduce((s, d) => s + d, 0),
			);
			const totalIntraCycleDowntimeSeconds = roundToTwoDecimals(
				intraCycleDowntimes.reduce((s, d) => s + d, 0),
			);
			const totalExcludedReworkSeconds = roundToTwoDecimals(
				parts.reduce((s, p) => s + p.excludedReworkSeconds, 0),
			);

			const totalDowntimeSeconds =
				downtimes.length > 0 ? roundToTwoDecimals(downtimes.reduce((s, d) => s + d, 0)) : null;
			const gainValues = downtimes.filter((d) => d < 0);
			const lossValues = downtimes.filter((d) => d > 0);
			const totalGainSeconds =
				gainValues.length > 0 ? roundToTwoDecimals(gainValues.reduce((s, d) => s + d, 0)) : null;
			const totalLossSeconds =
				lossValues.length > 0 ? roundToTwoDecimals(lossValues.reduce((s, d) => s + d, 0)) : null;

			runResults.push({
				productionRunId: Number(runId),
				machineName,
				workOrderRef: run.work_order_ref ?? "Unknown",
				startedAt: toIso(runStart) ?? "",
				endedAt: toIso(run.actual_end_time),
				estimatedCycleTimeMinutes: estimatedMinutes,
				expectedCycleTimeSeconds,
				parts,
				aggregate: {
					partCount: parts.length,
					totalDurationSeconds,
					totalMachineCycleTimeSeconds,
					totalExpectedSeconds,
					totalSetupDowntimeSeconds,
					totalInterCycleDowntimeSeconds,
					totalIntraCycleDowntimeSeconds,
					totalExcludedReworkSeconds,
					totalDowntimeSeconds,
					totalGainSeconds,
					totalLossSeconds,
					avgCycleDurationSeconds:
						durations.length > 0
							? roundToTwoDecimals(durations.reduce((s, d) => s + d, 0) / durations.length)
							: null,
					avgDowntimeSeconds:
						downtimes.length > 0
							? roundToTwoDecimals(downtimes.reduce((s, d) => s + d, 0) / downtimes.length)
							: null,
					efficiencyPercent:
						totalDurationSeconds > 0 && totalMachineCycleTimeSeconds > 0
							? roundToTwoDecimals((totalMachineCycleTimeSeconds / totalDurationSeconds) * 100)
							: 0,
				},
			});
		}

		runResults.sort(
			(a: any, b: any) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
		);

		return {
			query: {
				partNo: input.partNo,
				operationNumber: input.operationNumber,
				startTime: input.startTime ?? null,
				endTime: input.endTime ?? null,
				limit,
			},
			estimatedCycleTimeMinutes,
			totalPartEvents: consideredPartEvents.length,
			totalRawPartEvents: rawPartEvents.length,
			runs: runResults,
		};
	},
});
