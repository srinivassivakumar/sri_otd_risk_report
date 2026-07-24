import { expect, test } from "bun:test";
import { summarizeHistoricalComparableRuns } from "./getHistoricalComparableRuns.js";

const input = {
	organizationId: 3,
	partNo: "EH59000233-001-MC",
	operationNumber: 40,
	operationName: "TURNING",
	machineName: "CNCT-04",
	rework: false,
	targetQuantity: 306,
	ncProgramName: null,
	currentCycleTimeMinutes: 6.45,
};

test("summarizes a deterministic historical cohort with duration terminology inputs", () => {
	const result = summarizeHistoricalComparableRuns(input, {
		sample_size: 222,
		completed_operation_sample_size: 6,
		median_cycle_time_seconds: 184.8,
		percentile_25_seconds: 160,
		percentile_75_seconds: 220,
		history_start: "2026-02-01T00:00:00.000Z",
		history_end: "2026-07-01T00:00:00.000Z",
		lookback_days_used: 60,
	});
	expect(result).toMatchObject({
		sampleSize: 222,
		completedOperationSampleSize: 6,
		currentCycleTimeMinutes: 6.45,
		historicalMedianCycleTimeMinutes: 3.08,
		cycleDurationDifferencePercent: 109.42,
		confidence: "moderate",
		lookbackDaysUsed: 60,
		targetSampleSize: 30,
		maximumSampleSize: 50,
		maximumCyclesPerCompletedOperation: 15,
	});
	expect(result.inclusionCriteria).toEqual(
		expect.arrayContaining([
			"same exact part number",
			"same operation number and operation name",
			"same machine",
			"same rework status",
		]),
	);
	expect(result.unavailableCriteria).toEqual(
		expect.arrayContaining(["material identity", "current NC program"]),
	);
});

test("withholds an invalid or undersized historical comparison", () => {
	const result = summarizeHistoricalComparableRuns(
		{ ...input, currentCycleTimeMinutes: 100 },
		{
			sample_size: 2,
			completed_operation_sample_size: 1,
			median_cycle_time_seconds: 60,
			percentile_25_seconds: 55,
			percentile_75_seconds: 65,
			history_start: "2026-06-01T00:00:00.000Z",
			history_end: "2026-06-02T00:00:00.000Z",
		},
	);
	expect(result.cycleDurationDifferencePercent).toBeNull();
	expect(result.confidence).toBe("none");
	expect(result.exclusionReasons).toEqual(
		expect.arrayContaining([
			"fewer than 8 comparable cycles",
			"current and historical cycle durations failed the unit-plausibility check",
		]),
	);
});

test("withholds a plausible historical comparison until the minimum cohort exists", () => {
	const result = summarizeHistoricalComparableRuns(input, {
		sample_size: 7,
		completed_operation_sample_size: 3,
		median_cycle_time_seconds: 184.8,
		percentile_25_seconds: 160,
		percentile_75_seconds: 220,
		history_start: "2026-06-01T00:00:00.000Z",
		history_end: "2026-06-10T00:00:00.000Z",
		lookback_days_used: 180,
	});
	expect(result.cycleDurationDifferencePercent).toBeNull();
	expect(result.confidence).toBe("none");
	expect(result.exclusionReasons).toContain("fewer than 8 comparable cycles");
});

test("does not present many cycles from one job as many comparable jobs", () => {
	const result = summarizeHistoricalComparableRuns(input, {
		sample_size: 50,
		completed_operation_sample_size: 1,
		median_cycle_time_seconds: 184.8,
		percentile_25_seconds: 160,
		percentile_75_seconds: 220,
		history_start: "2026-06-01T00:00:00.000Z",
		history_end: "2026-06-10T00:00:00.000Z",
		lookback_days_used: 180,
	});
	expect(result.cycleDurationDifferencePercent).toBeNull();
	expect(result.confidence).toBe("none");
	expect(result.exclusionReasons).toContain("fewer than 3 distinct completed operations");
});
