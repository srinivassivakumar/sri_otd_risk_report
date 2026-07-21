import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import {
	createDataQualityIssue,
	type CycleStartFallbackSource,
	type DataQualityIssue,
} from "./cycleDataQualityIssues.js";
import { roundToTwoDecimals, toIso } from "./evidenceUtils.js";

export type CyclePartEvent = {
	sampleTime: string;
	partCount: number;
	cycleTimeSeconds: number | null;
	classification: string;
};

export type CycleMetricSample = {
	sampleTime: string;
	metricName: string;
	metricValue: number | null;
	status: string | null;
};

export type CycleAvailabilitySample = {
	sampleTime: string;
	availability: string;
};

export type SpindleSampleEvidence = {
	sampleTime: string;
	metricValue: number | null;
};

export type CycleStartInferenceSource = "spindle_state" | "fallback";

export type CycleSearchBoundarySource =
	| "production_runs.actual_start_time"
	| "previous_accepted_standard_cycle_end";

export type CycleBoundaryIssueCode =
	| "cycle_duration_nonpositive"
	| "cycle_start_after_cycle_end"
	| "no_defensible_cycle_start"
	| "invalid_short_standard_cycle"
	| "spindle_start_inferred_from_fallback";

export type CycleBoundaryIssue = Extract<DataQualityIssue, { code: CycleBoundaryIssueCode }>;

export type QuantityMismatchIssue = Extract<DataQualityIssue, { code: "quantity_cycle_mismatch" }>;

export type ReconstructedCycleBoundary = {
	productionRunId: number;
	cycleIndex: number;
	partCount: number;
	classification: "STANDARD";
	searchBoundary: string;
	searchBoundarySource: CycleSearchBoundarySource;
	previousAcceptedBoundary: string;
	cycleStart: string | null;
	inferredCycleStart: string | null;
	cycleEnd: string;
	acceptedCycleEnd: string | null;
	inferenceSource: CycleStartInferenceSource | null;
	fallbackSource: CycleStartFallbackSource | null;
	firstActiveSpindleValue: number | null;
	nearestPriorSpindleSample: SpindleSampleEvidence | null;
	nearestFollowingSpindleSample: SpindleSampleEvidence | null;
	totalSpindleSamplesInWindow: number;
	activeSpindleSamplesInWindow: number;
	inferredCycleDurationSeconds: number | null;
	confidenceImpact: "moderate" | "blocking" | null;
	accepted: boolean;
	issues: CycleBoundaryIssue[];
};

type ReconstructCycleBoundariesInput = {
	productionRunId: number;
	runStart: string;
	plannedCycleDurationSeconds?: number | null;
	partEvents: CyclePartEvent[];
	metrics: CycleMetricSample[];
	availability: CycleAvailabilitySample[];
};

type StartCandidate = {
	startMs: number;
	inferenceSource: CycleStartInferenceSource;
	fallbackSource: CycleStartFallbackSource | null;
};

type RunRow = {
	id: number;
	actual_start_time: Date | string;
	actual_end_time: Date | string | null;
	quantity_produced: number | string;
	estimated_cycle_time_minutes: number | string | null;
	assigned_machine_id: number | null;
	machine_name: string | null;
	organization_slug: string;
};

type PartEventRow = {
	sample_time: Date | string;
	part_count: number | string;
	cycle_time: number | string | null;
	classification: string;
};

type MetricRow = {
	sample_time: Date | string;
	metric_name: string;
	metric_value: number | string | null;
	status: string | null;
};

type AvailabilityRow = {
	op_date: Date | string;
	availability: string;
};

const cuttingActiveNames = new Set(["cutting_active", "cutting_state"]);
const cuttingCounterNames = new Set(["cutting_counter", "cutting_time"]);
const executionNames = new Set([
	"execution",
	"execution_active",
	"execution_state",
	"running",
	"running_state",
]);

function normalizeName(value: string): string {
	return value.trim().toLowerCase().replace(/[ -]+/g, "_");
}

function isActive(sample: CycleMetricSample): boolean {
	const status = sample.status?.trim().toUpperCase();
	return (
		sample.metricValue === 1 ||
		status === "ACTIVE" ||
		status === "RUNNING" ||
		status === "EXECUTING" ||
		status === "ON"
	);
}

function inWindow(sampleTime: string, startMs: number, endMs: number): boolean {
	const sampleMs = new Date(sampleTime).getTime();
	return sampleMs >= startMs && sampleMs <= endMs;
}

function firstMetric(
	metrics: CycleMetricSample[],
	startMs: number,
	endMs: number,
	predicate: (sample: CycleMetricSample) => boolean,
): CycleMetricSample | null {
	return (
		metrics.find((sample) => inWindow(sample.sampleTime, startMs, endMs) && predicate(sample)) ??
		null
	);
}

function findCuttingMovement(
	metrics: CycleMetricSample[],
	startMs: number,
	endMs: number,
): CycleMetricSample | null {
	const previousValues = new Map<string, number>();
	for (const sample of metrics) {
		const metricName = normalizeName(sample.metricName);
		if (!cuttingCounterNames.has(metricName) || sample.metricValue == null) continue;
		const previousValue = previousValues.get(metricName);
		previousValues.set(metricName, sample.metricValue);
		if (
			previousValue != null &&
			sample.metricValue > previousValue &&
			inWindow(sample.sampleTime, startMs, endMs)
		) {
			return sample;
		}
	}
	return null;
}

function findStartCandidate(
	metrics: CycleMetricSample[],
	availability: CycleAvailabilitySample[],
	startMs: number,
	endMs: number,
	cycleTimeSeconds: number | null,
): StartCandidate {
	const spindle = firstMetric(
		metrics,
		startMs,
		endMs,
		(sample) => normalizeName(sample.metricName) === "spindle_state" && sample.metricValue === 1,
	);
	if (spindle) {
		return {
			startMs: new Date(spindle.sampleTime).getTime(),
			inferenceSource: "spindle_state",
			fallbackSource: null,
		};
	}

	const cuttingActive = firstMetric(
		metrics,
		startMs,
		endMs,
		(sample) => cuttingActiveNames.has(normalizeName(sample.metricName)) && isActive(sample),
	);
	const cuttingMovement = findCuttingMovement(metrics, startMs, endMs);
	const cuttingCandidates = [cuttingActive, cuttingMovement]
		.filter((sample): sample is CycleMetricSample => sample != null)
		.sort((a, b) => new Date(a.sampleTime).getTime() - new Date(b.sampleTime).getTime());
	const cutting = cuttingCandidates[0];
	if (cutting) {
		return {
			startMs: new Date(cutting.sampleTime).getTime(),
			inferenceSource: "fallback",
			fallbackSource: "cutting_signal",
		};
	}

	const execution = firstMetric(
		metrics,
		startMs,
		endMs,
		(sample) => executionNames.has(normalizeName(sample.metricName)) && isActive(sample),
	);
	if (execution) {
		return {
			startMs: new Date(execution.sampleTime).getTime(),
			inferenceSource: "fallback",
			fallbackSource: "execution_signal",
		};
	}

	const activeAvailability = availability.find(
		(sample) =>
			inWindow(sample.sampleTime, startMs, endMs) &&
			normalizeName(sample.availability) === "active",
	);
	if (activeAvailability) {
		return {
			startMs: new Date(activeAvailability.sampleTime).getTime(),
			inferenceSource: "fallback",
			fallbackSource: "availability_active",
		};
	}

	if (cycleTimeSeconds != null && cycleTimeSeconds > 0) {
		const calculatedStartMs = endMs - cycleTimeSeconds * 1000;
		if (calculatedStartMs >= startMs && calculatedStartMs <= endMs) {
			return {
				startMs: calculatedStartMs,
				inferenceSource: "fallback",
				fallbackSource: "sample_time_minus_cycle_time",
			};
		}
	}

	return {
		startMs,
		inferenceSource: "fallback",
		fallbackSource: "search_boundary",
	};
}

function spindleAudit(
	metrics: CycleMetricSample[],
	startMs: number,
	endMs: number,
	inferredStartMs: number,
) {
	const spindleSamples = metrics.filter(
		(sample) =>
			normalizeName(sample.metricName) === "spindle_state" &&
			inWindow(sample.sampleTime, startMs, endMs),
	);
	const allSpindleSamples = metrics.filter(
		(sample) => normalizeName(sample.metricName) === "spindle_state",
	);
	const prior = [...allSpindleSamples]
		.reverse()
		.find((sample) => new Date(sample.sampleTime).getTime() < inferredStartMs);
	const following = allSpindleSamples.find((sample) => {
		const sampleMs = new Date(sample.sampleTime).getTime();
		return sampleMs > inferredStartMs && sampleMs <= endMs;
	});
	const toEvidence = (sample: CycleMetricSample | undefined): SpindleSampleEvidence | null =>
		sample
			? {
					sampleTime: sample.sampleTime,
					metricValue: sample.metricValue,
				}
			: null;
	return {
		firstActiveSpindleValue:
			spindleSamples.find((sample) => sample.metricValue === 1)?.metricValue ?? null,
		nearestPriorSpindleSample: toEvidence(prior),
		nearestFollowingSpindleSample: toEvidence(following),
		totalSpindleSamplesInWindow: spindleSamples.length,
		activeSpindleSamplesInWindow: spindleSamples.filter((sample) => sample.metricValue === 1)
			.length,
	};
}

function invalidDurationBaseline(
	cycleTimeSeconds: number | null,
	plannedCycleDurationSeconds: number | null | undefined,
): { seconds: number; source: "historical" | "estimated_plan" } | null {
	if (plannedCycleDurationSeconds != null && plannedCycleDurationSeconds > 0) {
		return { seconds: plannedCycleDurationSeconds, source: "estimated_plan" };
	}
	if (cycleTimeSeconds != null && cycleTimeSeconds > 0) {
		return { seconds: cycleTimeSeconds, source: "historical" };
	}
	return null;
}

export function createQuantityMismatchIssues(
	productionRunId: number,
	quantityProduced: number,
	standardCycleCount: number,
): QuantityMismatchIssue[] {
	if (quantityProduced === standardCycleCount) return [];
	return [
		createDataQualityIssue("quantity_cycle_mismatch", {
			productionRunId,
			quantityProduced,
			standardCycleCount,
			difference: quantityProduced - standardCycleCount,
		}),
	];
}

export function reconstructCycleBoundariesFromEvidence(
	input: ReconstructCycleBoundariesInput,
): ReconstructedCycleBoundary[] {
	const metrics = [...input.metrics].sort(
		(a, b) => new Date(a.sampleTime).getTime() - new Date(b.sampleTime).getTime(),
	);
	const availability = [...input.availability].sort(
		(a, b) => new Date(a.sampleTime).getTime() - new Date(b.sampleTime).getTime(),
	);
	const partEvents = input.partEvents
		.filter((partEvent) => partEvent.classification.trim().toUpperCase() === "STANDARD")
		.sort((a, b) => new Date(a.sampleTime).getTime() - new Date(b.sampleTime).getTime());
	let previousAcceptedBoundaryMs = new Date(input.runStart).getTime();
	let hasAcceptedStandardCycle = false;
	const cycles: ReconstructedCycleBoundary[] = [];

	for (const [index, partEvent] of partEvents.entries()) {
		const cycleEndMs = new Date(partEvent.sampleTime).getTime();
		const searchBoundary = new Date(previousAcceptedBoundaryMs).toISOString();
		const searchBoundarySource: CycleSearchBoundarySource = hasAcceptedStandardCycle
			? "previous_accepted_standard_cycle_end"
			: "production_runs.actual_start_time";
		const cycleEnd = new Date(cycleEndMs).toISOString();
		const issues: CycleBoundaryIssue[] = [];
		const common = {
			productionRunId: input.productionRunId,
			cycleIndex: index + 1,
			partCount: partEvent.partCount,
			classification: "STANDARD" as const,
			searchBoundary,
			searchBoundarySource,
			previousAcceptedBoundary: searchBoundary,
			cycleEnd,
		};

		if (cycleEndMs <= previousAcceptedBoundaryMs) {
			issues.push(
				createDataQualityIssue("cycle_duration_nonpositive", {
					productionRunId: input.productionRunId,
					cycleEnd,
					previousAcceptedBoundary: searchBoundary,
					cycleDurationSeconds: roundToTwoDecimals(
						(cycleEndMs - previousAcceptedBoundaryMs) / 1000,
					),
				}),
			);
			cycles.push({
				...common,
				cycleStart: null,
				inferredCycleStart: null,
				acceptedCycleEnd: null,
				inferenceSource: null,
				fallbackSource: null,
				firstActiveSpindleValue: null,
				nearestPriorSpindleSample: null,
				nearestFollowingSpindleSample: null,
				totalSpindleSamplesInWindow: 0,
				activeSpindleSamplesInWindow: 0,
				inferredCycleDurationSeconds: null,
				confidenceImpact: "blocking",
				accepted: false,
				issues,
			});
			continue;
		}

		const candidate = findStartCandidate(
			metrics,
			availability,
			previousAcceptedBoundaryMs,
			cycleEndMs,
			partEvent.cycleTimeSeconds,
		);
		const cycleStart = new Date(candidate.startMs).toISOString();
		const audit = spindleAudit(metrics, previousAcceptedBoundaryMs, cycleEndMs, candidate.startMs);

		if (candidate.startMs > cycleEndMs) {
			issues.push(
				createDataQualityIssue("cycle_start_after_cycle_end", {
					productionRunId: input.productionRunId,
					cycleStart,
					cycleEnd,
				}),
			);
			cycles.push({
				...common,
				cycleStart,
				inferredCycleStart: cycleStart,
				acceptedCycleEnd: null,
				inferenceSource: candidate.inferenceSource,
				fallbackSource: candidate.fallbackSource,
				...audit,
				inferredCycleDurationSeconds: null,
				confidenceImpact: "blocking",
				accepted: false,
				issues,
			});
			continue;
		}

		if (candidate.fallbackSource) {
			issues.push(
				createDataQualityIssue("spindle_start_inferred_from_fallback", {
					productionRunId: input.productionRunId,
					cycleEnd,
					previousAcceptedBoundary: searchBoundary,
					inferredCycleStart: cycleStart,
					fallbackUsed: candidate.fallbackSource,
				}),
			);
		}

		const inferredCycleDurationSeconds = roundToTwoDecimals(
			(cycleEndMs - candidate.startMs) / 1000,
		);
		const baseline = invalidDurationBaseline(
			partEvent.cycleTimeSeconds,
			input.plannedCycleDurationSeconds,
		);
		const invalidDuration =
			baseline != null && inferredCycleDurationSeconds < baseline.seconds * 0.1;

		if (invalidDuration && baseline) {
			issues.push(
				createDataQualityIssue("invalid_short_standard_cycle", {
					productionRunId: input.productionRunId,
					cycleStart,
					cycleEnd,
					cycleDurationSeconds: inferredCycleDurationSeconds,
					baselineDurationSeconds: baseline.seconds,
					baselineSource: baseline.source,
					ratioToBaseline: roundToTwoDecimals(inferredCycleDurationSeconds / baseline.seconds),
				}),
			);
		}

		const accepted = !invalidDuration;
		cycles.push({
			...common,
			cycleStart,
			inferredCycleStart: cycleStart,
			acceptedCycleEnd: accepted ? cycleEnd : null,
			inferenceSource: candidate.inferenceSource,
			fallbackSource: candidate.fallbackSource,
			...audit,
			inferredCycleDurationSeconds,
			confidenceImpact: invalidDuration ? "blocking" : candidate.fallbackSource ? "moderate" : null,
			accepted,
			issues,
		});
		if (accepted) {
			previousAcceptedBoundaryMs = cycleEndMs;
			hasAcceptedStandardCycle = true;
		}
	}

	return cycles;
}

const fallbackSourceSchema = v.union([
	v.literal("cutting_signal"),
	v.literal("execution_signal"),
	v.literal("availability_active"),
	v.literal("sample_time_minus_cycle_time"),
	v.literal("search_boundary"),
]);

const spindleSampleSchema = v.object({
	sampleTime: v.string(),
	metricValue: v.nullable(v.number()),
});

const issueSchema = v.object({
	code: v.string(),
	severity: v.union([
		v.literal("critical"),
		v.literal("high"),
		v.literal("medium"),
		v.literal("low"),
	]),
	scope: v.union([
		v.literal("cycle"),
		v.literal("run"),
		v.literal("downtime_event"),
		v.literal("history"),
		v.literal("operation"),
	]),
	confidenceImpact: v.union([
		v.literal("blocking"),
		v.literal("major"),
		v.literal("moderate"),
		v.literal("minor"),
	]),
	analysisEffect: v.union([
		v.literal("exclude_affected_cycle"),
		v.literal("use_with_reduced_confidence"),
		v.literal("informational"),
	]),
	businessMeaning: v.string(),
	evidence: v.record(v.string(), v.unknown()),
});

const cycleSchema = v.object({
	productionRunId: v.number(),
	cycleIndex: v.number(),
	partCount: v.number(),
	classification: v.literal("STANDARD"),
	searchBoundary: v.string(),
	searchBoundarySource: v.union([
		v.literal("production_runs.actual_start_time"),
		v.literal("previous_accepted_standard_cycle_end"),
	]),
	previousAcceptedBoundary: v.string(),
	cycleStart: v.nullable(v.string()),
	inferredCycleStart: v.nullable(v.string()),
	cycleEnd: v.string(),
	acceptedCycleEnd: v.nullable(v.string()),
	inferenceSource: v.nullable(v.union([v.literal("spindle_state"), v.literal("fallback")])),
	fallbackSource: v.nullable(fallbackSourceSchema),
	firstActiveSpindleValue: v.nullable(v.number()),
	nearestPriorSpindleSample: v.nullable(spindleSampleSchema),
	nearestFollowingSpindleSample: v.nullable(spindleSampleSchema),
	totalSpindleSamplesInWindow: v.number(),
	activeSpindleSamplesInWindow: v.number(),
	inferredCycleDurationSeconds: v.nullable(v.number()),
	confidenceImpact: v.nullable(v.union([v.literal("moderate"), v.literal("blocking")])),
	accepted: v.boolean(),
	issues: v.array(issueSchema),
});

export const reconstructCycleBoundaries = defineTool({
	name: "reconstructCycleBoundaries",
	description:
		"Reconstructs STANDARD cycle boundaries for one production run from narrow telemetry windows and returns audit evidence plus cycle and run quality issues.",
	input: v.object({
		organizationId: v.number(),
		productionRunId: v.number(),
	}),
	output: v.object({
		run: v.nullable(
			v.object({
				productionRunId: v.number(),
				runStart: v.string(),
				runEnd: v.nullable(v.string()),
				quantityProduced: v.number(),
				standardCycleCount: v.number(),
				plannedCycleDurationSeconds: v.nullable(v.number()),
				machineId: v.nullable(v.number()),
				machineName: v.nullable(v.string()),
				machineKey: v.nullable(v.string()),
			}),
		),
		cycles: v.array(cycleSchema),
		runIssues: v.array(issueSchema),
	}),
	async run({ input }) {
		const db = getDb();
		const [run] = (await db`
			SELECT
				pr.id,
				pr.actual_start_time,
				pr.actual_end_time,
				pr.quantity_produced,
				so.estimated_cycle_time_minutes,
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
			WHERE pr.id = ${input.productionRunId}
				AND pr.organization_id = ${input.organizationId}
			LIMIT 1
		`) as unknown as RunRow[];

		if (!run) return { run: null, cycles: [], runIssues: [] };

		const partEventRows = (await db`
			SELECT sample_time, part_count, cycle_time, classification
			FROM part_events
			WHERE production_run_id = ${input.productionRunId}
				AND organization_id = ${run.organization_slug}
				AND classification = 'STANDARD'
			ORDER BY sample_time, part_count
		`) as unknown as PartEventRow[];

		const partEvents: CyclePartEvent[] = partEventRows.map((row) => ({
			sampleTime: toIso(row.sample_time) ?? "",
			partCount: Number(row.part_count),
			cycleTimeSeconds: row.cycle_time == null ? null : Number(row.cycle_time),
			classification: row.classification,
		}));
		const machineKey = run.machine_name;
		const metrics: CycleMetricSample[] = [];
		const availability: CycleAvailabilitySample[] = [];
		let searchBoundary = toIso(run.actual_start_time) ?? "";

		if (machineKey) {
			for (const partEvent of partEvents) {
				const [queriedMetricRows, queriedAvailabilityRows, priorSpindleRows] = await Promise.all([
					db`
						SELECT sample_time, metric_name, metric_value, status
						FROM metrics
						WHERE organization_id = ${run.organization_slug}
							AND machine_id = ${machineKey}
							AND sample_time >= ${searchBoundary}
							AND sample_time <= ${partEvent.sampleTime}
							AND LOWER(REPLACE(REPLACE(metric_name, ' ', '_'), '-', '_')) IN (
								'spindle_state',
								'cutting_active',
								'cutting_state',
								'cutting_counter',
								'cutting_time',
								'execution',
								'execution_active',
								'execution_state',
								'running',
								'running_state'
							)
						ORDER BY sample_time, metric_name
					`,
					db`
						SELECT op_date, availability
						FROM metrics_availability_15s
						WHERE organization_id = ${run.organization_slug}
							AND machine_id = ${machineKey}
							AND op_date >= ${searchBoundary}
							AND op_date <= ${partEvent.sampleTime}
						ORDER BY op_date
					`,
					db`
						SELECT sample_time, metric_name, metric_value, status
						FROM metrics
						WHERE organization_id = ${run.organization_slug}
							AND machine_id = ${machineKey}
							AND sample_time < ${searchBoundary}
							AND LOWER(REPLACE(REPLACE(metric_name, ' ', '_'), '-', '_')) = 'spindle_state'
						ORDER BY sample_time DESC
						LIMIT 1
					`,
				]);
				metrics.push(
					...(
						[
							...(queriedMetricRows as unknown as MetricRow[]),
							...(priorSpindleRows as unknown as MetricRow[]),
						] as MetricRow[]
					).map((row) => ({
						sampleTime: toIso(row.sample_time) ?? "",
						metricName: row.metric_name,
						metricValue: row.metric_value == null ? null : Number(row.metric_value),
						status: row.status,
					})),
				);
				availability.push(
					...(queriedAvailabilityRows as unknown as AvailabilityRow[]).map((row) => ({
						sampleTime: toIso(row.op_date) ?? "",
						availability: row.availability,
					})),
				);
				searchBoundary = partEvent.sampleTime;
			}
		}

		const runStart = toIso(run.actual_start_time) ?? "";
		const plannedCycleDurationSeconds =
			run.estimated_cycle_time_minutes == null
				? null
				: Number(run.estimated_cycle_time_minutes) * 60;
		const quantityProduced = Number(run.quantity_produced);
		const uniqueMetrics = [
			...new Map(
				metrics.map((sample) => [
					`${sample.sampleTime}|${sample.metricName}|${sample.metricValue}|${sample.status}`,
					sample,
				]),
			).values(),
		];
		const uniqueAvailability = [
			...new Map(
				availability.map((sample) => [`${sample.sampleTime}|${sample.availability}`, sample]),
			).values(),
		];
		const cycles = reconstructCycleBoundariesFromEvidence({
			productionRunId: input.productionRunId,
			runStart,
			plannedCycleDurationSeconds,
			partEvents,
			metrics: uniqueMetrics,
			availability: uniqueAvailability,
		});

		return {
			run: {
				productionRunId: Number(run.id),
				runStart,
				runEnd: toIso(run.actual_end_time),
				quantityProduced,
				standardCycleCount: partEvents.length,
				plannedCycleDurationSeconds,
				machineId: run.assigned_machine_id == null ? null : Number(run.assigned_machine_id),
				machineName: run.machine_name,
				machineKey,
			},
			cycles,
			runIssues: createQuantityMismatchIssues(
				input.productionRunId,
				quantityProduced,
				partEvents.length,
			),
		};
	},
});
