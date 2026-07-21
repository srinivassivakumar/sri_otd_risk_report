import { expect, test } from "bun:test";
import {
	createDataQualityIssue,
	DATA_QUALITY_ISSUE_CODES,
	DATA_QUALITY_ISSUE_DEFINITIONS,
} from "./cycleDataQualityIssues.js";

test("creates an issue with canonical metadata and supplied evidence", () => {
	const issue = createDataQualityIssue("quantity_cycle_mismatch", {
		productionRunId: 2407,
		quantityProduced: 25,
		standardCycleCount: 19,
		difference: 6,
	});

	expect(issue).toEqual({
		code: "quantity_cycle_mismatch",
		severity: "medium",
		scope: "run",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning: "Reported output does not match the linked STANDARD machine cycle evidence.",
		evidence: {
			productionRunId: 2407,
			quantityProduced: 25,
			standardCycleCount: 19,
			difference: 6,
		},
	});
});

test("exports one unique code for every issue definition", () => {
	expect(DATA_QUALITY_ISSUE_CODES).toHaveLength(24);
	expect(new Set(DATA_QUALITY_ISSUE_CODES).size).toBe(DATA_QUALITY_ISSUE_CODES.length);
	expect(DATA_QUALITY_ISSUE_CODES.join(",")).toBe(
		Object.keys(DATA_QUALITY_ISSUE_DEFINITIONS).join(","),
	);
});

test("critical issues always block and exclude the affected cycle", () => {
	const criticalDefinitions = Object.values(DATA_QUALITY_ISSUE_DEFINITIONS).filter(
		(definition) => definition.severity === "critical",
	);

	expect(criticalDefinitions.length).toBeGreaterThan(0);
	for (const definition of criticalDefinitions) {
		expect(definition.confidenceImpact).toBe("blocking");
		expect(definition.analysisEffect).toBe("exclude_affected_cycle");
	}
});

test("every issue has a business-facing meaning", () => {
	for (const definition of Object.values(DATA_QUALITY_ISSUE_DEFINITIONS)) {
		expect(definition.businessMeaning.trim().length).toBeGreaterThan(0);
	}
});
