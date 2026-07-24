import { expect, test } from "bun:test";
import {
	buildFactoryRippleMap,
	buildProbabilisticFinishWindow,
	buildRiskAcceleration,
	buildScheduleAssumptionChallenge,
} from "./buildAdvancedOtdInsights.js";
import { summarizeHistoricalComparableRuns } from "./getHistoricalComparableRuns.js";

const historical = summarizeHistoricalComparableRuns(
	{
		organizationId: 3,
		partNo: "PART-1",
		operationNumber: 40,
		operationName: "TURNING",
		machineName: "CNCT-04",
		rework: false,
		targetQuantity: 100,
		ncProgramName: "P1",
		currentCycleTimeMinutes: 6,
	},
	{
		sample_size: 24,
		completed_operation_sample_size: 6,
		median_cycle_time_seconds: 300,
		percentile_25_seconds: 240,
		percentile_75_seconds: 420,
		history_start: "2026-06-01T00:00:00.000Z",
		history_end: "2026-07-20T00:00:00.000Z",
		lookback_days_used: 60,
	},
);

test("deduplicates factory ripple exposure across routing and machine windows", () => {
	const result = buildFactoryRippleMap({
		drivingScheduledOperationId: 10,
		currentWorkOrderRef: "WO-1",
		downstreamOperations: [
			{ scheduledOperationId: 20, operationNumber: 50 },
			{ scheduledOperationId: 30, operationNumber: 60 },
		],
		machineContention: {
			machineId: 4,
			machineName: "CNCT-04",
			otherOpenOperations: [],
			overlappingOperations: [
				{
					scheduledOperationId: 20,
					workOrderRef: "WO-1",
					partNo: "PART-1",
					operationNumber: 50,
					operationName: "TURNING",
					plannedStartDate: "2026-07-24T10:00:00.000Z",
					plannedFinishDate: "2026-07-24T12:00:00.000Z",
					status: "pending",
				},
				{
					scheduledOperationId: 40,
					workOrderRef: "WO-2",
					partNo: "PART-2",
					operationNumber: 10,
					operationName: "TURNING",
					plannedStartDate: "2026-07-24T10:00:00.000Z",
					plannedFinishDate: "2026-07-24T12:00:00.000Z",
					status: "pending",
				},
			],
		},
		routingConfidence: "moderate",
	});

	expect(result).toMatchObject({
		totalExposedOperations: 3,
		downstreamScheduledOperationIds: [20, 30],
		downstreamOperationNumbers: [50, 60],
		sameMachineOperationIds: [20, 40],
		affectedWorkOrderRefs: ["WO-2"],
	});
});

test("calculates risk acceleration from the latest earlier snapshot", () => {
	const result = buildRiskAcceleration({
		workOrderRef: "WO-1",
		currentSnapshotTime: "2026-07-24T12:00:00.000Z",
		currentLateHours: 14,
		history: [
			{
				capturedAt: "2026-07-24T10:00:00.000Z",
				items: [
					{
						workOrderRef: "WO-1",
						projectedLateHours: 10,
						riskScore: 80,
						severity: "at risk",
						drivingScheduledOperationId: 10,
					},
				],
			},
		],
	});

	expect(result).toMatchObject({
		changeHours: 4,
		elapsedHours: 2,
		changePerElapsedHour: 2,
		direction: "worsening",
	});
});

test("builds a bounded finish window from qualified historical variation", () => {
	const result = buildProbabilisticFinishWindow({
		plannedFinishDate: "2026-07-24T12:00:00.000Z",
		projectedFinishDate: "2026-07-24T14:00:00.000Z",
		remainingQuantity: 10,
		selectedCycleTimeMinutes: 6,
		historical,
		routingConfidence: "high",
	});

	expect(result).not.toBeNull();
	expect(result?.estimatedMissProbabilityPercent).toBeGreaterThanOrEqual(0);
	expect(result?.estimatedMissProbabilityPercent).toBeLessThanOrEqual(100);
	expect(new Date(result?.optimisticFinishDate ?? 0).getTime()).toBeLessThan(
		new Date(result?.pessimisticFinishDate ?? 0).getTime(),
	);
	expect(result?.confidence).toBe("low");
});

test("challenges a plan only when its cycle is materially faster than qualified history", () => {
	const result = buildScheduleAssumptionChallenge({
		plannedCycleTimeMinutes: 3,
		historical,
	});

	expect(result).toMatchObject({
		plannedCycleTimeMinutes: 3,
		historicalMedianCycleTimeMinutes: 5,
		plannedCycleShorterThanMedianPercent: 40,
		sampleSize: 24,
		confidence: "moderate",
	});
	expect(
		buildScheduleAssumptionChallenge({
			plannedCycleTimeMinutes: 4.5,
			historical,
		}),
	).toBeNull();
});
