import { defineAgent, defineWorkflow, observe } from "@flue/runtime";
import * as v from "valibot";
import { env } from "../env.js";
import { configureOpenRouter } from "../openRouter.js";
import {
	OTD_RISK_ASSESSMENT_POLICY,
	OTD_RISK_NARRATIVE_POLICY,
} from "../skills/otdRiskPolicies.js";
import {
	applyLlmWorkOrderNarratives,
	type LlmWorkOrderNarrative,
} from "../tools/applyLlmWorkOrderNarratives.js";
import type { OtdWorkOrderEvidence } from "../tools/buildOtdEvidenceGraph.js";
import { generateOtdRiskHtml } from "../tools/generateOtdRiskHtml.js";
import { OTD_EVIDENCE_COMPONENTS, prepareOtdRiskReport } from "../tools/generateOtdRiskReport.js";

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
const toolsUsed = ["prepareOtdEvidenceGraph", "generateOtdRiskHtml"] as const;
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
		console.log("Tool used: prepareOtdEvidenceGraph");
		if (prepared.dataSource) {
			console.log(
				`Verified data source: ${prepared.dataSource.configuredHost}/${prepared.dataSource.database}; organization ${prepared.dataSource.organizationId} — ${prepared.dataSource.organizationName}; user ${prepared.dataSource.user}; read-only repeatable-read snapshot ${prepared.dataSource.snapshotTime}`,
			);
		}
		console.log("Skill policy applied: otd-risk-assessment");
		console.log("Skill policy applied: otd-risk-narrative");

		const modelNarratives: LlmWorkOrderNarrative[] = [];
		let actualModel = env.OPENROUTER_MODEL;
		const workOrderEvidence = prepared.workOrderEvidence as OtdWorkOrderEvidence[];
		for (const [workOrderIndex, evidence] of workOrderEvidence.entries()) {
			try {
				const session = await harness.session(`work-order-${evidence.workOrderRef}`);
				const { whyNow: _whyNow, ...promptEvidence } = evidence.narrativeBrief;
				const response = await session.prompt(
					[
						"Write one clear shop-floor explanation for this at-risk work order using only the approved supervisor brief.",
						"Return only one connected plain-text paragraph, normally three to six concise complete sentences in plain shop-floor English.",
						"Use this information order: delivery effect; the driving operation and concrete evidence; the effect on the rest of this work order; then the data basis or important distinction.",
						"Do not return JSON, headings, labels, markdown, analysis, or commentary.",
						"Explain the issue directly without naming internal diagnosis categories such as routing exposure, measured execution, planning-assumption risk, or execution visibility.",
						"Explain the strongest supplied evidence, then the supplied operational consequence when it adds distinct information.",
						"Use the supplied data-basis sentence to say whether the calculation uses recorded production or planned cycle time.",
						"Preserve the brief's presentation-ready labels and values exactly.",
						"Do not expose internal scheduled-operation IDs, raw ISO timestamps, formulas, remaining quantities, rates, sample sizes, or low-level calculation inputs.",
						"Use no more than four decision-relevant metrics in the paragraph.",
						"Describe inferred relationships cautiously, exactly as stated in the brief.",
						"Use longer or shorter for cycle duration, and slower, faster, or below pace for production rate.",
						"Say estimated whenever the brief marks remaining duration as estimated.",
						"Do not display confidence grades in the paragraph.",
						"First explain this work order's own problem, evidence, and operational effect.",
						"Portfolio comparisons are optional supporting context only; never let them replace this work order's driver or downstream effect.",
						"If portfolioPattern is null, do not compare this work order with another work order.",
						"Do not use the phrases main concern, largest calculated effect, or creates the largest effect.",
						"When portfolioPattern adds a useful repeated-process warning, mention it in no more than one final sentence; a reused operation number alone is not proof of one shared cause.",
						"Do not add an unknown-cause sentence unless rootCauseStatus.visibleInParagraph is true and it materially changes interpretation.",
						"Do not repeat lateness, expired dates, or the same shortfall merely to reach a sentence count.",
						"Do not recommend actions.",
						"Do not include proof-section headings such as Why, Calculation, Inputs used, or Source records; TypeScript renders those separately in hover panels.",
						`Approved supervisor brief: ${JSON.stringify(promptEvidence)}`,
					].join(" "),
					{ thinkingLevel: "minimal" },
				);
				const explanation = normalizeModelExplanation(response.text);
				if (!explanation) {
					console.warn(
						`Narrative ${workOrderIndex + 1}/${prepared.workOrderEvidence.length} for work order ${evidence.workOrderRef} was empty; deterministic fallback will be used.`,
					);
					continue;
				}
				modelNarratives.push({
					workOrderRef: evidence.workOrderRef,
					explanation,
				});
				actualModel = `${response.model.provider}/${response.model.id}`;
				console.log(
					`Narrative ${workOrderIndex + 1}/${prepared.workOrderEvidence.length}: work order ${evidence.workOrderRef} returned by ${actualModel}`,
				);
			} catch (error) {
				console.warn(
					`Model request failed for work order ${evidence.workOrderRef}; deterministic fallbacks will be used for it and all remaining work orders: ${error instanceof Error ? error.message : String(error)}`,
				);
				break;
			}
		}

		const applied = applyLlmWorkOrderNarratives(workOrderEvidence, modelNarratives);
		for (const rejected of applied.rejected) {
			console.warn(
				`Narrative fallback for work order ${rejected.workOrderRef}: ${rejected.reason}`,
			);
		}

		const metadata = {
			executionMode: "llm" as const,
			model: actualModel,
			toolsUsed: [...toolsUsed],
			evidenceComponentsUsed: [...OTD_EVIDENCE_COMPONENTS],
			modelRuntime: "OpenRouter through Flue",
			skillsUsed: [...skillsUsed],
			narrativeSource: "llm with validated fallback" as const,
			llmNarratives: applied.llmNarratives,
			fallbackNarratives: applied.fallbackNarratives,
			dataSource: prepared.dataSource,
		};
		const htmlResult = await generateOtdRiskHtml.run({
			input: {
				organizationId: input.organizationId,
				rows: prepared.rows,
				workOrders: applied.workOrders,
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
