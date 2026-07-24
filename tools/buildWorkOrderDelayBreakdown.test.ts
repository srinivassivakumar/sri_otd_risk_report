import { expect, test } from "bun:test";
import { buildWorkOrderDelayBreakdown } from "./buildWorkOrderDelayBreakdown.js";

const base = {
	plannedFinishDate: "2026-07-21T19:00:00.000Z",
	calculationTime: "2026-07-22T19:00:00.000Z",
	projectedFinishDate: "2026-07-24T19:00:00.000Z",
	operationsAreConfirmedSequential: true,
};

test("reconciles accumulated and future exposure exactly", () => {
	const result = buildWorkOrderDelayBreakdown({
		...base,
		operationContributions: [
			{
				scheduledOperationId: 1,
				operationNumber: 40,
				processingHours: 48,
				relationshipConfidence: "high",
			},
		],
	});
	expect(result).toMatchObject({
		accumulatedLatenessHours: 24,
		futureRoutingExposureHours: 48,
		projectedLatenessHours: 72,
		unattributedHours: 0,
		reconciles: true,
	});
});

test("subtracts overlap and does not double-count included unavailability", () => {
	const result = buildWorkOrderDelayBreakdown({
		...base,
		operationContributions: [
			{
				scheduledOperationId: 1,
				operationNumber: 40,
				processingHours: 40,
				waitingHours: 10,
				confirmedUnavailabilityHours: 12,
				unavailabilityIncludedInProjectedFinish: true,
				relationshipConfidence: "moderate",
			},
		],
		overlapAdjustmentHours: 2,
	});
	expect(result.operationContributions[0]?.confirmedUnavailabilityHours).toBe(12);
	expect(result.operationContributions[0]?.contributionHours).toBe(50);
	expect(result.overlapAdjustmentHours).toBe(2);
	expect(result.unattributedHours).toBe(0);
	expect(result.reconciles).toBe(true);
});

test("preserves uncertain parallel exposure as unattributed instead of adding operations", () => {
	const result = buildWorkOrderDelayBreakdown({
		...base,
		operationsAreConfirmedSequential: false,
		operationContributions: [
			{
				scheduledOperationId: 1,
				operationNumber: 40,
				processingHours: 20,
				relationshipConfidence: "low",
			},
			{
				scheduledOperationId: 2,
				operationNumber: 50,
				processingHours: 15,
				relationshipConfidence: "low",
			},
		],
	});
	expect(result.futureRoutingExposureHours).toBe(20);
	expect(result.unattributedHours).toBe(28);
	expect(result.reconciles).toBe(true);
});

test("handles missing contribution values and explicit rounding tolerance", () => {
	const result = buildWorkOrderDelayBreakdown({
		...base,
		projectedFinishDate: "2026-07-22T19:00:36.000Z",
		roundingToleranceHours: 0.02,
		operationContributions: [
			{
				scheduledOperationId: 1,
				operationNumber: 40,
				processingHours: null,
				waitingHours: undefined,
				relationshipConfidence: "low",
			},
		],
	});
	expect(result.projectedLatenessHours).toBe(24.01);
	expect(result.unattributedHours).toBe(0.01);
	expect(result.reconciles).toBe(true);
});
