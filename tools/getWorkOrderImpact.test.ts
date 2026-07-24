import { expect, test } from "bun:test";
import { buildWorkOrderImpact } from "./getWorkOrderImpact.js";

test("forward-schedules a work order and identifies the controlling delay", () => {
	const impact = buildWorkOrderImpact(
		"WO-1",
		[
			{
				scheduledOperationId: 10,
				operationNumber: 10,
				plannedStartDate: "2026-07-23T08:00:00.000Z",
				plannedFinishDate: "2026-07-23T10:00:00.000Z",
				projectedFinishDate: "2026-07-23T13:00:00.000Z",
				hoursShort: 3,
				severity: "at risk",
			},
			{
				scheduledOperationId: 20,
				operationNumber: 20,
				plannedStartDate: "2026-07-23T10:00:00.000Z",
				plannedFinishDate: "2026-07-23T12:00:00.000Z",
				projectedFinishDate: "2026-07-23T12:00:00.000Z",
				hoursShort: 0,
			},
		],
		new Date("2026-07-23T09:00:00.000Z"),
	);

	expect(impact).toMatchObject({
		workOrderRef: "WO-1",
		drivingScheduledOperationId: 10,
		drivingOperationImpactHours: 3,
		projectedWorkOrderFinishDate: "2026-07-23T15:00:00.000Z",
		projectedWorkOrderLateHours: 3,
		flaggedOperationCount: 1,
		routingBasis: "operation sequence",
		relationshipStrength: "inferred",
	});
	expect(impact.projectedOperations?.[1]).toMatchObject({
		scheduledOperationId: 20,
		projectedStartDate: "2026-07-23T13:00:00.000Z",
		propagatedDelayHours: 3,
	});
	expect(impact.counterfactualContributions).toEqual(
		expect.arrayContaining([
			expect.objectContaining({
				scheduledOperationId: 10,
				operationNumber: 10,
				recoverableDelayHours: 3,
				restoredToPlanFinishDate: "2026-07-23T12:00:00.000Z",
			}),
		]),
	);
});

test("uses elapsed planned-start delay for not-started operations", () => {
	const impact = buildWorkOrderImpact(
		"WO-2",
		[
			{
				scheduledOperationId: 30,
				operationNumber: 10,
				plannedStartDate: "2026-07-23T08:00:00.000Z",
				plannedFinishDate: "2026-07-23T10:00:00.000Z",
				projectedFinishDate: null,
				hoursShort: null,
				notStarted: true,
				severity: "at risk",
			},
		],
		new Date("2026-07-23T11:00:00.000Z"),
	);

	expect(impact.projectedWorkOrderFinishDate).toBe("2026-07-23T13:00:00.000Z");
	expect(impact.projectedWorkOrderLateHours).toBe(3);
});
