import { expect, test } from "bun:test";
import { metricFormula, OTD_METRIC_DEFINITIONS } from "./otdMetricDefinitions.js";

test("defines one versioned contract for every OTD report metric", () => {
	const definitions = Object.values(OTD_METRIC_DEFINITIONS);
	expect(definitions.length).toBeGreaterThanOrEqual(6);
	expect(new Set(definitions.map((definition) => definition.metricId)).size).toBe(
		definitions.length,
	);
	for (const definition of definitions) {
		expect(definition.version).toBe("1.0");
		expect(definition.formula.length).toBeGreaterThan(0);
		expect(definition.requiredInputs.length).toBeGreaterThan(0);
		expect(definition.sourceDomains.length).toBeGreaterThan(0);
		expect(definition.invalidResult).toBe("unavailable");
	}
	expect(metricFormula("paceGapPercent")).toContain("required_rate");
});
