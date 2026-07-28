import { describe, expect, test } from "bun:test";
import { OTD_RISK_CALCULATION_VERSION } from "../state/otdRiskHistory.js";
import { buildRiskAcceleration } from "./buildAdvancedOtdInsights.js";
import { buildWorkOrderDelayBreakdown } from "./buildWorkOrderDelayBreakdown.js";
import { buildRoutingContext, type RoutingOperation } from "./getRoutingContext.js";
import { buildWorkOrderImpact } from "./getWorkOrderImpact.js";

function operation(
	overrides: Partial<RoutingOperation> &
		Pick<RoutingOperation, "scheduledOperationId" | "operationNumber">,
): RoutingOperation {
	return {
		operationName: "MILLING",
		status: "released",
		machineName: "VMC-21",
		...overrides,
	};
}

describe("routing safety", () => {
	test("does not call a future operation blocked before its planned start", () => {
		const routing = buildRoutingContext(
			[
				operation({
					scheduledOperationId: 1,
					operationNumber: 20,
					plannedStartDate: "2026-07-28T00:00:00.000Z",
					plannedFinishDate: "2026-07-29T00:00:00.000Z",
				}),
				operation({
					scheduledOperationId: 2,
					operationNumber: 30,
					plannedStartDate: "2026-08-01T00:00:00.000Z",
					plannedFinishDate: "2026-08-02T00:00:00.000Z",
				}),
			],
			30,
			new Date("2026-07-27T09:00:00.000Z"),
		);

		expect(routing.blockingUpstreamOperations).toHaveLength(0);
	});

	test("does not infer blocking when planned dates contradict operation-number order", () => {
		const routing = buildRoutingContext(
			[
				operation({
					scheduledOperationId: 1,
					operationNumber: 20,
					plannedStartDate: "2026-08-02T00:00:00.000Z",
					plannedFinishDate: "2026-08-03T00:00:00.000Z",
				}),
				operation({
					scheduledOperationId: 2,
					operationNumber: 30,
					plannedStartDate: "2026-08-01T00:00:00.000Z",
					plannedFinishDate: "2026-08-02T00:00:00.000Z",
				}),
			],
			30,
			new Date("2026-08-01T12:00:00.000Z"),
		);

		expect(routing.blockingUpstreamOperations).toHaveLength(0);
	});

	test("keeps a due operation exposed to a consistent unfinished earlier step", () => {
		const routing = buildRoutingContext(
			[
				operation({
					scheduledOperationId: 1,
					operationNumber: 20,
					plannedStartDate: "2026-07-20T00:00:00.000Z",
					plannedFinishDate: "2026-07-21T00:00:00.000Z",
				}),
				operation({
					scheduledOperationId: 2,
					operationNumber: 30,
					plannedStartDate: "2026-07-22T00:00:00.000Z",
					plannedFinishDate: "2026-07-23T00:00:00.000Z",
				}),
			],
			30,
			new Date("2026-07-22T12:00:00.000Z"),
		);

		expect(routing.blockingUpstreamOperations.map((item) => item.operationNumber)).toEqual([20]);
	});
});

describe("work-order projection safety", () => {
	test("does not serialize unconfirmed operations into a late-hour total", () => {
		const impact = buildWorkOrderImpact(
			"WO-1",
			[
				{
					scheduledOperationId: 1,
					operationNumber: 20,
					plannedStartDate: "2026-07-26T00:00:00.000Z",
					plannedFinishDate: "2026-07-27T00:00:00.000Z",
					projectedFinishDate: "2026-07-29T00:00:00.000Z",
					hoursShort: null,
					severity: "at risk",
					notStarted: true,
				},
				{
					scheduledOperationId: 2,
					operationNumber: 30,
					plannedStartDate: "2026-08-01T00:00:00.000Z",
					plannedFinishDate: "2026-08-02T00:00:00.000Z",
					projectedFinishDate: null,
					hoursShort: null,
				},
			],
			new Date("2026-07-27T00:00:00.000Z"),
		);

		expect(impact.projectedWorkOrderLateHours).toBeNull();
		expect(impact.projectedWorkOrderFinishDate).toBeNull();
		expect(impact.drivingScheduledOperationId).toBe(1);
		expect(impact.routingBasis).toBe("unavailable");
	});

	test("keeps a directly late remaining-production bound without unexplained padding", () => {
		const impact = buildWorkOrderImpact(
			"WO-2",
			[
				{
					scheduledOperationId: 10,
					operationNumber: 40,
					plannedStartDate: "2026-07-17T00:00:00.000Z",
					plannedFinishDate: "2026-07-21T00:00:00.000Z",
					projectedFinishDate: "2026-07-29T12:00:00.000Z",
					hoursShort: 60,
					severity: "at risk",
				},
				{
					scheduledOperationId: 11,
					operationNumber: 70,
					plannedStartDate: "2026-07-21T00:00:00.000Z",
					plannedFinishDate: "2026-07-22T00:00:00.000Z",
					projectedFinishDate: null,
					hoursShort: null,
				},
			],
			new Date("2026-07-27T00:00:00.000Z"),
		);

		expect(impact.projectedWorkOrderLateHours).toBe(180);
		expect(impact.drivingScheduledOperationId).toBe(10);
		expect(impact.counterfactualContributions?.[0]?.recoverableDelayHours).toBe(60);

		const breakdown = buildWorkOrderDelayBreakdown({
			plannedFinishDate: "2026-07-22T00:00:00.000Z",
			calculationTime: "2026-07-27T00:00:00.000Z",
			projectedFinishDate: "2026-07-29T12:00:00.000Z",
			operationsAreConfirmedSequential: false,
			operationContributions: [
				{
					scheduledOperationId: 10,
					operationNumber: 40,
					processingHours: 60,
					relationshipConfidence: "low",
				},
			],
		});
		expect(breakdown.accumulatedLatenessHours).toBe(120);
		expect(breakdown.futureRoutingExposureHours).toBe(60);
		expect(breakdown.unattributedHours).toBe(0);
	});

	test("does not compare forecasts produced by different calculation versions", () => {
		const oldVersion = buildRiskAcceleration({
			workOrderRef: "WO-2",
			currentSnapshotTime: "2026-07-27T09:00:00.000Z",
			currentLateHours: 100,
			history: [
				{
					capturedAt: "2026-07-27T08:00:00.000Z",
					items: [
						{
							workOrderRef: "WO-2",
							projectedLateHours: 200,
							riskScore: 90,
							severity: "at risk",
							drivingScheduledOperationId: 10,
						},
					],
				},
			],
		});
		expect(oldVersion).toBeNull();

		const currentVersion = buildRiskAcceleration({
			workOrderRef: "WO-2",
			currentSnapshotTime: "2026-07-27T09:00:00.000Z",
			currentLateHours: 100,
			history: [
				{
					capturedAt: "2026-07-27T08:00:00.000Z",
					calculationVersion: OTD_RISK_CALCULATION_VERSION,
					items: [
						{
							workOrderRef: "WO-2",
							projectedLateHours: 99,
							riskScore: 90,
							severity: "at risk",
							drivingScheduledOperationId: 10,
						},
					],
				},
			],
		});
		expect(currentVersion?.changeHours).toBe(1);
	});
});
