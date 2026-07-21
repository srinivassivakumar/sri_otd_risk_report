import { expect, test } from "bun:test";
import { createDataQualityIssue } from "./cycleDataQualityIssues.js";
import {
	computeHistoricalBaselineFromEvidence,
	type HistoricalRunEvidence,
} from "./computeHistoricalBaseline.js";

function run(
	productionRunId: number,
	durations: number[],
	options: {
		fallback?: boolean;
		issues?: HistoricalRunEvidence["runIssues"];
		invalidCycleCount?: number;
		unclassifiedShortCycleCount?: number;
	} = {},
): HistoricalRunEvidence {
	return {
		productionRunId,
		startedAt: new Date(Date.UTC(2026, 0, productionRunId)).toISOString(),
		acceptedStandardCycles: durations.map((cycleDurationSeconds) => ({
			cycleDurationSeconds,
			inferenceSource: options.fallback ? "fallback" : "spindle_state",
			fallbackSource: options.fallback ? "sample_time_minus_cycle_time" : null,
		})),
		runIssues: options.issues ?? [],
		invalidCycleCount: options.invalidCycleCount ?? 0,
		unclassifiedShortCycleCount: options.unclassifiedShortCycleCount ?? 0,
	};
}

test("uses one median per usable run and reports stable strong history", () => {
	const result = computeHistoricalBaselineFromEvidence("PART-1", 20, [
		run(1, [2280, 2340, 2400]),
		run(2, [2340, 2400, 2460]),
		run(3, [2400, 2460, 2520]),
		run(4, [2340, 2400, 2460]),
		run(5, [2280, 2400, 2520]),
	]);

	expect(result.historicalMedianCycleDurationSeconds).toBe(2400);
	expect(result.usableHistoryRunCount).toBe(5);
	expect(result.usableStandardCycleCount).toBe(15);
	expect(result.variation).toMatchObject({
		minimumSeconds: 2340,
		maximumSeconds: 2460,
		spreadSeconds: 120,
		stability: "stable",
	});
	expect(result.confidenceScore).toBe(0.87);
	expect(result.confidenceLabel).toBe("high");
	expect(result.issues).toHaveLength(0);
});

test("does not let a run with many cycles dominate the historical median", () => {
	const result = computeHistoricalBaselineFromEvidence("PART-1", 20, [
		run(1, [100, 100, 100, 100, 100, 100, 100]),
		run(2, [200]),
		run(3, [300]),
	]);

	expect(result.runs.map((item) => item.medianCycleDurationSeconds)).toEqual([100, 200, 300]);
	expect(result.historicalMedianCycleDurationSeconds).toBe(200);
});

test("retains valid cycles from a problematic run and reduces confidence", () => {
	const quantityIssue = createDataQualityIssue("quantity_cycle_mismatch", {
		productionRunId: 5,
		quantityProduced: 10,
		standardCycleCount: 8,
		difference: 2,
	});
	const history = [
		run(1, [2380]),
		run(2, [2390]),
		run(3, [2400]),
		run(4, [2410]),
		run(5, [2420], { issues: [quantityIssue], invalidCycleCount: 1 }),
	];
	const result = computeHistoricalBaselineFromEvidence("PART-1", 20, history);

	expect(result.usableHistoryRunCount).toBe(5);
	expect(result.historicalMedianCycleDurationSeconds).toBe(2400);
	expect(result.runs[4]).toMatchObject({
		acceptedStandardCycleCount: 1,
		invalidCycleCount: 1,
		runIssueCodes: ["quantity_cycle_mismatch"],
	});
	expect(result.confidenceScore).toBe(0.82);
	expect(result.confidenceFactors).toContain(
		"Run-level data-quality issues reduced confidence by 0.05",
	);
});

test("excludes runs without accepted cycles and emits limited history", () => {
	const result = computeHistoricalBaselineFromEvidence("PART-2", 30, [run(1, []), run(2, [1200])]);

	expect(result.usableHistoryRunCount).toBe(1);
	expect(result.usableStandardCycleCount).toBe(1);
	expect(result.variation.stability).toBe("insufficient");
	expect(result.confidenceLabel).toBe("low");
	expect(result.issues.map((issue) => issue.code)).toEqual(["limited_history"]);
	expect(result.issues[0]?.evidence).toMatchObject({ comparableRunCount: 1, requiredRunCount: 3 });
});

test("flags highly variable history and penalizes fallback and unexplained activity", () => {
	const result = computeHistoricalBaselineFromEvidence("PART-3", 40, [
		run(1, [100], { fallback: true }),
		run(2, [400], { fallback: true, unclassifiedShortCycleCount: 2 }),
		run(3, [900], { fallback: true }),
		run(4, [1600], { fallback: true }),
		run(5, [2500], { fallback: true }),
	]);

	expect(result.historicalMedianCycleDurationSeconds).toBe(900);
	expect(result.variation.stability).toBe("highly_variable");
	expect(result.confidenceScore).toBe(0.5);
	expect(result.confidenceLabel).toBe("medium");
	expect(result.issues.map((issue) => issue.code)).toEqual(["high_historical_variation"]);
});

test("returns an empty low-confidence baseline when no usable run exists", () => {
	const result = computeHistoricalBaselineFromEvidence("PART-4", 50, []);

	expect(result.historicalMedianCycleDurationSeconds).toBeNull();
	expect(result.variation).toMatchObject({
		minimumSeconds: null,
		maximumSeconds: null,
		stability: "insufficient",
	});
	expect(result.confidenceScore).toBe(0);
	expect(result.confidenceLabel).toBe("low");
	expect(result.issues.map((issue) => issue.code)).toEqual(["limited_history"]);
});
