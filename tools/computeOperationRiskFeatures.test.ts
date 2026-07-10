import { test, expect } from "bun:test";
import { computeOperationRiskFeatures } from "./computeOperationRiskFeatures.js";

const now = new Date();
const futureStart = new Date(now.getTime() + 86400000 * 2).toISOString();
const pastStart = new Date(now.getTime() - 86400000 * 3).toISOString();
const deadline = new Date(now.getTime() + 86400000 * 10).toISOString();

const baseInput = {
	operationId: 1,
	targetQuantity: 500,
	plannedFinishDate: deadline,
	estimatedCycleTimeMinutes: 3,
	status: "released",
	hasActiveRun: false,
	upstreamComplete: true,
	unitsProduced: 0,
};

test("past start date with no run: notStarted is true, rates are null", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: pastStart,
			actualStartTime: null,
		},
	});

	expect(result.notStarted).toBe(true);
	expect(result.requiredRate).toBeNull();
	expect(result.actualRate).toBeNull();
	expect(result.projectedFinishDate).toBeNull();
	expect(result.remainingWorkMinutes).toBeNull();
	expect(result.riskFactors).toContain(
		"Operation has not started production yet and is past its planned start date",
	);
	expect(result.riskScore).toBeGreaterThan(0);
});

test("future start date with no run: notStarted is false", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: futureStart,
			actualStartTime: null,
		},
	});

	expect(result.notStarted).toBe(false);
	expect(result.riskFactors).not.toContain(
		"Operation has not started production yet and is past its planned start date",
	);
});

test("past start date with a run: notStarted is false", async () => {
	const actualStart = new Date(now.getTime() - 86400000 * 2).toISOString();

	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: pastStart,
			actualStartTime: actualStart,
			hasActiveRun: true,
			unitsProduced: 200,
		},
	});

	expect(result.notStarted).toBe(false);
	expect(result.requiredRate).not.toBeNull();
	expect(result.actualRate).not.toBeNull();
	expect(result.remainingWorkMinutes).not.toBeNull();
});

test("completed operations return riskLevel none", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: pastStart,
			actualStartTime: null,
			status: "completed",
		},
	});

	expect(result.riskLevel).toBe("none");
	expect(result.riskScore).toBe(0);
	expect(result.notStarted).toBe(false);
});

test("cancelled operations return riskLevel none", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: pastStart,
			actualStartTime: null,
			status: "cancelled",
		},
	});

	expect(result.riskLevel).toBe("none");
	expect(result.riskScore).toBe(0);
	expect(result.notStarted).toBe(false);
});

test("past deadline with no progress returns high risk", async () => {
	const pastDeadline = new Date(now.getTime() - 86400000 * 1).toISOString();

	const result = await computeOperationRiskFeatures.run({
		input: {
			...baseInput,
			plannedStartDate: pastStart,
			plannedFinishDate: pastDeadline,
			actualStartTime: null,
		},
	});

	expect(result.riskLevel).toBe("high");
	expect(result.timeUntilDeadlineMinutes).toBe(0);
	expect(result.riskFactors).toContain("Already past planned finish date");
});
