import { defineAgent } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import otdRiskAssessment from "../skills/otd-risk-assessment/SKILL.md" with { type: "skill" };
import otdRiskNarrative from "../skills/otd-risk-narrative/SKILL.md" with { type: "skill" };
import { computeOperationRiskFeatures } from "../tools/computeOperationRiskFeatures.js";
import { getOpenOperations } from "../tools/getOpenOperations.js";
import { env } from "../env.js";

export default defineAgent(() => ({
	model: env.OPENROUTER_MODEL,
	instructions:
		"Assess every open operation for the requested organization using the provided tools and skills. Return only watch or at risk operations as a JSON array of { scheduledOperationId, machineId, severity, explanation }; omit on track operations and use assignedMachineId as machineId.",
	tools: [getOpenOperations, computeOperationRiskFeatures],
	skills: [otdRiskAssessment, otdRiskNarrative],
	sandbox: local(),
}));
