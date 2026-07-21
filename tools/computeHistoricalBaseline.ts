import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { createDataQualityIssue, type DataQualityIssue } from "./cycleDataQualityIssues.js";
import { classifyCycleBurden, type AcceptedStandardCycle } from "./classifyCycleBurden.js";
import { roundToTwoDecimals, toIso } from "./evidenceUtils.js";

export type HistoricalStability = "insufficient" | "stable" | "variable" | "highly_variable";

export type HistoricalConfidenceLabel = "low" | "medium" | "high";

export type HistoricalRunEvidence = {
	productionRunId: number;
	startedAt: string;
	acceptedStandardCycles: Pick<
		AcceptedStandardCycle,
		"cycleDurationSeconds" | "inferenceSource" | "fallbackSource"
	>[];
	runIssues: DataQualityIssue[];
	invalidCycleCount: number;
	unclassifiedShortCycleCount: number;
};

export type HistoricalBaselineResult = {
	historicalMedianCycleDurationSeconds: number | null;
	usableHistoryRunCount: number;
	usableStandardCycleCount: number;
	variation: {
		minimumSeconds: number | null;
		maximumSeconds: number | null;
		spreadSeconds: number | null;
		lowerQuartileSeconds: number | null;
		upperQuartileSeconds: number | null;
		interquartileRangeSeconds: number | null;
		relativeInterquartileRange: number | null;
		stability: HistoricalStability;
	};
	confidenceScore: number;
	confidenceLabel: HistoricalConfidenceLabel;
	confidenceFactors: string[];
	runs: {
		productionRunId: number;
		startedAt: string;
		acceptedStandardCycleCount: number;
		medianCycleDurationSeconds: number;
		invalidCycleCount: number;
		unclassifiedShortCycleCount: number;
		runIssueCodes: string[];
	}[];
	issues: DataQualityIssue[];
};

type ReferenceRunRow = {
	id: number | string;
	part_no: string;
	operation_number: number | string;
	actual_start_time: Date | string;
};

type PriorRunRow = {
	id: number | string;
	actual_start_time: Date | string;
};

type ClassificationToolResult = {
	classification: {
		acceptedStandardCycles: AcceptedStandardCycle[];
		invalidCycles: unknown[];
		unclassifiedShortCycleBurden: { events: unknown[] };
	};
	runIssues: DataQualityIssue[];
};

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return roundToTwoDecimals(sorted[middle] ?? 0);
	return roundToTwoDecimals(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

function quantile(values: number[], percentile: number): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const position = (sorted.length - 1) * percentile;
	const lowerIndex = Math.floor(position);
	const upperIndex = Math.ceil(position);
	const lower = sorted[lowerIndex] ?? 0;
	const upper = sorted[upperIndex] ?? lower;
	return roundToTwoDecimals(lower + (upper - lower) * (position - lowerIndex));
}

function confidenceLabel(score: number): HistoricalConfidenceLabel {
	if (score >= 0.75) return "high";
	if (score >= 0.45) return "medium";
	return "low";
}

function confidencePenalty(issues: DataQualityIssue[]): number {
	const penaltyByImpact = {
		blocking: 0.2,
		major: 0.1,
		moderate: 0.05,
		minor: 0.02,
	} as const;
	return Math.min(
		0.25,
		issues.reduce((total, issue) => total + penaltyByImpact[issue.confidenceImpact], 0),
	);
}

export function computeHistoricalBaselineFromEvidence(
	partNo: string,
	operationNumber: number,
	history: HistoricalRunEvidence[],
): HistoricalBaselineResult {
	const runs = history.flatMap((run) => {
		const durations = run.acceptedStandardCycles
			.map((cycle) => cycle.cycleDurationSeconds)
			.filter((duration) => Number.isFinite(duration) && duration > 0);
		const runMedian = median(durations);
		if (runMedian == null) return [];
		return [
			{
				productionRunId: run.productionRunId,
				startedAt: run.startedAt,
				acceptedStandardCycleCount: durations.length,
				medianCycleDurationSeconds: runMedian,
				invalidCycleCount: run.invalidCycleCount,
				unclassifiedShortCycleCount: run.unclassifiedShortCycleCount,
				runIssueCodes: [...new Set(run.runIssues.map((issue) => issue.code))],
			},
		];
	});
	const runMedians = runs.map((run) => run.medianCycleDurationSeconds);
	const historicalMedian = median(runMedians);
	const minimum = runMedians.length === 0 ? null : Math.min(...runMedians);
	const maximum = runMedians.length === 0 ? null : Math.max(...runMedians);
	const lowerQuartile = quantile(runMedians, 0.25);
	const upperQuartile = quantile(runMedians, 0.75);
	const spread = minimum == null || maximum == null ? null : roundToTwoDecimals(maximum - minimum);
	const interquartileRange =
		lowerQuartile == null || upperQuartile == null
			? null
			: roundToTwoDecimals(upperQuartile - lowerQuartile);
	const relativeInterquartileRange =
		historicalMedian == null || historicalMedian <= 0 || interquartileRange == null
			? null
			: roundToTwoDecimals(interquartileRange / historicalMedian);
	const stability: HistoricalStability =
		runs.length < 3 || relativeInterquartileRange == null
			? "insufficient"
			: relativeInterquartileRange <= 0.15
				? "stable"
				: relativeInterquartileRange <= 0.3
					? "variable"
					: "highly_variable";
	const issues: DataQualityIssue[] = [];
	if (runs.length < 3) {
		issues.push(
			createDataQualityIssue("limited_history", {
				partNo,
				operationNumber,
				comparableRunCount: runs.length,
				requiredRunCount: 3,
			}),
		);
	}
	if (stability === "highly_variable" && historicalMedian != null && spread != null) {
		issues.push(
			createDataQualityIssue("high_historical_variation", {
				partNo,
				operationNumber,
				comparableRunCount: runs.length,
				medianCycleDurationSeconds: historicalMedian,
				spreadSeconds: spread,
			}),
		);
	}
	const usableCycles = history.flatMap((run) =>
		run.acceptedStandardCycles.filter(
			(cycle) => Number.isFinite(cycle.cycleDurationSeconds) && cycle.cycleDurationSeconds > 0,
		),
	);
	const spindleCycleCount = usableCycles.filter(
		(cycle) => cycle.inferenceSource === "spindle_state" && cycle.fallbackSource == null,
	).length;
	const spindleRatio = usableCycles.length === 0 ? null : spindleCycleCount / usableCycles.length;
	let score =
		runs.length >= 5
			? 0.75
			: runs.length >= 3
				? 0.58
				: runs.length === 2
					? 0.4
					: runs.length === 1
						? 0.25
						: 0;
	const confidenceFactors: string[] = [];
	confidenceFactors.push(
		`${runs.length} usable previous ${runs.length === 1 ? "run" : "runs"} with ${usableCycles.length} accepted STANDARD ${usableCycles.length === 1 ? "cycle" : "cycles"}`,
	);
	if (stability === "stable") {
		score += 0.07;
		confidenceFactors.push("Historical run medians have low variation");
	} else if (stability === "variable") {
		confidenceFactors.push("Historical run medians have moderate variation");
	} else if (stability === "highly_variable") {
		score -= 0.12;
		confidenceFactors.push("Historical run medians vary significantly");
	} else {
		confidenceFactors.push("At least 3 usable runs are required to judge stability");
	}
	if (spindleRatio != null) {
		if (spindleRatio >= 0.8) {
			score += 0.05;
			confidenceFactors.push("Most accepted cycle starts came from spindle-state telemetry");
		} else if (spindleRatio < 0.5) {
			score -= 0.08;
			confidenceFactors.push("Most accepted cycle starts relied on fallback telemetry");
		} else {
			confidenceFactors.push(
				"Accepted cycle starts used a mixture of spindle and fallback telemetry",
			);
		}
	}
	const usableRunIds = new Set(runs.map((run) => run.productionRunId));
	const retainedRunIssues = history
		.filter((run) => usableRunIds.has(run.productionRunId))
		.flatMap((run) => [...new Map(run.runIssues.map((issue) => [issue.code, issue])).values()]);
	const issuePenalty = confidencePenalty(retainedRunIssues);
	if (issuePenalty > 0) {
		score -= issuePenalty;
		confidenceFactors.push(
			`Run-level data-quality issues reduced confidence by ${roundToTwoDecimals(issuePenalty)}`,
		);
	}
	const unexplainedCount = runs.reduce((total, run) => total + run.unclassifiedShortCycleCount, 0);
	if (unexplainedCount > 0) {
		score -= 0.05;
		confidenceFactors.push(`${unexplainedCount} short-cycle events remain unclassified`);
	}
	score = roundToTwoDecimals(Math.max(0, Math.min(1, score)));
	return {
		historicalMedianCycleDurationSeconds: historicalMedian,
		usableHistoryRunCount: runs.length,
		usableStandardCycleCount: usableCycles.length,
		variation: {
			minimumSeconds: minimum,
			maximumSeconds: maximum,
			spreadSeconds: spread,
			lowerQuartileSeconds: lowerQuartile,
			upperQuartileSeconds: upperQuartile,
			interquartileRangeSeconds: interquartileRange,
			relativeInterquartileRange,
			stability,
		},
		confidenceScore: score,
		confidenceLabel: confidenceLabel(score),
		confidenceFactors,
		runs,
		issues,
	};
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

const nullableNumber = v.nullable(v.number());

export const computeHistoricalBaseline = defineTool({
	name: "computeHistoricalBaseline",
	description:
		"Builds a historical cycle-duration baseline and confidence assessment from earlier comparable runs using only accepted STANDARD cycles produced by cycle burden classification.",
	input: v.object({
		organizationId: v.number(),
		productionRunId: v.number(),
		historyLimit: v.optional(v.number()),
	}),
	output: v.object({
		target: v.nullable(
			v.object({
				productionRunId: v.number(),
				partNo: v.string(),
				operationNumber: v.number(),
				startedAt: v.string(),
			}),
		),
		candidatePriorRunCount: v.number(),
		historicalMedianCycleDurationSeconds: nullableNumber,
		usableHistoryRunCount: v.number(),
		usableStandardCycleCount: v.number(),
		variation: v.object({
			minimumSeconds: nullableNumber,
			maximumSeconds: nullableNumber,
			spreadSeconds: nullableNumber,
			lowerQuartileSeconds: nullableNumber,
			upperQuartileSeconds: nullableNumber,
			interquartileRangeSeconds: nullableNumber,
			relativeInterquartileRange: nullableNumber,
			stability: v.union([
				v.literal("insufficient"),
				v.literal("stable"),
				v.literal("variable"),
				v.literal("highly_variable"),
			]),
		}),
		confidenceScore: v.number(),
		confidenceLabel: v.union([v.literal("low"), v.literal("medium"), v.literal("high")]),
		confidenceFactors: v.array(v.string()),
		runs: v.array(
			v.object({
				productionRunId: v.number(),
				startedAt: v.string(),
				acceptedStandardCycleCount: v.number(),
				medianCycleDurationSeconds: v.number(),
				invalidCycleCount: v.number(),
				unclassifiedShortCycleCount: v.number(),
				runIssueCodes: v.array(v.string()),
			}),
		),
		issues: v.array(issueSchema),
	}),
	async run({ input }) {
		const db = getDb();
		const historyLimit = Math.max(1, Math.min(input.historyLimit ?? 20, 50));
		const [referenceRun] = (await db`
			SELECT pr.id, so.part_no, so.operation_number, pr.actual_start_time
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			WHERE pr.id = ${input.productionRunId}
				AND pr.organization_id = ${input.organizationId}
			LIMIT 1
		`) as unknown as ReferenceRunRow[];
		if (!referenceRun) {
			const emptyBaseline = computeHistoricalBaselineFromEvidence("", 0, []);
			return {
				target: null,
				candidatePriorRunCount: 0,
				...emptyBaseline,
				confidenceFactors: ["Target production run was not found for the organization"],
				issues: [],
			};
		}
		const priorRuns = (await db`
			SELECT pr.id, pr.actual_start_time
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			WHERE pr.organization_id = ${input.organizationId}
				AND so.part_no = ${referenceRun.part_no}
				AND so.operation_number = ${referenceRun.operation_number}
				AND pr.id <> ${input.productionRunId}
				AND pr.actual_start_time < ${referenceRun.actual_start_time}
				AND pr.actual_end_time IS NOT NULL
				AND pr.status = 'completed'
			ORDER BY pr.actual_start_time DESC, pr.id DESC
			LIMIT ${historyLimit}
		`) as unknown as PriorRunRow[];
		const history: HistoricalRunEvidence[] = [];
		for (const priorRun of priorRuns) {
			const classified = (await classifyCycleBurden.run({
				input: {
					organizationId: input.organizationId,
					productionRunId: Number(priorRun.id),
				},
			})) as unknown as ClassificationToolResult;
			history.push({
				productionRunId: Number(priorRun.id),
				startedAt: toIso(priorRun.actual_start_time) ?? "",
				acceptedStandardCycles: classified.classification.acceptedStandardCycles,
				runIssues: classified.runIssues,
				invalidCycleCount: classified.classification.invalidCycles.length,
				unclassifiedShortCycleCount:
					classified.classification.unclassifiedShortCycleBurden.events.length,
			});
		}
		return {
			target: {
				productionRunId: Number(referenceRun.id),
				partNo: referenceRun.part_no,
				operationNumber: Number(referenceRun.operation_number),
				startedAt: toIso(referenceRun.actual_start_time) ?? "",
			},
			candidatePriorRunCount: priorRuns.length,
			...computeHistoricalBaselineFromEvidence(
				referenceRun.part_no,
				Number(referenceRun.operation_number),
				history,
			),
		};
	},
});
