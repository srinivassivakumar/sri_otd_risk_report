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
	const {
		confidence: _confidence,
		outcome,
		diagnosis,
		approvedClaims,
		...supervisorBrief
	} = evidence.narrativeBrief;
	const { confidence: _outcomeConfidence, ...outcomeWithoutConfidence } = outcome;
	const { confidence: _diagnosisConfidence, ...diagnosisWithoutConfidence } = diagnosis;
	return {
		...supervisorBrief,
		outcome: outcomeWithoutConfidence,
		diagnosis: diagnosisWithoutConfidence,
		approvedClaims: approvedClaims.map(({ confidence: _claimConfidence, ...claim }) => claim),
	};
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
	const sampleWorkOrders = Number(readOption(args, "--sample-work-orders") ?? "5");
	if (!Number.isInteger(sampleWorkOrders) || sampleWorkOrders < 0) {
		throw new Error("--sample-work-orders must be a non-negative integer.");
	}
	const workOrderLimit = Math.min(sampleWorkOrders === 0 ? 5 : sampleWorkOrders, 5);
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
		workOrderRefs: workOrderRefs.length > 0 ? workOrderRefs : undefined,
	});
	if (prepared.dataSource) {
		console.log(
			`Verified data source: ${prepared.dataSource.configuredHost}/${prepared.dataSource.database}; organization ${prepared.dataSource.organizationId} — ${prepared.dataSource.organizationName}; user ${prepared.dataSource.user}; read-only repeatable-read snapshot ${prepared.dataSource.snapshotTime}`,
		);
	}
	const atRiskEvidence = prepared.workOrderEvidence.filter(
		(evidence) => evidence.severity === "at risk",
	);
	if (workOrderRefs.length > 0) {
		const found = new Set(atRiskEvidence.map((evidence) => evidence.workOrderRef));
		const missing = workOrderRefs.filter((workOrderRef) => !found.has(workOrderRef));
		if (missing.length > 0) {
			throw new Error(
				`Requested work orders were not found among the current at-risk work orders: ${missing.join(", ")}.`,
			);
		}
	}
	const selectedEvidence = atRiskEvidence.slice(0, workOrderLimit);
	if (selectedEvidence.length === 0) {
		throw new Error("No at-risk work orders are available for the Codex report.");
	}
	const selectedWorkOrderRefs = new Set(selectedEvidence.map((evidence) => evidence.workOrderRef));
	const selectedRows = prepared.rows.filter(
		(row) => row.severity === "at risk" && selectedWorkOrderRefs.has(row.workOrderRef),
	);
	const promptEvidence = selectedEvidence.map(compactEvidence);
	const prompt = [
		"You are writing a manufacturing OTD risk report for an experienced factory supervisor.",
		"Trusted TypeScript tools have already calculated and classified all values and relationships.",
		"For each supplied work order, write one connected shop-floor paragraph.",
		"Match the depth and decision value of a strong daily production briefing, using one connected paragraph of normally six or seven short sentences when enough distinct evidence is supplied.",
		"Use this information order when evidence is available: immediate schedule problem at the driving operation; quantified pace, capacity, or missed-start evidence; valid historical comparison; downstream routing exposure; specific same-machine contention; projected work-order delivery effect; then the important data-basis distinction.",
		"Do not force a slot when its approved evidence is absent. A shorter paragraph is better than invented or repetitive detail.",
		"Name the supplied operation, machine, downstream operations, competing work orders, and useful measurements so a supervisor can see exactly where the pressure sits.",
		"Treat whyNow as the urgency statement and use it when it adds information beyond the outcome.",
		"Explain the issue directly without naming internal diagnosis categories such as routing exposure, measured execution, planning-assumption risk, or execution visibility.",
		"Use only the approved supervisor briefs and preserve their presentation-ready labels and values exactly.",
		"Do not expose internal scheduled-operation IDs, raw ISO timestamps, formulas, remaining quantities, rates, sample sizes, or low-level calculation inputs.",
		"Use no more than four decision-relevant metrics in each paragraph.",
		"Use cautious wording for relationships marked inferred.",
		"Never say a downstream operation is waiting, blocked, or unable to start unless the approved brief proves that relationship; otherwise say it may inherit or is exposed to the delay.",
		"Never say overlapping operations need the machine at the same time; say their planned windows overlap unless actual dispatch readiness and machine occupation are proven.",
		"Use longer or shorter for cycle duration, and slower, faster, or below pace for production rate.",
		"Say estimated whenever the brief marks remaining duration as estimated.",
		"When a production start is missing, say no linked production start or no linked production run. Never claim the machine did not produce when unlinked machine activity is supplied.",
		"When unlinked machine activity is supplied, explain that the machine recorded part events but they cannot be attributed to this operation or work order.",
		"For a missed start, use the supplied cause review: state recorded weekly-off or holiday conflicts directly; treat unlinked machine downtime and stale paused runs only as possible contributors; and say when the prior completed run ended early enough that a prior-job overrun is unsupported.",
		"Never infer operator absence from a missing production start. An operator assignment does not prove attendance, and unavailable attendance or leave evidence cannot prove either presence or absence.",
		"When diagnosis.type is execution_visibility, explicitly say that no measured production cycle is available; describing unusable time logs or planned cycle time alone is not enough.",
		"Use the supplied data-basis sentence to explain whether the calculation uses recorded production or planned cycle time; do not display confidence grades in the paragraph.",
		"Do not add a generic unknown-cause sentence. Mention root-cause uncertainty only when rootCauseStatus.visibleInParagraph is true and it changes interpretation.",
		"When rootCauseStatus.visibleInParagraph is true, include its specific summary in plain language. Do not omit it: the supervisor must be able to distinguish a proven schedule reason from an unproven physical cause.",
		"Never invent a cause, value, relationship, recommendation, or recovery effect.",
		"Do not repeat a fixed template. Make each paragraph reflect the evidence that is distinctive for that work order.",
		"The paragraph must first explain this work order's own problem, evidence, and operational effect.",
		"Do not present projected lateness as a standalone number. Every work-order paragraph must connect it to strongestEvidence and importantDistinction so it answers: what condition creates the schedule risk, what records support it, and what remains unproven.",
		"For missed starts, name the strongest supported calendar, prior-job, downtime, machine-activity, or staffing finding supplied. For capacity shortfalls, explain the remaining production basis and whether it uses measured or planned cycle time. For upstream exposure, name the open earlier step and preserve the routing-inference limitation.",
		"Use an explicit evidence bridge such as because, which means, or therefore. Never manufacture a physical cause merely to make the explanation sound complete.",
		"Never say delay is inherited, transferred, or currently blocking a later operation without a confirmed predecessor relationship and supporting planned dates. Future open work is exposure only.",
		"When the outcome has no late-hour value, explicitly say that a work-order late-hour total was not calculated because routing and parallel-operation relationships are unconfirmed. Never create a substitute number.",
		"Never attribute a complete work-order delay to one operation when the approved evidence supplies only a partial operation impact.",
		"Portfolio comparisons are optional supporting context only. Never make another work order the main subject and never let a comparison replace this work order's driver or downstream effect.",
		"If portfolioPattern is null, do not compare this work order with another work order.",
		"Do not use the phrases main concern, largest calculated effect, or creates the largest effect.",
		"When portfolioPattern is supplied and it adds a genuinely useful repeated-process warning, mention it in no more than one final sentence. Do not treat a reused operation number alone as proof of a shared cause.",
		"Return one narrative for every supplied workOrderRef using the required response schema.",
		`Approved supervisor briefs: ${JSON.stringify(promptEvidence)}`,
	].join("\n");

	const temporaryDirectory = await mkdtemp(join(tmpdir(), "ultron-codex-otd-"));
	const schemaPath = join(temporaryDirectory, "response-schema.json");
	const responsePath = join(temporaryDirectory, "response.json");
	await writeFile(schemaPath, JSON.stringify(responseSchema), "utf8");

	console.log(
		`Generating ${selectedEvidence.length} at-risk work-order explanations with Codex model ${model}...`,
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
		const applied = applyLlmWorkOrderNarratives(selectedEvidence, parsed.narratives ?? []);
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
			selectedRows,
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
				dataSource: prepared.dataSource,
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
