import { defineAgent } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import otdRiskAssessment from "../skills/otd-risk-assessment/SKILL.md" with { type: "skill" };
import otdRiskNarrative from "../skills/otd-risk-narrative/SKILL.md" with { type: "skill" };
import { computeOperationRiskFeatures } from "../tools/computeOperationRiskFeatures.js";
import { generateOtdRiskHtml } from "../tools/generateOtdRiskHtml.js";
import { getOpenOperations } from "../tools/getOpenOperations.js";
import { env } from "../env.js";

export default defineAgent(() => ({
	model: env.OPENROUTER_MODEL,
	instructions:
		"Assess every open operation for the requested organization using the provided tools and skills. Produce a JSON array of { scheduledOperationId, machineId, severity, explanation } for watch and at risk operations only (use assignedMachineId as machineId). After producing the assessments, call generateOtdRiskHtml with the organizationId and the assessments array to write the static HTML report.",
	tools: [getOpenOperations, computeOperationRiskFeatures, generateOtdRiskHtml],
	skills: [otdRiskAssessment, otdRiskNarrative],
	sandbox: local(),
}));
