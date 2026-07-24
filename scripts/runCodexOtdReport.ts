import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { applyLlmWorkOrderNarratives } from "../tools/applyLlmWorkOrderNarratives.js";
import { generateRiskHtml } from "../tools/generateOtdRiskHtml.js";
import {
	OTD_EVIDENCE_COMPONENTS,
	prepareOrganizationRiskReport,
} from "../tools/generateOtdRiskReport.js";

function readOption(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	if (index === -1) return undefined;
	const value = args[index + 1];
	if (!value || value.startsWith("--")) throw new Error(`${name} requires a value.`);
	return value;
}

function compactEvidence(
	evidence: Awaited<ReturnType<typeof prepareOrganizationRiskReport>>["workOrderEvidence"][number],
) {
	return evidence.narrativeBrief;
}

const responseSchema = {
	type: "object",
	additionalProperties: false,
	required: ["narratives"],
	properties: {
		narratives: {
			type: "array",
			items: {
				type: "object",
				additionalProperties: false,
				required: ["workOrderRef", "explanation"],
				properties: {
					workOrderRef: { type: "string" },
					explanation: { type: "string" },
				},
			},
		},
	},
} as const;

export async function runCodexOtdReport(args = process.argv.slice(2)): Promise<number> {
	const organizationId = Number(readOption(args, "--organization-id") ?? "3");
	if (!Number.isInteger(organizationId) || organizationId < 1) {
		throw new Error("--organization-id must be a positive integer.");
	}
	const model = readOption(args, "--model") ?? process.env.CODEX_OTD_MODEL ?? "gpt-5.6-sol";
	const sampleWorkOrders = Number(readOption(args, "--sample-work-orders") ?? "0");
	if (!Number.isInteger(sampleWorkOrders) || sampleWorkOrders < 0) {
		throw new Error("--sample-work-orders must be a non-negative integer.");
	}
	const workOrderRefs = (readOption(args, "--work-order-refs") ?? "")
		.split(",")
		.map((value) => value.trim())
		.filter(Boolean);
	const outputPath = resolve(
		readOption(args, "--output") ?? `output/otd-risk-org-${organizationId}-codex.html`,
	);
	const projectRoot = resolve(import.meta.dir, "..");
	const prepared = await prepareOrganizationRiskReport({
		organizationId,
		workOrderLimit: sampleWorkOrders > 0 ? sampleWorkOrders : undefined,
		workOrderRefs: workOrderRefs.length > 0 ? workOrderRefs : undefined,
	});
	if (workOrderRefs.length > 0) {
		const found = new Set(prepared.workOrderEvidence.map((evidence) => evidence.workOrderRef));
		const missing = workOrderRefs.filter((workOrderRef) => !found.has(workOrderRef));
		if (missing.length > 0) {
			throw new Error(
				`Requested work orders were not found among the current open risks: ${missing.join(", ")}.`,
			);
		}
	}
	const promptEvidence = prepared.workOrderEvidence.map(compactEvidence);
	const prompt = [
		"You are writing a manufacturing OTD risk report for an experienced factory supervisor.",
		"Trusted TypeScript tools have already calculated and classified all values and relationships.",
		"For each supplied work order, write one connected shop-floor paragraph.",
		"Use one connected paragraph of three to six concise sentences. Lead with the supplied diagnosis and non-obvious finding, then explain the strongest evidence and one distinct consequence when supplied.",
		"Express the diagnosis as a natural sentence; do not start with or repeat its display label as a heading.",
		"Use only the approved supervisor briefs and preserve their presentation-ready labels and values exactly.",
		"Do not expose internal scheduled-operation IDs, raw ISO timestamps, formulas, remaining quantities, rates, sample sizes, or low-level calculation inputs.",
		"Use no more than four decision-relevant metrics in each paragraph.",
		"Use cautious wording for relationships marked inferred.",
		"Use longer or shorter for cycle duration, and slower, faster, or below pace for production rate.",
		"Say estimated whenever the brief marks remaining duration as estimated.",
		"Preserve claim-specific confidence differences and close with the supplied important distinction.",
		"Keep confidence language in the closing distinction instead of inserting it into the main outcome sentence.",
		"Do not add a generic unknown-cause sentence. Mention root-cause uncertainty only when rootCauseStatus.visibleInParagraph is true and it changes interpretation.",
		"Never invent a cause, value, relationship, recommendation, or recovery effect.",
		"Do not repeat a fixed template. Make each paragraph reflect the evidence that is distinctive for that work order.",
		"Return one narrative for every supplied workOrderRef using the required response schema.",
		`Approved supervisor briefs: ${JSON.stringify(promptEvidence)}`,
	].join("\n");

	const temporaryDirectory = await mkdtemp(join(tmpdir(), "ultron-codex-otd-"));
	const schemaPath = join(temporaryDirectory, "response-schema.json");
	const responsePath = join(temporaryDirectory, "response.json");
	await writeFile(schemaPath, JSON.stringify(responseSchema), "utf8");

	console.log(
		`Generating ${prepared.workOrderEvidence.length} work-order narratives with Codex model ${model}...`,
	);
	const child = Bun.spawn(
		[
			"codex",
			"exec",
			"--ephemeral",
			"--sandbox",
			"read-only",
			"--skip-git-repo-check",
			"--model",
			model,
			"--output-schema",
			schemaPath,
			"--output-last-message",
			responsePath,
			"--cd",
			projectRoot,
			"-",
		],
		{
			cwd: projectRoot,
			env: process.env,
			stdin: "pipe",
			stdout: "inherit",
			stderr: "inherit",
		},
	);
	child.stdin.write(prompt);
	child.stdin.end();
	const exitCode = await child.exited;
	if (exitCode !== 0) {
		await rm(temporaryDirectory, { recursive: true, force: true });
		throw new Error(`Codex narrative generation failed with exit code ${exitCode}.`);
	}

	try {
		const parsed = JSON.parse(await readFile(responsePath, "utf8")) as {
			narratives?: Array<{ workOrderRef: string; explanation: string }>;
		};
		const applied = applyLlmWorkOrderNarratives(
			prepared.workOrderEvidence,
			parsed.narratives ?? [],
		);
		const auditPath = `${outputPath}.audit.json`;
		await writeFile(
			auditPath,
			JSON.stringify(
				{
					model: `codex/${model}`,
					narrativesReturned: parsed.narratives?.length ?? 0,
					llmNarrativesAccepted: applied.llmNarratives,
					fallbackNarratives: applied.fallbackNarratives,
					rejected: applied.rejected,
					narratives: parsed.narratives ?? [],
				},
				null,
				2,
			),
			"utf8",
		);
		for (const rejected of applied.rejected) {
			console.warn(
				`Codex narrative fallback for work order ${rejected.workOrderRef}: ${rejected.reason}`,
			);
		}
		await generateRiskHtml(
			organizationId,
			prepared.rows,
			outputPath,
			{
				executionMode: "llm",
				model: `codex/${model}`,
				toolsUsed: ["prepareOtdEvidenceGraph", "generateOtdRiskHtml"],
				evidenceComponentsUsed: [...OTD_EVIDENCE_COMPONENTS],
				modelRuntime: "Codex CLI",
				skillsUsed: ["otd-risk-assessment", "otd-risk-narrative"],
				narrativeSource: "llm with validated fallback",
				llmNarratives: applied.llmNarratives,
				fallbackNarratives: applied.fallbackNarratives,
			},
			applied.workOrders,
		);
		console.log(
			`Codex OTD report complete: ${outputPath}\nAudit: ${auditPath}\nNarratives: ${applied.llmNarratives} Codex-authored; ${applied.fallbackNarratives} deterministic fallbacks.`,
		);
		return 0;
	} finally {
		await rm(temporaryDirectory, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	process.exit(await runCodexOtdReport());
}
