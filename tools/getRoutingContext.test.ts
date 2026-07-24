import { expect, test } from "bun:test";
import { buildRoutingContext, type RoutingOperation } from "./getRoutingContext.js";

const operations: RoutingOperation[] = [
	{
		scheduledOperationId: 1,
		operationNumber: 40,
		operationName: "Turning",
		status: "released",
		machineName: "CNCT-04",
		plannedStartDate: "2026-07-20T06:00:00.000Z",
		plannedFinishDate: "2026-07-21T18:00:00.000Z",
	},
	{
		scheduledOperationId: 2,
		operationNumber: 50,
		operationName: "Turning",
		status: "released",
		machineName: "CNCT-02",
		plannedStartDate: "2026-07-19T06:00:00.000Z",
		plannedFinishDate: "2026-07-20T18:00:00.000Z",
		actualStartTime: "2026-07-20T06:30:00.000Z",
		quantityProduced: 4,
	},
];

test("marks operation-number routing as inferred and discloses contradictions", () => {
	const result = buildRoutingContext(operations, 40);
	expect(result.relationshipConfidence).toBe("low");
	expect(result.hasContradictoryScheduleEvidence).toBe(true);
	expect(result.relationships[0]).toMatchObject({
		basis: "operation number",
		evidenceLevel: "inferred",
		confidence: "low",
		mayRunInParallel: true,
		targetHasStarted: true,
		missingRelationships: ["confirmed predecessor relationship"],
	});
	expect(result.relationships[0]?.contradictions).toHaveLength(3);
});

test("uses high confidence only for a confirmed predecessor relationship", () => {
	const confirmed = operations.map((operation) =>
		operation.operationNumber === 50 ? { ...operation, confirmedPredecessorIds: [1] } : operation,
	);
	const result = buildRoutingContext(confirmed, 40);
	expect(result.relationships[0]).toMatchObject({
		basis: "confirmed predecessor",
		evidenceLevel: "proven",
		confidence: "high",
		missingRelationships: [],
	});
});
