import { defineAgent, type AgentRuntimeConfig, type SandboxFactory } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import * as v from "valibot";
import otdRiskAssessment from "../skills/otd-risk-assessment/SKILL.md" with { type: "skill" };
import otdRiskNarrative from "../skills/otd-risk-narrative/SKILL.md" with { type: "skill" };
import { computeOperationRiskFeatures } from "../tools/computeOperationRiskFeatures.js";
import { generateOtdRiskHtml } from "../tools/generateOtdRiskHtml.js";
import { getOpenOperations } from "../tools/getOpenOperations.js";
import { env } from "../env.js";

export const otdRiskAgentOutputSchema = v.array(
	v.object({
		scheduledOperationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		machineId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		severity: v.union([v.literal("watch"), v.literal("at risk")]),
		explanation: v.pipe(v.string(), v.minLength(1)),
	}),
);

export function parseOtdRiskAgentOutput(
	output: unknown,
): v.InferOutput<typeof otdRiskAgentOutputSchema> {
	return v.parse(otdRiskAgentOutputSchema, output);
}

export function createOtdRiskAgentConfig(sandbox: SandboxFactory): AgentRuntimeConfig {
	return {
		model: env.OPENROUTER_MODEL,
		instructions: [
			"Assess every open operation for the requested organization using the provided tools and skills.",
			"Read organizationId from structured input when provided; otherwise parse a clearly stated positive integer from phrases like organizationId: 7, organization 7, or org 7. If no organizationId is provided, ask for it.",
			"Call getOpenOperations for the organization. If it returns no operations, return [].",
			"Call computeOperationRiskFeatures once with the same organizationId and all returned operation IDs as scheduledOperationIds. Prefer this single batched call over one call per operation.",
			"After computeOperationRiskFeatures returns, do not return raw feature objects. Review any in-band errors, continue with successful feature objects, and do not invent risk results for failed operations.",
			"Classify each feature object with the otd-risk-assessment skill, then write explanations for flagged operations with the otd-risk-narrative skill.",
			"Omit on track operations, then order the remaining watch and at risk operations using the ranking basis from the assessment skill.",
			"After producing the assessments, call generateOtdRiskHtml with the organizationId and assessments array to write the static HTML report.",
			"Return only a JSON array of { scheduledOperationId, machineId, severity, explanation }, using assignedMachineId as machineId. Return [] when every operation is on track. Do not include Markdown or commentary.",
		].join(" "),
		tools: [getOpenOperations, computeOperationRiskFeatures, generateOtdRiskHtml],
		skills: [otdRiskAssessment, otdRiskNarrative],
		sandbox,
	};
}

export default defineAgent(() => createOtdRiskAgentConfig(local()));
