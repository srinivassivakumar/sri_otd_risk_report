import { expect, test } from "bun:test";
import { createOtdRiskAgentConfig, parseOtdRiskAgentOutput } from "../agents/otdRiskAgent.js";

test("wires the OTD risk agent with expected tools, skills, and output guidance", async () => {
	const config = createOtdRiskAgentConfig({
		createSessionEnv: async () => {
			throw new Error("sandbox should not be initialized by this test");
		},
	});

	expect(config.model).toBe("openrouter/auto");
	expect(config.tools?.map((tool) => tool.name)).toEqual([
		"getOpenOperations",
		"computeOperationRiskFeatures",
		"generateOtdRiskHtml",
	]);
	expect(config.skills).toHaveLength(2);
	expect(String(config.skills?.[0])).toContain("name: otd-risk-assessment");
	expect(String(config.skills?.[1])).toContain("name: otd-risk-narrative");
	expect(config.instructions).toContain("organizationId");
	expect(config.instructions).toContain("return []");
	expect(config.instructions).toContain("Do not include Markdown or commentary");

	const output = parseOtdRiskAgentOutput([
		{
			scheduledOperationId: 17,
			machineId: 42,
			severity: "at risk",
			explanation: "The operation is projected to finish 6 hours late.",
		},
	]);

	expect(output).toEqual([
		{
			scheduledOperationId: 17,
			machineId: 42,
			severity: "at risk",
			explanation: "The operation is projected to finish 6 hours late.",
		},
	]);
});

test("rejects malformed OTD risk agent output", () => {
	expect(() =>
		parseOtdRiskAgentOutput([
			{
				scheduledOperationId: 17,
				machineId: 42,
				severity: "critical",
				explanation: "Unexpected severity.",
			},
		]),
	).toThrow();
});
