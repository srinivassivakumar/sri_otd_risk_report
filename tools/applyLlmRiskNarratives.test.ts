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
	severity: "at risk",
	notStarted: false,
	upstreamBlocked: true,
	hoursShort: 12.47,
	upcomingUnavailabilityHours: 0,
	cycleTimeSource: "observed",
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
