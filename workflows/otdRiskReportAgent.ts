import { defineAgent, defineWorkflow, observe } from "@flue/runtime";
import * as v from "valibot";
import { env } from "../env.js";
import { configureOpenRouter } from "../openRouter.js";
import {
	OTD_RISK_ASSESSMENT_POLICY,
	OTD_RISK_NARRATIVE_POLICY,
} from "../skills/otdRiskPolicies.js";
import { applyLlmRiskNarratives, type LlmRiskNarrative } from "../tools/applyLlmRiskNarratives.js";
import { generateOtdRiskHtml } from "../tools/generateOtdRiskHtml.js";
import { prepareOtdRiskReport } from "../tools/generateOtdRiskReport.js";

configureOpenRouter();

observe((event) => {
	if (event.type !== "turn_request" || event.purpose !== "agent") return;
	const systemCharacters = event.request.input.systemPrompt?.length ?? 0;
	const messageCharacters = JSON.stringify(event.request.input.messages).length;
	console.log(
		`Model request size: system=${systemCharacters} chars; messages=${messageCharacters} chars; tools=${event.request.input.tools?.length ?? 0}; maxTokens=${event.request.maxTokens ?? "provider default"}`,
	);
});

const skillsUsed = ["otd-risk-assessment", "otd-risk-narrative"] as const;
const toolsUsed = ["prepareOtdRiskReport", "generateOtdRiskHtml"] as const;
export function normalizeModelExplanation(text: string): string {
	let value = text.trim();
	value = value.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
	if (value.includes("</think>")) value = value.slice(value.lastIndexOf("</think>") + 8).trim();
	const fenced = [...value.matchAll(/```(?:text)?\s*([\s\S]*?)```/gi)];
	if (fenced.length > 0) value = fenced.at(-1)?.[1]?.trim() ?? value;
	try {
		const parsed = JSON.parse(value);
		if (typeof parsed === "string") value = parsed;
	} catch {
		// Plain text is the expected response format.
	}
	value = value
		.replace(/^(?:explanation|answer|narrative)\s*:\s*/i, "")
		.replace(/^['"]|['"]$/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (value && !/[.!?]$/.test(value)) value += ".";
	return value;
}

const workflowAgent = defineAgent(() => ({
	model: env.OPENROUTER_MODEL,
	thinkingLevel: "minimal",
	instructions: [
		"You are the narrative stage of the OTD reporting agent. Trusted workflow tools have already computed and classified every operation. Apply the following two skill policies exactly; never recompute or alter evidence.",
		OTD_RISK_ASSESSMENT_POLICY,
		OTD_RISK_NARRATIVE_POLICY,
	].join("\n\n"),
}));

export default defineWorkflow({
	agent: workflowAgent,
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		outputPath: v.pipe(v.string(), v.minLength(1)),
	}),
	async run({ harness, input }) {
		const prepared = await prepareOtdRiskReport.run({
			input: { organizationId: input.organizationId },
		});
		console.log("Tool used: prepareOtdRiskReport");
		console.log("Skill policy applied: otd-risk-assessment");
		console.log("Skill policy applied: otd-risk-narrative");

		const modelNarratives: LlmRiskNarrative[] = [];
		let actualModel = env.OPENROUTER_MODEL;
		for (const [operationIndex, evidence] of prepared.narrativeEvidence.entries()) {
			try {
				const session = await harness.session(`narrative-${evidence.scheduledOperationId}`);
				const response = await session.prompt(
					[
						"Write the OTD risk explanation for this one operation using the loaded policies.",
						"Return only the explanation as plain text in one to three complete sentences.",
						"Do not return JSON, an operation ID, a label, markdown, analysis, or commentary.",
						"Use only the supplied evidence, preserve numeric values exactly, and do not recommend actions.",
						`Operation evidence: ${JSON.stringify(evidence)}`,
					].join(" "),
					{ thinkingLevel: "minimal" },
				);
				const explanation = normalizeModelExplanation(response.text);
				if (!explanation) {
					console.warn(
						`Narrative ${operationIndex + 1}/${prepared.narrativeEvidence.length} for operation ${evidence.scheduledOperationId} was empty; deterministic fallback will be used.`,
					);
					continue;
				}
				modelNarratives.push({
					scheduledOperationId: evidence.scheduledOperationId,
					explanation,
				});
				actualModel = `${response.model.provider}/${response.model.id}`;
				console.log(
					`Narrative ${operationIndex + 1}/${prepared.narrativeEvidence.length}: operation ${evidence.scheduledOperationId} returned by ${actualModel}`,
				);
			} catch (error) {
				console.warn(
					`Model request failed for operation ${evidence.scheduledOperationId}; deterministic fallbacks will be used for it and all remaining operations: ${error instanceof Error ? error.message : String(error)}`,
				);
				break;
			}
		}

		const applied = applyLlmRiskNarratives(
			prepared.rows,
			prepared.narrativeEvidence,
			modelNarratives,
		);
		for (const rejected of applied.rejected) {
			console.warn(
				`Narrative fallback for operation ${rejected.scheduledOperationId}: ${rejected.reason}`,
			);
		}

		const metadata = {
			executionMode: "llm" as const,
			model: actualModel,
			toolsUsed: [...toolsUsed],
			skillsUsed: [...skillsUsed],
			narrativeSource: "llm with validated fallback" as const,
			llmNarratives: applied.llmNarratives,
			fallbackNarratives: applied.fallbackNarratives,
		};
		const htmlResult = await generateOtdRiskHtml.run({
			input: {
				organizationId: input.organizationId,
				rows: applied.rows,
				outputPath: input.outputPath,
				metadata,
			},
		});
		console.log("Tool used: generateOtdRiskHtml");
		console.log(`Tools used: ${toolsUsed.join(", ")}`);
		console.log(`Skills used: ${skillsUsed.join(", ")}`);
		console.log(
			`Narratives: ${applied.llmNarratives} LLM-authored; ${applied.fallbackNarratives} deterministic fallbacks`,
		);

		return {
			organizationId: prepared.organizationId,
			openOperations: prepared.openOperations,
			flaggedOperations: prepared.flaggedOperations,
			atRisk: prepared.atRisk,
			watch: prepared.watch,
			failedOperations: prepared.failedOperations,
			errors: prepared.errors,
			...htmlResult,
			metadata,
			toolsUsed: [...toolsUsed],
			skillsUsed: [...skillsUsed],
		};
	},
});
