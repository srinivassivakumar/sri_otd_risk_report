import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export const HISTORICAL_LOOKBACK_WINDOWS_DAYS = [30, 60, 90, 180] as const;
export const HISTORICAL_TARGET_SAMPLE_SIZE = 30;
export const HISTORICAL_MAX_SAMPLE_SIZE = 50;
export const HISTORICAL_MIN_SAMPLE_SIZE = 8;
export const HISTORICAL_MIN_COMPLETED_OPERATIONS = 3;
export const HISTORICAL_MAX_CYCLES_PER_OPERATION = 15;

export interface HistoricalComparableRuns {
	sampleSize: number;
	completedOperationSampleSize: number;
	currentCycleTimeMinutes: number | null;
	historicalMedianCycleTimeMinutes: number | null;
	cycleDurationDifferencePercent: number | null;
	/** @deprecated Kept for compatibility. This is a duration difference, not a production-rate comparison. */
	slowerThanHistoricalPercent: number | null;
	historicalPercentile25Minutes: number | null;
	historicalPercentile75Minutes: number | null;
	historyStartDate: string | null;
	historyEndDate: string | null;
	lookbackDaysUsed: number;
	maximumLookbackDays: number;
	targetSampleSize: number;
	maximumSampleSize: number;
	maximumCyclesPerCompletedOperation: number;
	selectionPolicy: string;
	comparisonGroup: string;
	inclusionCriteria: string[];
	unavailableCriteria: string[];
	exclusionReasons: string[];
	sourceRecords: string[];
	confidence: "none" | "low" | "moderate" | "high";
}

export interface HistoricalRow {
	sample_size: number;
	completed_operation_sample_size?: number | null;
	median_cycle_time_seconds: number | null;
	percentile_25_seconds: number | null;
	percentile_75_seconds: number | null;
	history_start: string | Date | null;
	history_end: string | Date | null;
	lookback_days_used?: number | null;
	part_event_keys?: string[] | null;
	scheduled_operation_ids?: number[] | null;
}

export interface HistoricalComparableRunsInput {
	organizationId: number;
	partNo: string;
	operationNumber: number;
	operationName: string;
	machineName: string | null;
	rework: boolean;
	targetQuantity: number;
	ncProgramName: string | null;
	currentCycleTimeMinutes: number | null;
}

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

function secondsToMinutes(value: number | null): number | null {
	return value === null ? null : roundToTwoDecimals(value / 60);
}

function iso(value: string | Date | null): string | null {
	return value === null ? null : new Date(value).toISOString();
}

export function summarizeHistoricalComparableRuns(
	input: HistoricalComparableRunsInput,
	row: HistoricalRow | undefined,
): HistoricalComparableRuns {
	const sampleSize = row?.sample_size ?? 0;
	const completedOperationSampleSize = row?.completed_operation_sample_size ?? 0;
	const historicalMedianCycleTimeMinutes = secondsToMinutes(row?.median_cycle_time_seconds ?? null);
	const cycleRatio =
		input.currentCycleTimeMinutes !== null &&
		historicalMedianCycleTimeMinutes !== null &&
		historicalMedianCycleTimeMinutes > 0
			? input.currentCycleTimeMinutes / historicalMedianCycleTimeMinutes
			: null;
	const unitsArePlausiblyComparable = cycleRatio !== null && cycleRatio >= 0.1 && cycleRatio <= 10;
	const cycleDurationDifferencePercent =
		sampleSize >= HISTORICAL_MIN_SAMPLE_SIZE &&
		completedOperationSampleSize >= HISTORICAL_MIN_COMPLETED_OPERATIONS &&
		unitsArePlausiblyComparable &&
		input.currentCycleTimeMinutes !== null &&
		historicalMedianCycleTimeMinutes !== null
			? roundToTwoDecimals(
					((input.currentCycleTimeMinutes - historicalMedianCycleTimeMinutes) /
						historicalMedianCycleTimeMinutes) *
						100,
				)
			: null;
	const lookbackDaysUsed =
		row?.lookback_days_used ?? HISTORICAL_LOOKBACK_WINDOWS_DAYS.at(-1) ?? 180;
	const inclusionCriteria = [
		"same organization",
		"same exact part number",
		"same operation number and operation name",
		...(input.machineName === null ? [] : ["same machine"]),
		"same rework status",
		"target quantity between 50% and 200% of the current target",
		...(input.ncProgramName === null ? [] : ["same NC program"]),
		"completed scheduled operation",
		"positive non-null cycle duration",
		`smallest configured recent window reaching ${HISTORICAL_TARGET_SAMPLE_SIZE} cycles, up to ${lookbackDaysUsed} days used`,
		`most recent ${HISTORICAL_MAX_SAMPLE_SIZE} cycles at most`,
	];
	const unavailableCriteria = [
		"approved part-family relationship",
		"approved machine-family relationship",
		"material identity",
		...(input.ncProgramName === null ? ["current NC program"] : []),
	];
	const exclusionReasons = [
		...(sampleSize < HISTORICAL_MIN_SAMPLE_SIZE
			? [`fewer than ${HISTORICAL_MIN_SAMPLE_SIZE} comparable cycles`]
			: []),
		...(completedOperationSampleSize < HISTORICAL_MIN_COMPLETED_OPERATIONS
			? [`fewer than ${HISTORICAL_MIN_COMPLETED_OPERATIONS} distinct completed operations`]
			: []),
		...(!unitsArePlausiblyComparable
			? ["current and historical cycle durations failed the unit-plausibility check"]
			: []),
	];
	const confidence =
		!unitsArePlausiblyComparable ||
		sampleSize < HISTORICAL_MIN_SAMPLE_SIZE ||
		completedOperationSampleSize < HISTORICAL_MIN_COMPLETED_OPERATIONS
			? "none"
			: unavailableCriteria.length > 2
				? sampleSize >= 8
					? "moderate"
					: "low"
				: sampleSize >= 20
					? "high"
					: sampleSize >= 8
						? "moderate"
						: "low";

	return {
		sampleSize,
		completedOperationSampleSize,
		currentCycleTimeMinutes: input.currentCycleTimeMinutes,
		historicalMedianCycleTimeMinutes,
		cycleDurationDifferencePercent,
		slowerThanHistoricalPercent: cycleDurationDifferencePercent,
		historicalPercentile25Minutes: secondsToMinutes(row?.percentile_25_seconds ?? null),
		historicalPercentile75Minutes: secondsToMinutes(row?.percentile_75_seconds ?? null),
		historyStartDate: iso(row?.history_start ?? null),
		historyEndDate: iso(row?.history_end ?? null),
		lookbackDaysUsed,
		maximumLookbackDays: HISTORICAL_LOOKBACK_WINDOWS_DAYS.at(-1) ?? 180,
		targetSampleSize: HISTORICAL_TARGET_SAMPLE_SIZE,
		maximumSampleSize: HISTORICAL_MAX_SAMPLE_SIZE,
		maximumCyclesPerCompletedOperation: HISTORICAL_MAX_CYCLES_PER_OPERATION,
		selectionPolicy: `Use the shortest of ${HISTORICAL_LOOKBACK_WINDOWS_DAYS.join(
			", ",
		)} days that supplies ${HISTORICAL_TARGET_SAMPLE_SIZE} comparable cycles from at least ${HISTORICAL_MIN_COMPLETED_OPERATIONS} completed operations, keep at most ${HISTORICAL_MAX_CYCLES_PER_OPERATION} recent cycles from each completed operation and ${HISTORICAL_MAX_SAMPLE_SIZE} cycles overall. Withhold the comparison below ${HISTORICAL_MIN_SAMPLE_SIZE} cycles or ${HISTORICAL_MIN_COMPLETED_OPERATIONS} distinct completed operations.`,
		comparisonGroup:
			exclusionReasons.length === 0
				? inclusionCriteria.join(", ")
				: `comparison withheld: ${exclusionReasons.join("; ")}`,
		inclusionCriteria,
		unavailableCriteria,
		exclusionReasons,
		sourceRecords: [
			...(row?.scheduled_operation_ids ?? []).map((id) => `scheduled_operations.id=${id}`),
			...(row?.part_event_keys ?? []).map((key) => `part_events.key=${key}`),
			`scheduled_operations.part_no=${input.partNo}`,
			`scheduled_operations.operation_number=${input.operationNumber}`,
			"part_events.(organization_id,machine_id,sample_time)",
		],
		confidence,
	};
}

export const getHistoricalComparableRuns = defineTool({
	name: "getHistoricalComparableRuns",
	description:
		"Deterministically selects a historical cycle-duration cohort and returns its median, percentile range, date range, criteria, unavailable criteria, confidence, and source references.",
	input: v.object({
		organizationId: v.number(),
		partNo: v.string(),
		operationNumber: v.number(),
		operationName: v.string(),
		machineName: v.nullable(v.string()),
		rework: v.boolean(),
		targetQuantity: v.number(),
		ncProgramName: v.nullable(v.string()),
		currentCycleTimeMinutes: v.nullable(v.number()),
	}),
	output: v.any(),
	async run({ input }): Promise<HistoricalComparableRuns> {
		const [row] = (await getDb()`
			WITH comparable_events AS (
				SELECT
					pe.organization_id AS event_organization_id,
					pe.machine_id AS event_machine_id,
					pe.cycle_time,
					pe.sample_time,
					so.id AS scheduled_operation_id
				FROM part_events pe
				JOIN scheduled_operations so ON so.id = pe.scheduled_operation_id
				LEFT JOIN machines m ON m.id = so.assigned_machine_id
					AND m.organization_id = so.organization_id
				WHERE so.organization_id = ${input.organizationId}
					AND so.status = 'completed'
					AND so.part_no = ${input.partNo}
					AND so.operation_number = ${input.operationNumber}
					AND so.operation_name = ${input.operationName}
					AND so.rework = ${input.rework}
					AND so.target_quantity BETWEEN ${Math.max(1, Math.floor(input.targetQuantity * 0.5))}
						AND ${Math.ceil(input.targetQuantity * 2)}
					AND (${input.ncProgramName}::text IS NULL OR so.nc_program_name = ${input.ncProgramName})
					AND pe.cycle_time IS NOT NULL
					AND pe.cycle_time > 0
					AND (${input.machineName}::text IS NULL OR m.name = ${input.machineName})
					AND pe.sample_time >= NOW() - (
						${HISTORICAL_LOOKBACK_WINDOWS_DAYS.at(-1) ?? 180} * INTERVAL '1 day'
					)
			),
			window_counts AS (
				SELECT
					COUNT(*) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[0]} * INTERVAL '1 day'
						)
					)::int AS count_30,
					COUNT(DISTINCT scheduled_operation_id) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[0]} * INTERVAL '1 day'
						)
					)::int AS operations_30,
					COUNT(*) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[1]} * INTERVAL '1 day'
						)
					)::int AS count_60,
					COUNT(DISTINCT scheduled_operation_id) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[1]} * INTERVAL '1 day'
						)
					)::int AS operations_60,
					COUNT(*) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[2]} * INTERVAL '1 day'
						)
					)::int AS count_90,
					COUNT(DISTINCT scheduled_operation_id) FILTER (
						WHERE sample_time >= NOW() - (
							${HISTORICAL_LOOKBACK_WINDOWS_DAYS[2]} * INTERVAL '1 day'
						)
					)::int AS operations_90
				FROM comparable_events
			),
			chosen_window AS (
				SELECT CASE
					WHEN count_30 >= ${HISTORICAL_TARGET_SAMPLE_SIZE}
						AND operations_30 >= ${HISTORICAL_MIN_COMPLETED_OPERATIONS}
						THEN ${HISTORICAL_LOOKBACK_WINDOWS_DAYS[0]}
					WHEN count_60 >= ${HISTORICAL_TARGET_SAMPLE_SIZE}
						AND operations_60 >= ${HISTORICAL_MIN_COMPLETED_OPERATIONS}
						THEN ${HISTORICAL_LOOKBACK_WINDOWS_DAYS[1]}
					WHEN count_90 >= ${HISTORICAL_TARGET_SAMPLE_SIZE}
						AND operations_90 >= ${HISTORICAL_MIN_COMPLETED_OPERATIONS}
						THEN ${HISTORICAL_LOOKBACK_WINDOWS_DAYS[2]}
					ELSE ${HISTORICAL_LOOKBACK_WINDOWS_DAYS[3]}
				END::int AS lookback_days
				FROM window_counts
			),
			ranked_events AS (
				SELECT
					cycle_time,
					sample_time,
					event_organization_id,
					event_machine_id,
					scheduled_operation_id,
					ROW_NUMBER() OVER (
						PARTITION BY scheduled_operation_id
						ORDER BY sample_time DESC
					) AS operation_cycle_rank
				FROM comparable_events
				CROSS JOIN chosen_window
				WHERE sample_time >= NOW() - (lookback_days * INTERVAL '1 day')
			),
			selected_events AS (
				SELECT
					event_organization_id,
					event_machine_id,
					cycle_time,
					sample_time,
					scheduled_operation_id
				FROM ranked_events
				WHERE operation_cycle_rank <= ${HISTORICAL_MAX_CYCLES_PER_OPERATION}
				ORDER BY sample_time DESC
				LIMIT ${HISTORICAL_MAX_SAMPLE_SIZE}
			)
			SELECT
				COUNT(*)::int AS sample_size,
				COUNT(DISTINCT scheduled_operation_id)::int AS completed_operation_sample_size,
				percentile_cont(0.5) WITHIN GROUP (ORDER BY cycle_time) AS median_cycle_time_seconds,
				percentile_cont(0.25) WITHIN GROUP (ORDER BY cycle_time) AS percentile_25_seconds,
				percentile_cont(0.75) WITHIN GROUP (ORDER BY cycle_time) AS percentile_75_seconds,
				MIN(sample_time) AS history_start,
				MAX(sample_time) AS history_end,
				ARRAY_AGG(
					FORMAT(
						'organization_id=%s, machine_id=%s, sample_time=%s',
						event_organization_id,
						event_machine_id,
						sample_time
					)
					ORDER BY sample_time DESC
				) AS part_event_keys,
				ARRAY_AGG(DISTINCT scheduled_operation_id) AS scheduled_operation_ids,
				(SELECT lookback_days FROM chosen_window) AS lookback_days_used
			FROM selected_events
		`) as unknown as HistoricalRow[];

		return summarizeHistoricalComparableRuns(input, row);
	},
});
