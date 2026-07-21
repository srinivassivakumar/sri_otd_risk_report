import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import {
	createDataQualityIssue,
	type DataQualityIssue,
	type WarmupContextSignal,
} from "./cycleDataQualityIssues.js";
import { overlapMinutes, roundToFourDecimals, roundToTwoDecimals, toIso } from "./evidenceUtils.js";
import {
	createQuantityMismatchIssues,
	reconstructCycleBoundaries,
	type ReconstructedCycleBoundary,
} from "./reconstructCycleBoundaries.js";

export type BurdenPartEvent = {
	sampleTime: string;
	partCount: number;
	classification: string;
	cycleTimeSeconds: number | null;
};

export type AcceptedStandardCycle = {
	productionRunId: number;
	cycleIndex: number;
	partCount: number;
	originalCycleStart: string;
	paceCycleStart: string;
	cycleEnd: string;
	cycleDurationSeconds: number;
	inferenceSource: ReconstructedCycleBoundary["inferenceSource"];
	fallbackSource: ReconstructedCycleBoundary["fallbackSource"];
	confidenceImpact: ReconstructedCycleBoundary["confidenceImpact"];
	issues: DataQualityIssue[];
};

export type InvalidClassifiedCycle = {
	productionRunId: number;
	cycleIndex: number;
	partCount: number;
	cycleStart: string | null;
	cycleEnd: string;
	reasonCodes: string[];
	issues: DataQualityIssue[];
};

export type WarmupCandidate = {
	productionRunId: number;
	cycleIndex: number;
	partCount: number;
	cycleStart: string;
	cycleEnd: string;
	cycleDurationSeconds: number;
	plannedCycleDurationSeconds: number;
	cycleToPlanRatio: number;
	contextSignals: WarmupContextSignal[];
	issue: DataQualityIssue;
};

export type ReworkBurdenEvent = {
	productionRunId: number;
	partCount: number;
	start: string;
	end: string;
	elapsedSeconds: number;
	machineCycleTimeSeconds: number | null;
};

export type UnclassifiedShortCycle = {
	productionRunId: number;
	cycleIndex: number;
	partCount: number;
	cycleStart: string;
	cycleEnd: string;
	cycleDurationSeconds: number;
	plannedCycleDurationSeconds: number;
	ratioToPlan: number;
	reason: "suspicious_short_cycle" | "warmup_duration_without_context";
	issue: DataQualityIssue;
};

export type CycleBurdenClassification = {
	acceptedStandardCycles: AcceptedStandardCycle[];
	invalidCycles: InvalidClassifiedCycle[];
	setupWarmupCandidates: WarmupCandidate[];
	interCycleWarmupCandidates: WarmupCandidate[];
	reworkBurden: {
		events: ReworkBurdenEvent[];
		totalElapsedSeconds: number;
		totalMachineCycleTimeSeconds: number;
	};
	unclassifiedShortCycleBurden: {
		events: UnclassifiedShortCycle[];
		totalElapsedSeconds: number;
	};
	summary: {
		acceptedStandardCycleCount: number;
		invalidCycleCount: number;
		setupWarmupCount: number;
		interCycleWarmupCount: number;
		reworkEventCount: number;
		unclassifiedShortCycleCount: number;
		usableStandardCycleSeconds: number;
		setupWarmupSeconds: number;
		interCycleWarmupSeconds: number;
		reworkSeconds: number;
		unclassifiedShortCycleSeconds: number;
	};
};

type ClassifyCycleBurdenInput = {
	productionRunId: number;
	runStart: string;
	runEnd: string;
	plannedCycleDurationSeconds: number | null;
	reconstructedCycles: ReconstructedCycleBoundary[];
	partEvents: BurdenPartEvent[];
};

type RunRow = {
	id: number;
	actual_start_time: Date | string;
	actual_end_time: Date | string | null;
	assigned_machine_id: number | null;
	machine_name: string | null;
	organization_slug: string;
	estimated_cycle_time_minutes: number | string | null;
	quantity_produced: number | string;
};

type PartEventRow = {
	sample_time: Date | string;
	part_count: number | string;
	classification: string;
	cycle_time: number | string | null;
};

type CycleFeature = {
	cycle: ReconstructedCycleBoundary;
	cycleStart: string;
	cycleDurationSeconds: number;
	cycleToPlanRatio: number | null;
	rawCycleToPlanRatio: number | null;
	warmupTimeMatch: boolean;
	suspiciousShort: boolean;
	blockingIssues: DataQualityIssue[];
};

function timeMs(value: string): number {
	return new Date(value).getTime();
}

function sum(values: number[]): number {
	return roundToTwoDecimals(values.reduce((total, value) => total + value, 0));
}

function matchingPartEvent(
	cycle: ReconstructedCycleBoundary,
	partEvents: BurdenPartEvent[],
): BurdenPartEvent | null {
	return (
		partEvents.find(
			(event) =>
				event.classification.toUpperCase() === "STANDARD" &&
				event.partCount === cycle.partCount &&
				timeMs(event.sampleTime) === timeMs(cycle.cycleEnd),
		) ?? null
	);
}

function createCycleFeatures(input: ClassifyCycleBurdenInput): CycleFeature[] {
	return input.reconstructedCycles.map((cycle) => {
		const cycleStart = cycle.inferredCycleStart ?? cycle.searchBoundary;
		const cycleDurationSeconds = roundToTwoDecimals(
			Math.max(0, (timeMs(cycle.cycleEnd) - timeMs(cycleStart)) / 1000),
		);
		const rawCycleToPlanRatio =
			input.plannedCycleDurationSeconds != null && input.plannedCycleDurationSeconds > 0
				? cycleDurationSeconds / input.plannedCycleDurationSeconds
				: null;
		const cycleToPlanRatio =
			rawCycleToPlanRatio == null ? null : roundToFourDecimals(rawCycleToPlanRatio);
		const warmupTimeMatch =
			cycleDurationSeconds >= 48 &&
			cycleDurationSeconds <= 72 &&
			rawCycleToPlanRatio != null &&
			rawCycleToPlanRatio < 0.05;
		const suspiciousShort = rawCycleToPlanRatio != null && rawCycleToPlanRatio < 0.25;
		const blockingIssues = cycle.issues.filter((issue) => issue.confidenceImpact === "blocking");
		return {
			cycle,
			cycleStart,
			cycleDurationSeconds,
			cycleToPlanRatio,
			rawCycleToPlanRatio,
			warmupTimeMatch,
			suspiciousShort,
			blockingIssues,
		};
	});
}

function reworkBurdenEvents(input: ClassifyCycleBurdenInput): ReworkBurdenEvent[] {
	const ordered = [...input.partEvents].sort((a, b) => timeMs(a.sampleTime) - timeMs(b.sampleTime));
	let previousBoundary = input.runStart;
	const events: ReworkBurdenEvent[] = [];

	for (const event of ordered) {
		if (event.classification.toUpperCase() === "REWORK") {
			const start =
				timeMs(event.sampleTime) > timeMs(previousBoundary) ? previousBoundary : event.sampleTime;
			const elapsedSeconds = roundToTwoDecimals(
				Math.max(0, (timeMs(event.sampleTime) - timeMs(start)) / 1000),
			);
			events.push({
				productionRunId: input.productionRunId,
				partCount: event.partCount,
				start,
				end: event.sampleTime,
				elapsedSeconds,
				machineCycleTimeSeconds: event.cycleTimeSeconds,
			});
		}
		if (timeMs(event.sampleTime) > timeMs(previousBoundary)) previousBoundary = event.sampleTime;
	}

	return events;
}

function warmupCandidate(
	input: ClassifyCycleBurdenInput,
	feature: CycleFeature,
	contextSignals: WarmupContextSignal[],
	code: "setup_warmup_candidate" | "inter_cycle_warmup_candidate",
): WarmupCandidate {
	const plannedCycleDurationSeconds = input.plannedCycleDurationSeconds ?? 0;
	const cycleToPlanRatio = roundToFourDecimals(
		feature.cycleDurationSeconds / plannedCycleDurationSeconds,
	);
	const evidence = {
		productionRunId: input.productionRunId,
		cycleStart: feature.cycleStart,
		cycleEnd: feature.cycle.cycleEnd,
		cycleDurationSeconds: feature.cycleDurationSeconds,
		plannedCycleDurationSeconds,
		cycleToPlanRatio,
		contextSignals,
	};
	const issue =
		code === "setup_warmup_candidate"
			? createDataQualityIssue("setup_warmup_candidate", evidence)
			: createDataQualityIssue("inter_cycle_warmup_candidate", evidence);
	return {
		productionRunId: input.productionRunId,
		cycleIndex: feature.cycle.cycleIndex,
		partCount: feature.cycle.partCount,
		cycleStart: feature.cycleStart,
		cycleEnd: feature.cycle.cycleEnd,
		cycleDurationSeconds: feature.cycleDurationSeconds,
		plannedCycleDurationSeconds,
		cycleToPlanRatio,
		contextSignals,
		issue,
	};
}

function unclassifiedShortCycle(
	input: ClassifyCycleBurdenInput,
	feature: CycleFeature,
	reason: UnclassifiedShortCycle["reason"],
): UnclassifiedShortCycle {
	const plannedCycleDurationSeconds = input.plannedCycleDurationSeconds ?? 0;
	const ratioToPlan = roundToFourDecimals(
		feature.cycleDurationSeconds / plannedCycleDurationSeconds,
	);
	const issue = createDataQualityIssue("suspicious_short_cycle", {
		productionRunId: input.productionRunId,
		cycleStart: feature.cycleStart,
		cycleEnd: feature.cycle.cycleEnd,
		cycleDurationSeconds: feature.cycleDurationSeconds,
		baselineDurationSeconds: plannedCycleDurationSeconds,
		baselineSource: "estimated_plan",
		ratioToBaseline: ratioToPlan,
	});
	return {
		productionRunId: input.productionRunId,
		cycleIndex: feature.cycle.cycleIndex,
		partCount: feature.cycle.partCount,
		cycleStart: feature.cycleStart,
		cycleEnd: feature.cycle.cycleEnd,
		cycleDurationSeconds: feature.cycleDurationSeconds,
		plannedCycleDurationSeconds,
		ratioToPlan,
		reason,
		issue,
	};
}

export function classifyCyclesAndBurdenFromEvidence(
	input: ClassifyCycleBurdenInput,
): CycleBurdenClassification {
	const features = createCycleFeatures(input);
	const reworkEvents = reworkBurdenEvents(input);
	const normalFeatureIndexes = features
		.map((feature, index) => ({ feature, index }))
		.filter(
			({ feature }) =>
				feature.blockingIssues.length === 0 && !feature.warmupTimeMatch && !feature.suspiciousShort,
		)
		.map(({ index }) => index);
	const firstNormalIndex = normalFeatureIndexes[0] ?? null;
	const acceptedStandardCycles: AcceptedStandardCycle[] = [];
	const invalidCycles: InvalidClassifiedCycle[] = [];
	const setupWarmupCandidates: WarmupCandidate[] = [];
	const interCycleWarmupCandidates: WarmupCandidate[] = [];
	const unclassifiedEvents: UnclassifiedShortCycle[] = [];
	let classifiedBoundary = input.runStart;

	for (const [index, feature] of features.entries()) {
		const hasNormalBefore = normalFeatureIndexes.some((normalIndex) => normalIndex < index);
		const hasNormalAfter = normalFeatureIndexes.some((normalIndex) => normalIndex > index);
		const standardEvent = matchingPartEvent(feature.cycle, input.partEvents);
		const previousStandardEvent = [...input.partEvents]
			.filter(
				(event) =>
					event.classification.toUpperCase() === "STANDARD" &&
					timeMs(event.sampleTime) < timeMs(feature.cycle.cycleEnd),
			)
			.sort((a, b) => timeMs(b.sampleTime) - timeMs(a.sampleTime))[0];
		const partCountDidNotAdvance =
			standardEvent != null &&
			previousStandardEvent != null &&
			standardEvent.partCount <= previousStandardEvent.partCount;
		const adjacentWarmup = features.some(
			(other, otherIndex) =>
				otherIndex !== index && Math.abs(otherIndex - index) === 1 && other.warmupTimeMatch,
		);
		const setupContext =
			feature.warmupTimeMatch && firstNormalIndex != null && index < firstNormalIndex;
		const interCycleContext = feature.warmupTimeMatch && hasNormalBefore && hasNormalAfter;

		if (setupContext || interCycleContext) {
			const contextSignals: WarmupContextSignal[] = [
				setupContext ? "before_first_standard_cycle" : "between_standard_cycles",
				"no_normal_production_pattern",
			];
			if (partCountDidNotAdvance) contextSignals.push("part_count_did_not_advance");
			if (adjacentWarmup) contextSignals.push("repeated_short_cluster");
			const candidate = warmupCandidate(
				input,
				feature,
				contextSignals,
				setupContext ? "setup_warmup_candidate" : "inter_cycle_warmup_candidate",
			);
			if (setupContext) setupWarmupCandidates.push(candidate);
			else interCycleWarmupCandidates.push(candidate);
			if (timeMs(feature.cycle.cycleEnd) > timeMs(classifiedBoundary)) {
				classifiedBoundary = feature.cycle.cycleEnd;
			}
			continue;
		}

		if (feature.blockingIssues.length > 0) {
			invalidCycles.push({
				productionRunId: input.productionRunId,
				cycleIndex: feature.cycle.cycleIndex,
				partCount: feature.cycle.partCount,
				cycleStart: feature.cycle.inferredCycleStart,
				cycleEnd: feature.cycle.cycleEnd,
				reasonCodes: feature.blockingIssues.map((issue) => issue.code),
				issues: feature.cycle.issues,
			});
			if (timeMs(feature.cycle.cycleEnd) > timeMs(classifiedBoundary)) {
				classifiedBoundary = feature.cycle.cycleEnd;
			}
			continue;
		}

		if (feature.suspiciousShort && input.plannedCycleDurationSeconds != null) {
			unclassifiedEvents.push(
				unclassifiedShortCycle(
					input,
					feature,
					feature.warmupTimeMatch ? "warmup_duration_without_context" : "suspicious_short_cycle",
				),
			);
			if (timeMs(feature.cycle.cycleEnd) > timeMs(classifiedBoundary)) {
				classifiedBoundary = feature.cycle.cycleEnd;
			}
			continue;
		}

		const interveningRework = reworkEvents.filter(
			(event) =>
				timeMs(event.end) > timeMs(classifiedBoundary) &&
				timeMs(event.end) < timeMs(feature.cycle.cycleEnd),
		);
		const lastReworkEnd = interveningRework
			.map((event) => event.end)
			.sort((a, b) => timeMs(b) - timeMs(a))[0];
		const paceFloor =
			lastReworkEnd && timeMs(lastReworkEnd) > timeMs(classifiedBoundary)
				? lastReworkEnd
				: classifiedBoundary;
		let paceCycleStart = feature.cycleStart;
		let paceInferenceSource = feature.cycle.inferenceSource;
		let paceFallbackSource = feature.cycle.fallbackSource;
			let paceConfidenceImpact = feature.cycle.confidenceImpact;
			const paceIssues: DataQualityIssue[] = [...feature.cycle.issues];
			if (timeMs(paceCycleStart) < timeMs(paceFloor)) {
				paceCycleStart = paceFloor;
				paceInferenceSource = "fallback";
				paceFallbackSource = "search_boundary";
				paceConfidenceImpact = "moderate";
				paceIssues.push(
					createDataQualityIssue("spindle_start_inferred_from_fallback", {
						productionRunId: input.productionRunId,
						cycleEnd: feature.cycle.cycleEnd,
						previousAcceptedBoundary: paceFloor,
						inferredCycleStart: paceFloor,
						fallbackUsed: "search_boundary",
					}),
				);
			}
		const cycleDurationSeconds = roundToTwoDecimals(
			Math.max(0, (timeMs(feature.cycle.cycleEnd) - timeMs(paceCycleStart)) / 1000),
		);
		if (input.plannedCycleDurationSeconds != null && input.plannedCycleDurationSeconds > 0) {
			const adjustedRatio = cycleDurationSeconds / input.plannedCycleDurationSeconds;
			if (adjustedRatio < 0.1) {
				const invalidIssue = createDataQualityIssue("invalid_short_standard_cycle", {
					productionRunId: input.productionRunId,
					cycleStart: paceCycleStart,
					cycleEnd: feature.cycle.cycleEnd,
					cycleDurationSeconds,
					baselineDurationSeconds: input.plannedCycleDurationSeconds,
					baselineSource: "estimated_plan",
					ratioToBaseline: roundToFourDecimals(adjustedRatio),
				});
				invalidCycles.push({
					productionRunId: input.productionRunId,
					cycleIndex: feature.cycle.cycleIndex,
					partCount: feature.cycle.partCount,
					cycleStart: paceCycleStart,
					cycleEnd: feature.cycle.cycleEnd,
					reasonCodes: [invalidIssue.code],
					issues: [...paceIssues, invalidIssue],
				});
				classifiedBoundary = feature.cycle.cycleEnd;
				continue;
			}
			if (adjustedRatio < 0.25) {
				unclassifiedEvents.push(
					unclassifiedShortCycle(
						input,
						{
							...feature,
							cycleStart: paceCycleStart,
							cycleDurationSeconds,
							cycleToPlanRatio: roundToFourDecimals(adjustedRatio),
							rawCycleToPlanRatio: adjustedRatio,
						},
						"suspicious_short_cycle",
					),
				);
				classifiedBoundary = feature.cycle.cycleEnd;
				continue;
			}
		}
		acceptedStandardCycles.push({
			productionRunId: input.productionRunId,
			cycleIndex: feature.cycle.cycleIndex,
			partCount: feature.cycle.partCount,
			originalCycleStart: feature.cycleStart,
			paceCycleStart,
			cycleEnd: feature.cycle.cycleEnd,
			cycleDurationSeconds,
			inferenceSource: paceInferenceSource,
			fallbackSource: paceFallbackSource,
			confidenceImpact: paceConfidenceImpact,
			issues: paceIssues,
		});
		classifiedBoundary = feature.cycle.cycleEnd;
	}

	const reworkElapsed = sum(reworkEvents.map((event) => event.elapsedSeconds));
	const reworkMachine = sum(reworkEvents.map((event) => event.machineCycleTimeSeconds ?? 0));
	const unclassifiedElapsed = sum(unclassifiedEvents.map((event) => event.cycleDurationSeconds));

	return {
		acceptedStandardCycles,
		invalidCycles,
		setupWarmupCandidates,
		interCycleWarmupCandidates,
		reworkBurden: {
			events: reworkEvents,
			totalElapsedSeconds: reworkElapsed,
			totalMachineCycleTimeSeconds: reworkMachine,
		},
		unclassifiedShortCycleBurden: {
			events: unclassifiedEvents,
			totalElapsedSeconds: unclassifiedElapsed,
		},
		summary: {
			acceptedStandardCycleCount: acceptedStandardCycles.length,
			invalidCycleCount: invalidCycles.length,
			setupWarmupCount: setupWarmupCandidates.length,
			interCycleWarmupCount: interCycleWarmupCandidates.length,
			reworkEventCount: reworkEvents.length,
			unclassifiedShortCycleCount: unclassifiedEvents.length,
			usableStandardCycleSeconds: sum(
				acceptedStandardCycles.map((cycle) => cycle.cycleDurationSeconds),
			),
			setupWarmupSeconds: sum(
				setupWarmupCandidates.map((candidate) => candidate.cycleDurationSeconds),
			),
			interCycleWarmupSeconds: sum(
				interCycleWarmupCandidates.map((candidate) => candidate.cycleDurationSeconds),
			),
			reworkSeconds: reworkElapsed,
			unclassifiedShortCycleSeconds: unclassifiedElapsed,
		},
	};
}

type DowntimeEventRow = {
	id: number | string;
	start_time: Date | string;
	end_time: Date | string | null;
};

type OverlappingRunRow = {
	id: number | string;
	actual_start_time: Date | string;
	actual_end_time: Date | string | null;
};

async function detectDowntimeLinkageIssues(
	db: ReturnType<typeof getDb>,
	organizationId: number,
	machineId: number,
	productionRunId: number,
	runStart: string,
	runEnd: string,
): Promise<DataQualityIssue[]> {
	const nullRunEvents = (await db`
		SELECT de.id, de.start_time, de.end_time
		FROM downtime_events de
		WHERE de.organization_id = ${organizationId}
			AND de.machine_id = ${machineId}
			AND de.production_run_id IS NULL
			AND de.start_time < ${runEnd}
			AND COALESCE(de.end_time, NOW()) > ${runStart}
	`) as unknown as DowntimeEventRow[];

	if (nullRunEvents.length === 0) return [];

	const issues: DataQualityIssue[] = [];
	for (const de of nullRunEvents) {
		const deEnd = de.end_time ? toIso(de.end_time) : new Date().toISOString();
		if (!deEnd) continue;

		const overlappingRuns = (await db`
			SELECT pr.id, pr.actual_start_time, pr.actual_end_time
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			WHERE pr.organization_id = ${organizationId}
				AND so.assigned_machine_id = ${machineId}
				AND pr.actual_start_time < ${deEnd}
				AND COALESCE(pr.actual_end_time, NOW()) > ${de.start_time}
		`) as unknown as OverlappingRunRow[];

		if (overlappingRuns.length === 1) {
			issues.push(
				createDataQualityIssue("downtime_missing_run_link", {
					downtimeEventId: Number(de.id),
					machineId,
					inferredProductionRunId: productionRunId,
					overlapMinutes: overlapMinutes(de.start_time, deEnd, runStart, runEnd),
				}),
			);
		} else if (overlappingRuns.length > 1) {
			issues.push(
				createDataQualityIssue("downtime_ambiguous_run_link", {
					downtimeEventId: Number(de.id),
					machineId,
					candidates: overlappingRuns.map((run) => {
						const runEndStr = run.actual_end_time ? toIso(run.actual_end_time) : new Date().toISOString();
						return {
							productionRunId: Number(run.id),
							overlapMinutes: overlapMinutes(
								de.start_time,
								deEnd,
								run.actual_start_time,
								runEndStr ?? new Date().toISOString(),
							),
						};
					}),
				}),
			);
		}
	}

	return issues;
}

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

const contextSignalSchema = v.union([
	v.literal("before_first_standard_cycle"),
	v.literal("between_standard_cycles"),
	v.literal("no_manual_quantity_increase"),
	v.literal("part_count_did_not_advance"),
	v.literal("repeated_short_cluster"),
	v.literal("no_normal_production_pattern"),
]);

const warmupSchema = v.object({
	productionRunId: v.number(),
	cycleIndex: v.number(),
	partCount: v.number(),
	cycleStart: v.string(),
	cycleEnd: v.string(),
	cycleDurationSeconds: v.number(),
	plannedCycleDurationSeconds: v.number(),
	cycleToPlanRatio: v.number(),
	contextSignals: v.array(contextSignalSchema),
	issue: issueSchema,
});

const classificationSchema = v.object({
	acceptedStandardCycles: v.array(
		v.object({
			productionRunId: v.number(),
			cycleIndex: v.number(),
			partCount: v.number(),
			originalCycleStart: v.string(),
			paceCycleStart: v.string(),
			cycleEnd: v.string(),
			cycleDurationSeconds: v.number(),
			inferenceSource: v.nullable(v.union([v.literal("spindle_state"), v.literal("fallback")])),
				fallbackSource: v.nullable(
					v.union([
						v.literal("cutting_signal"),
						v.literal("sample_time_minus_cycle_time"),
						v.literal("search_boundary"),
					]),
			),
			confidenceImpact: v.nullable(v.union([v.literal("moderate"), v.literal("blocking")])),
			issues: v.array(issueSchema),
		}),
	),
	invalidCycles: v.array(
		v.object({
			productionRunId: v.number(),
			cycleIndex: v.number(),
			partCount: v.number(),
			cycleStart: v.nullable(v.string()),
			cycleEnd: v.string(),
			reasonCodes: v.array(v.string()),
			issues: v.array(issueSchema),
		}),
	),
	setupWarmupCandidates: v.array(warmupSchema),
	interCycleWarmupCandidates: v.array(warmupSchema),
	reworkBurden: v.object({
		events: v.array(
			v.object({
				productionRunId: v.number(),
				partCount: v.number(),
				start: v.string(),
				end: v.string(),
				elapsedSeconds: v.number(),
				machineCycleTimeSeconds: v.nullable(v.number()),
			}),
		),
		totalElapsedSeconds: v.number(),
		totalMachineCycleTimeSeconds: v.number(),
	}),
	unclassifiedShortCycleBurden: v.object({
		events: v.array(
			v.object({
				productionRunId: v.number(),
				cycleIndex: v.number(),
				partCount: v.number(),
				cycleStart: v.string(),
				cycleEnd: v.string(),
				cycleDurationSeconds: v.number(),
				plannedCycleDurationSeconds: v.number(),
				ratioToPlan: v.number(),
				reason: v.union([
					v.literal("suspicious_short_cycle"),
					v.literal("warmup_duration_without_context"),
				]),
				issue: issueSchema,
			}),
		),
		totalElapsedSeconds: v.number(),
	}),
	summary: v.object({
		acceptedStandardCycleCount: v.number(),
		invalidCycleCount: v.number(),
		setupWarmupCount: v.number(),
		interCycleWarmupCount: v.number(),
		reworkEventCount: v.number(),
		unclassifiedShortCycleCount: v.number(),
		usableStandardCycleSeconds: v.number(),
		setupWarmupSeconds: v.number(),
		interCycleWarmupSeconds: v.number(),
		reworkSeconds: v.number(),
		unclassifiedShortCycleSeconds: v.number(),
	}),
});

export const classifyCycleBurden = defineTool({
	name: "classifyCycleBurden",
	description:
		"Classifies reconstructed cycles into usable STANDARD production, invalid cycles, setup or inter-cycle warmup candidates, rework burden, and unclassified short-cycle burden.",
	input: v.object({
		organizationId: v.number(),
		productionRunId: v.number(),
	}),
	output: v.object({
		run: v.nullable(
			v.object({
				productionRunId: v.number(),
				runStart: v.string(),
				runEnd: v.string(),
				machineId: v.nullable(v.number()),
				machineName: v.nullable(v.string()),
				plannedCycleDurationSeconds: v.nullable(v.number()),
				quantityProduced: v.number(),
			}),
		),
		classification: classificationSchema,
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
				so.assigned_machine_id,
				so.estimated_cycle_time_minutes,
				m.name AS machine_name,
				o.slug AS organization_slug
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			JOIN organizations o ON o.id = pr.organization_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE pr.id = ${input.productionRunId}
				AND pr.organization_id = ${input.organizationId}
			LIMIT 1
		`) as unknown as RunRow[];

		const emptyClassification = classifyCyclesAndBurdenFromEvidence({
			productionRunId: input.productionRunId,
			runStart: new Date(0).toISOString(),
			runEnd: new Date(0).toISOString(),
			plannedCycleDurationSeconds: null,
			reconstructedCycles: [],
			partEvents: [],
		});
		if (!run) {
			return { run: null, classification: emptyClassification, runIssues: [] };
		}

		const partEventRows = (await db`
			SELECT sample_time, part_count, classification, cycle_time
			FROM part_events
			WHERE production_run_id = ${input.productionRunId}
				AND organization_id = ${run.organization_slug}
			ORDER BY sample_time, part_count
		`) as unknown as PartEventRow[];
		const partEvents: BurdenPartEvent[] = partEventRows.map((row) => ({
			sampleTime: toIso(row.sample_time) ?? "",
			partCount: Number(row.part_count),
			classification: row.classification,
			cycleTimeSeconds: row.cycle_time == null ? null : Number(row.cycle_time),
		}));
		const runStart = toIso(run.actual_start_time) ?? "";
		const latestEventEnd = partEvents.at(-1)?.sampleTime;
		const actualRunEnd = toIso(run.actual_end_time);
		const runEnd = new Date(
			Math.max(
				timeMs(runStart),
				actualRunEnd ? timeMs(actualRunEnd) : 0,
				latestEventEnd ? timeMs(latestEventEnd) : 0,
			),
		).toISOString();
		const reconstructed = await reconstructCycleBoundaries.run({ input });
		const plannedCycleDurationSeconds =
			run.estimated_cycle_time_minutes == null
				? null
				: Number(run.estimated_cycle_time_minutes) * 60;
		const classification = classifyCyclesAndBurdenFromEvidence({
			productionRunId: input.productionRunId,
			runStart,
			runEnd,
			plannedCycleDurationSeconds,
			reconstructedCycles: reconstructed.cycles as ReconstructedCycleBoundary[],
			partEvents,
		});
		const runIssues: DataQualityIssue[] = [
			...(reconstructed.runIssues.filter(
				(issue) =>
					issue.code !== "quantity_cycle_mismatch" &&
					issue.code !== "severe_quantity_cycle_mismatch",
			) as DataQualityIssue[]),
			...createQuantityMismatchIssues(
				input.productionRunId,
				Number(run.quantity_produced),
				classification.acceptedStandardCycles.length,
			),
		];

		if (run.assigned_machine_id != null) {
			const downtimeLinkageIssues = await detectDowntimeLinkageIssues(
				db,
				input.organizationId,
				Number(run.assigned_machine_id),
				input.productionRunId,
				runStart,
				runEnd,
			);
			runIssues.push(...downtimeLinkageIssues);
		}

		return {
			run: {
				productionRunId: Number(run.id),
				runStart,
				runEnd,
				machineId: run.assigned_machine_id == null ? null : Number(run.assigned_machine_id),
				machineName: run.machine_name,
				plannedCycleDurationSeconds,
				quantityProduced: Number(run.quantity_produced),
			},
			classification,
			runIssues,
		};
	},
});
