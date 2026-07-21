import { expect, test } from "bun:test";
import { createDataQualityIssue } from "./cycleDataQualityIssues.js";
import {
	classifyCyclesAndBurdenFromEvidence,
	type BurdenPartEvent,
} from "./classifyCycleBurden.js";
import type { ReconstructedCycleBoundary } from "./reconstructCycleBoundaries.js";

const runStart = "2026-07-06T08:00:00.000Z";
const runEnd = "2026-07-06T10:00:00.000Z";

function sample(sampleTime: string, metricValue: number): { sampleTime: string; metricValue: number } {
	return { sampleTime, metricValue };
}

function part(
	partCount: number,
	sampleTime: string,
	classification = "STANDARD",
	cycleTimeSeconds: number | null = null,
): BurdenPartEvent {
	return { partCount, sampleTime, classification, cycleTimeSeconds };
}

function cycle(
	cycleIndex: number,
	partCount: number,
	cycleStart: string,
	cycleEnd: string,
	options: {
		accepted?: boolean;
		issues?: ReconstructedCycleBoundary["issues"];
		searchBoundary?: string;
	} = {},
): ReconstructedCycleBoundary {
	const accepted = options.accepted ?? true;
	const searchBoundary = options.searchBoundary ?? runStart;
	return {
		productionRunId: 1,
		cycleIndex,
		partCount,
		classification: "STANDARD",
		searchBoundary,
		searchBoundarySource:
			cycleIndex === 1
				? "production_runs.actual_start_time"
				: "previous_accepted_standard_cycle_end",
		previousAcceptedBoundary: searchBoundary,
		cycleStart,
		inferredCycleStart: cycleStart,
		cycleEnd,
		acceptedCycleEnd: accepted ? cycleEnd : null,
		inferenceSource: "spindle_state",
		fallbackSource: null,
		firstActiveSpindleValue: 1,
		nearestPriorSpindleSample: null,
		nearestFollowingSpindleSample: null,
		totalSpindleSamplesInWindow: 0,
		activeSpindleSamplesInWindow: 0,
		inferredCycleDurationSeconds:
			(new Date(cycleEnd).getTime() - new Date(cycleStart).getTime()) / 1000,
		confidenceImpact: accepted ? null : "blocking",
		accepted,
		issues: options.issues ?? [],
	};
}

function invalidShortIssue(cycleStart: string, cycleEnd: string) {
	return createDataQualityIssue("invalid_short_standard_cycle", {
		productionRunId: 1,
		cycleStart,
		cycleEnd,
		cycleDurationSeconds: (new Date(cycleEnd).getTime() - new Date(cycleStart).getTime()) / 1000,
		baselineDurationSeconds: 2400,
		baselineSource: "estimated_plan",
		ratioToBaseline: 0.03,
	});
}

function classify(
	reconstructedCycles: ReconstructedCycleBoundary[],
	partEvents: BurdenPartEvent[],
	_spindleSamples: Array<{ sampleTime: string; metricValue: number }>,
	plannedCycleDurationSeconds: number | null = 2400,
) {
	return classifyCyclesAndBurdenFromEvidence({
		productionRunId: 1,
		runStart,
		runEnd,
		plannedCycleDurationSeconds,
		reconstructedCycles,
		partEvents,
	});
}

test("classifies a one-minute episode before normal production as setup warmup", () => {
	const warmupStart = "2026-07-06T08:01:00.000Z";
	const warmupEnd = "2026-07-06T08:02:00.000Z";
	const result = classify(
		[
			cycle(1, 1, warmupStart, warmupEnd, {
				accepted: false,
				issues: [invalidShortIssue(warmupStart, warmupEnd)],
			}),
			cycle(2, 2, "2026-07-06T08:10:00.000Z", "2026-07-06T08:40:00.000Z"),
		],
		[part(1, warmupEnd), part(2, "2026-07-06T08:40:00.000Z")],
		[
			sample(runStart, 0),
			sample(warmupStart, 1),
			sample(warmupEnd, 0),
			sample("2026-07-06T08:10:00.000Z", 1),
			sample("2026-07-06T08:35:00.000Z", 0),
		],
	);

	expect(result.setupWarmupCandidates).toHaveLength(1);
	expect(result.setupWarmupCandidates[0]).toMatchObject({
		cycleDurationSeconds: 60,
		cycleToPlanRatio: 0.025,
		contextSignals: ["before_first_standard_cycle", "no_normal_production_pattern"],
	});
	expect(result.setupWarmupCandidates[0]?.issue.code).toBe("setup_warmup_candidate");
	expect(result.invalidCycles).toHaveLength(0);
	expect(result.acceptedStandardCycles).toHaveLength(1);
});

test("classifies a one-minute episode between normal cycles as inter-cycle warmup", () => {
	const warmupStart = "2026-07-06T08:31:00.000Z";
	const warmupEnd = "2026-07-06T08:32:00.000Z";
	const result = classify(
		[
			cycle(1, 1, "2026-07-06T08:01:00.000Z", "2026-07-06T08:30:00.000Z"),
			cycle(2, 2, warmupStart, warmupEnd, {
				accepted: false,
				issues: [invalidShortIssue(warmupStart, warmupEnd)],
				searchBoundary: "2026-07-06T08:30:00.000Z",
			}),
			cycle(3, 3, "2026-07-06T08:40:00.000Z", "2026-07-06T09:10:00.000Z", {
				searchBoundary: "2026-07-06T08:30:00.000Z",
			}),
		],
		[part(1, "2026-07-06T08:30:00.000Z"), part(2, warmupEnd), part(3, "2026-07-06T09:10:00.000Z")],
		[
			sample(runStart, 0),
			sample("2026-07-06T08:01:00.000Z", 1),
			sample("2026-07-06T08:25:00.000Z", 0),
			sample(warmupStart, 1),
			sample(warmupEnd, 0),
			sample("2026-07-06T08:40:00.000Z", 1),
			sample("2026-07-06T09:05:00.000Z", 0),
		],
	);

	expect(result.interCycleWarmupCandidates).toHaveLength(1);
	expect(result.interCycleWarmupCandidates[0]).toMatchObject({
		cycleDurationSeconds: 60,
		contextSignals: ["between_standard_cycles", "no_normal_production_pattern"],
	});
	expect(result.acceptedStandardCycles).toHaveLength(2);
});

test("does not classify one minute as warmup when it is not below five percent of plan", () => {
	const shortStart = "2026-07-06T08:01:00.000Z";
	const shortEnd = "2026-07-06T08:02:00.000Z";
	const issue = createDataQualityIssue("invalid_short_standard_cycle", {
		productionRunId: 1,
		cycleStart: shortStart,
		cycleEnd: shortEnd,
		cycleDurationSeconds: 60,
		baselineDurationSeconds: 1200,
		baselineSource: "estimated_plan",
		ratioToBaseline: 0.05,
	});
	const result = classify(
		[
			cycle(1, 1, shortStart, shortEnd, { accepted: false, issues: [issue] }),
			cycle(2, 2, "2026-07-06T08:10:00.000Z", "2026-07-06T08:25:00.000Z"),
		],
		[part(1, shortEnd), part(2, "2026-07-06T08:25:00.000Z")],
		[
			sample(runStart, 0),
			sample(shortStart, 1),
			sample(shortEnd, 0),
			sample("2026-07-06T08:10:00.000Z", 1),
			sample("2026-07-06T08:25:00.000Z", 0),
		],
		1200,
	);

	expect(result.setupWarmupCandidates).toHaveLength(0);
	expect(result.invalidCycles).toHaveLength(1);
});

test("does not classify duration-only evidence as warmup without position context", () => {
	const shortStart = "2026-07-06T08:01:00.000Z";
	const shortEnd = "2026-07-06T08:02:00.000Z";
	const result = classify(
		[
			cycle(1, 1, shortStart, shortEnd, {
				accepted: false,
				issues: [invalidShortIssue(shortStart, shortEnd)],
			}),
		],
		[part(1, shortEnd)],
		[sample(runStart, 0), sample(shortStart, 1), sample(shortEnd, 0)],
	);

	expect(result.setupWarmupCandidates).toHaveLength(0);
	expect(result.interCycleWarmupCandidates).toHaveLength(0);
	expect(result.invalidCycles).toHaveLength(1);
});

test("separates suspicious short cycles as unclassified burden", () => {
	const result = classify(
		[cycle(1, 1, "2026-07-06T08:01:00.000Z", "2026-07-06T08:09:00.000Z")],
		[part(1, "2026-07-06T08:09:00.000Z")],
		[
			sample(runStart, 0),
			sample("2026-07-06T08:01:00.000Z", 1),
			sample("2026-07-06T08:06:00.000Z", 0),
		],
	);

	expect(result.acceptedStandardCycles).toHaveLength(0);
	expect(result.unclassifiedShortCycleBurden.events).toHaveLength(1);
	expect(result.unclassifiedShortCycleBurden.events[0]).toMatchObject({
		cycleDurationSeconds: 480,
		ratioToPlan: 0.2,
		reason: "suspicious_short_cycle",
	});
	expect(result.unclassifiedShortCycleBurden.events[0]?.issue.code).toBe("suspicious_short_cycle");
});

test("separates rework and moves the pace start to the rework boundary fallback", () => {
	const result = classify(
		[cycle(1, 2, "2026-07-06T08:01:00.000Z", "2026-07-06T08:30:00.000Z")],
		[part(1, "2026-07-06T08:05:00.000Z", "REWORK", 240), part(2, "2026-07-06T08:30:00.000Z")],
		[
			sample(runStart, 0),
			sample("2026-07-06T08:01:00.000Z", 1),
			sample("2026-07-06T08:05:00.000Z", 0),
			sample("2026-07-06T08:10:00.000Z", 1),
			sample("2026-07-06T08:30:00.000Z", 0),
		],
	);

	expect(result.reworkBurden).toMatchObject({
		totalElapsedSeconds: 300,
		totalMachineCycleTimeSeconds: 240,
	});
	expect(result.acceptedStandardCycles[0]).toMatchObject({
		originalCycleStart: "2026-07-06T08:01:00.000Z",
		paceCycleStart: "2026-07-06T08:05:00.000Z",
		cycleDurationSeconds: 1500,
		inferenceSource: "fallback",
		fallbackSource: "search_boundary",
		confidenceImpact: "moderate",
	});
});

test("reports boundary fallback when no spindle sample exists after separated burden", () => {
	const result = classify(
		[cycle(1, 2, "2026-07-06T08:01:00.000Z", "2026-07-06T08:30:00.000Z")],
		[part(1, "2026-07-06T08:05:00.000Z", "REWORK", 240), part(2, "2026-07-06T08:30:00.000Z")],
		[
			sample(runStart, 0),
			sample("2026-07-06T08:01:00.000Z", 1),
			sample("2026-07-06T08:05:00.000Z", 0),
		],
	);

	expect(result.acceptedStandardCycles[0]).toMatchObject({
		paceCycleStart: "2026-07-06T08:05:00.000Z",
		inferenceSource: "fallback",
		fallbackSource: "search_boundary",
		confidenceImpact: "moderate",
	});
	expect(result.acceptedStandardCycles[0]?.issues.at(-1)?.code).toBe(
		"spindle_start_inferred_from_fallback",
	);
});

test("revalidates cycle duration after separating burden", () => {
	const result = classify(
		[cycle(1, 2, "2026-07-06T08:01:00.000Z", "2026-07-06T08:30:00.000Z")],
		[part(1, "2026-07-06T08:29:00.000Z", "REWORK", 120), part(2, "2026-07-06T08:30:00.000Z")],
		[
			sample(runStart, 0),
			sample("2026-07-06T08:01:00.000Z", 1),
			sample("2026-07-06T08:29:00.000Z", 0),
		],
	);

	expect(result.acceptedStandardCycles).toHaveLength(0);
	expect(result.invalidCycles).toHaveLength(1);
	expect(result.invalidCycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:29:00.000Z",
		reasonCodes: ["invalid_short_standard_cycle"],
	});
});

test("keeps blocking non-warmup cycles invalid", () => {
	const cycleStart = "2026-07-06T08:10:00.000Z";
	const cycleEnd = "2026-07-06T08:09:00.000Z";
	const issue = createDataQualityIssue("cycle_start_after_cycle_end", {
		productionRunId: 1,
		cycleStart,
		cycleEnd,
	});
	const result = classify(
		[cycle(1, 1, cycleStart, cycleEnd, { accepted: false, issues: [issue] })],
		[part(1, cycleEnd)],
		[],
	);

	expect(result.invalidCycles).toHaveLength(1);
	expect(result.invalidCycles[0]?.reasonCodes).toEqual(["cycle_start_after_cycle_end"]);
	expect(result.acceptedStandardCycles).toHaveLength(0);
});

test("60s reconstructed cycle on 40min plan is a warmup candidate", () => {
	const warmupStart = "2026-07-06T08:01:00.000Z";
	const warmupEnd = "2026-07-06T08:02:00.000Z";
	const result = classify(
		[
			cycle(1, 1, warmupStart, warmupEnd, {
				accepted: false,
				issues: [invalidShortIssue(warmupStart, warmupEnd)],
			}),
			cycle(2, 2, "2026-07-06T08:10:00.000Z", "2026-07-06T08:40:00.000Z"),
		],
		[part(1, warmupEnd), part(2, "2026-07-06T08:40:00.000Z")],
		[],
	);

	expect(result.setupWarmupCandidates).toHaveLength(1);
	expect(result.setupWarmupCandidates[0]).toMatchObject({
		cycleDurationSeconds: 60,
		cycleToPlanRatio: 0.025,
	});
});

test("60s reconstructed cycle on 2min plan is not a warmup candidate", () => {
	const shortStart = "2026-07-06T08:01:00.000Z";
	const shortEnd = "2026-07-06T08:02:00.000Z";
	const issue = createDataQualityIssue("invalid_short_standard_cycle", {
		productionRunId: 1,
		cycleStart: shortStart,
		cycleEnd: shortEnd,
		cycleDurationSeconds: 60,
		baselineDurationSeconds: 120,
		baselineSource: "estimated_plan",
		ratioToBaseline: 0.5,
	});
	const result = classify(
		[
			cycle(1, 1, shortStart, shortEnd, { accepted: false, issues: [issue] }),
			cycle(2, 2, "2026-07-06T08:10:00.000Z", "2026-07-06T08:12:00.000Z"),
		],
		[part(1, shortEnd), part(2, "2026-07-06T08:12:00.000Z")],
		[],
		120,
	);

	expect(result.setupWarmupCandidates).toHaveLength(0);
	expect(result.interCycleWarmupCandidates).toHaveLength(0);
	expect(result.invalidCycles).toHaveLength(1);
});

test("60s spindle-active inside a 30min reconstructed cycle is not warmup", () => {
	const result = classify(
		[cycle(1, 1, "2026-07-06T08:01:00.000Z", "2026-07-06T08:31:00.000Z")],
		[part(1, "2026-07-06T08:31:00.000Z")],
		[],
	);

	expect(result.setupWarmupCandidates).toHaveLength(0);
	expect(result.interCycleWarmupCandidates).toHaveLength(0);
	expect(result.acceptedStandardCycles).toHaveLength(1);
});

test("rework burden summary reports elapsed seconds", () => {
	const result = classify(
		[cycle(1, 2, "2026-07-06T08:10:00.000Z", "2026-07-06T08:30:00.000Z")],
		[part(1, "2026-07-06T08:05:00.000Z", "REWORK", 300), part(2, "2026-07-06T08:30:00.000Z")],
		[],
	);

	expect(result.reworkBurden).toMatchObject({
		totalElapsedSeconds: 300,
		totalMachineCycleTimeSeconds: 300,
	});
	expect(result.summary.reworkSeconds).toBe(300);
});
