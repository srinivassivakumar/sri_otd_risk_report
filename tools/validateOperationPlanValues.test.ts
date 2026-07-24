import { expect, test } from "bun:test";
import { validateOperationPlanValueInput } from "./validateOperationPlanValues.js";

const validPlan = {
	scheduledOperationId: 10,
	targetQuantity: 20,
	plannedStartDate: "2026-07-24T06:00:00.000Z",
	plannedFinishDate: "2026-07-24T18:00:00.000Z",
	estimatedCycleTimeMinutes: 20,
	estimatedSetupTimeMinutes: 30,
	assignedMachineId: 4,
};

test("accepts a coherent operation plan", () => {
	const result = validateOperationPlanValueInput(validPlan);
	expect(result.status).toBe("valid");
	expect(result.projectionAllowedFromPlan).toBe(true);
	expect(result.impliedLoadHours).toBe(7.17);
});

test("withholds an implausible cycle unit from plan-based projection", () => {
	const result = validateOperationPlanValueInput({
		...validPlan,
		estimatedCycleTimeMinutes: 600,
	});
	expect(result.status).toBe("unit_uncertain");
	expect(result.projectionAllowedFromPlan).toBe(false);
	expect(result.checks.some((check) => check.code === "load_window_consistency")).toBe(true);
});

test("rejects a reversed planning window", () => {
	const result = validateOperationPlanValueInput({
		...validPlan,
		plannedFinishDate: "2026-07-24T05:00:00.000Z",
	});
	expect(result.status).toBe("invalid");
	expect(result.projectionAllowedFromPlan).toBe(false);
});
