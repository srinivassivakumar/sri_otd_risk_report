import { expect, test } from "bun:test";
import {
	assertRelationshipEvidence,
	validateRelationshipEvidence,
} from "./relationshipEvidence.js";

test("requires unsupported-conclusion details for correlated evidence", () => {
	const errors = validateRelationshipEvidence({
		claimType: "machine_stoppage",
		claim: "CNCT-04 stopped.",
		evidenceLevel: "correlated",
		confidence: "low",
		provenFacts: ["A STOPPED state was recorded."],
		missingRelationships: [],
		inputsUsed: [],
		sourceRecords: [],
		dataQualityIssues: [],
	});
	expect(errors).toEqual(
		expect.arrayContaining([
			expect.stringContaining("unsupported conclusion"),
			expect.stringContaining("limitation reason"),
			expect.stringContaining("missing relationship"),
		]),
	);
});

test("prevents inferred evidence from receiving high confidence", () => {
	expect(() =>
		assertRelationshipEvidence({
			claimType: "routing",
			claim: "Operation 50 follows Operation 40 by operation number.",
			evidenceLevel: "inferred",
			confidence: "high",
			provenFacts: ["50 is greater than 40."],
			missingRelationships: ["confirmed predecessor relationship"],
			inputsUsed: [],
			sourceRecords: [],
			dataQualityIssues: [],
		}),
	).toThrow("cannot have high confidence");
});
