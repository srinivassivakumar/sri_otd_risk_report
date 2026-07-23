import { type AgentRuntimeConfig, defineAgent, observe, type SandboxFactory } from "@flue/runtime";
import { local } from "@flue/runtime/node";
import { env } from "../env.js";
import otdRiskAssessment from "../skills/otd-risk-assessment/SKILL.md" with { type: "skill" };
import otdRiskNarrative from "../skills/otd-risk-narrative/SKILL.md" with { type: "skill" };
import { generateOtdRiskReport } from "../tools/generateOtdRiskReport.js";

observe((event) => {
	if (event.type === "tool_start") {
		if (
			event.toolName === "activate_skill" &&
			typeof event.args === "object" &&
			event.args !== null &&
			"name" in event.args &&
			typeof event.args.name === "string"
		) {
			console.log(`Skill used: ${event.args.name}`);
		} else {
			console.log(`Tool used: ${event.toolName}`);
		}
	}
	if (event.type === "turn" && event.response.responseModel) {
		console.log(`OpenRouter actual model: ${event.response.responseModel}`);
	}
});

export function createOtdRiskAgentConfig(sandbox: SandboxFactory): AgentRuntimeConfig {
	return {
		model: env.OPENROUTER_MODEL,
		instructions: [
			"You are the OTD risk reporting agent.",
			"Read organizationId and outputPath from the user message.",
			"First invoke the otd-risk-assessment skill to load and follow the classification policy.",
			"Then invoke the otd-risk-narrative skill to load and follow the explanation policy.",
			"After both skills complete, call generateOtdRiskReport exactly once with the requested organizationId and outputPath.",
			"The tool performs the optimized batch computation and HTML generation, so do not reload operations, recompute features, reclassify results, or rewrite explanations.",
			"Return the tool summary and HTML path, and state the tool and both skills used.",
		].join(" "),
		tools: [generateOtdRiskReport],
		skills: [otdRiskAssessment, otdRiskNarrative],
		sandbox,
	};
}

export default defineAgent(() => createOtdRiskAgentConfig(local()));
