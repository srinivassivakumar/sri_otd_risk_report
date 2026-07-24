import { expect, test } from "bun:test";
import { applyLlmRiskNarratives } from "./applyLlmRiskNarratives.js";
import type { OtdRiskReportRow } from "./generateOtdRiskHtml.js";
import type { OtdRiskNarrativeEvidence } from "./generateOtdRiskReport.js";

const row: OtdRiskReportRow = {
	scheduledOperationId: 7,
	machineId: 2,
	machineName: "VMC-2",
	severity: "at risk",
	explanation: "Deterministic fallback.",
	workOrderRef: "WO-7",
	partNo: "PART-7",
	operationName: "Milling",
	plannedFinishDate: "2026-07-22T12:00:00.000Z",
	projectedFinishDate: "2026-07-23T00:00:00.000Z",
};

const evidence: OtdRiskNarrativeEvidence = {
	scheduledOperationId: 7,
	workOrderRef: "WO-7",
	partNo: "PART-7",
	operationName: "Milling",
	operationNumber: 20,
	machineName: "VMC-2",
	severity: "at risk",
	notStarted: false,
	upstreamBlocked: true,
	hoursShort: 12.47,
	upcomingUnavailabilityHours: 0,
	cycleTimeSource: "observed",
	targetQuantity: 10,
	quantityProduced: 2,
	actualStartTime: "2026-07-22T10:00:00.000Z",
	requiredRate: 4,
	actualRate: 2,
	remainingAvailableHours: 2,
	plannedFinishDate: "2026-07-22T12:00:00.000Z",
	projectedFinishDate: "2026-07-23T00:00:00.000Z",
	remainingQuantity: 8,
	requiredCycleTimeMinutes: 15,
	currentCycleTimeMinutes: 30,
	paceGapPercent: 50,
	actualDowntimeMinutes: 0,
	setupDurationMinutes: 0,
	estimatedSetupTimeMinutes: 0,
	setupOverrunHours: 0,
	spindleTimeMinutes: 0,
	cuttingTimeMinutes: 0,
	dataQualityIssues: [],
	routing: {
		upstreamOperations: [],
		blockingUpstreamOperations: [],
		downstreamOperations: [],
		openDownstreamOperations: [],
		isEarliestOpenStep: true,
		relationships: [],
		hasConfirmedDependencies: false,
		hasContradictoryScheduleEvidence: false,
		relationshipConfidence: "moderate",
	},
	machineContention: null,
	historicalComparison: null,
	downtimeSignals: [],
	workOrderImpact: {
		workOrderRef: "WO-7",
		drivingScheduledOperationId: 7,
		plannedWorkOrderFinishDate: "2026-07-22T12:00:00.000Z",
		projectedWorkOrderFinishDate: "2026-07-23T00:00:00.000Z",
		projectedWorkOrderLateHours: 12,
		flaggedOperationCount: 1,
	},
	isEarliestRiskyOpenStep: true,
	rootCauseEvidence: [],
};

test("applies a valid model-authored narrative", () => {
	const result = applyLlmRiskNarratives(
		[row],
		[evidence],
		[
			{
				scheduledOperationId: 7,
				explanation:
					"A blocked upstream step places this operation at risk. At its present pace, the projected shortfall is 12.47 hours.",
			},
		],
	);
	expect(result.llmNarratives).toBe(1);
	expect(result.fallbackNarratives).toBe(0);
	expect(result.rows[0]?.explanation).toContain("blocked upstream step");
});

test("rejects invented numbers and recommendations", () => {
	const invented = applyLlmRiskNarratives(
		[row],
		[evidence],
		[{ scheduledOperationId: 7, explanation: "The upstream step is blocked by 18 hours." }],
	);
	expect(invented.rows[0]?.explanation).toBe("Deterministic fallback.");
	expect(invented.rejected[0]?.reason).toContain("unsupported number 18");

	const recommendation = applyLlmRiskNarratives(
		[row],
		[evidence],
		[{ scheduledOperationId: 7, explanation: "The upstream chain is blocked. Reschedule it." }],
	);
	expect(recommendation.fallbackNarratives).toBe(1);
	expect(recommendation.rejected[0]?.reason).toContain("recommends an intervention");
});

test("falls back when a model omits an operation", () => {
	const result = applyLlmRiskNarratives([row], [evidence], []);
	expect(result.llmNarratives).toBe(0);
	expect(result.fallbackNarratives).toBe(1);
	expect(result.rows[0]?.explanation).toBe("Deterministic fallback.");
});
