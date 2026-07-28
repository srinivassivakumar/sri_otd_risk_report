import type { OtdRiskReportRow } from "./generateOtdRiskHtml.js";
import type { OtdRiskNarrativeEvidence } from "./generateOtdRiskReport.js";

export interface LlmRiskNarrative {
	scheduledOperationId: number;
	explanation: string;
}

export interface AppliedLlmNarratives {
	rows: OtdRiskReportRow[];
	llmNarratives: number;
	fallbackNarratives: number;
	rejected: Array<{ scheduledOperationId: number; reason: string }>;
}

function validateNarrative(explanation: string, evidence: OtdRiskNarrativeEvidence): string | null {
	const value = explanation.trim();
	if (!value) return "Narrative is empty.";
	const sentences = value.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? [];
	if (sentences.length < 1 || sentences.length > 3) {
		return "Narrative must contain one to three complete sentences.";
	}
	if (/\b(should|recommend|reschedule|move the operation|add overtime|intervene)\b/i.test(value)) {
		return "Narrative recommends an intervention instead of describing risk.";
	}

	const allowedNumbers = new Set(JSON.stringify(evidence).match(/-?\d+(?:\.\d+)?/g) ?? []);
	for (const numericValue of value.match(/-?\d+(?:\.\d+)?/g) ?? []) {
		if (!allowedNumbers.has(numericValue)) {
			return `Narrative contains unsupported number ${numericValue}.`;
		}
	}
	if (
		evidence.notStarted &&
		!/\bno linked production(?:-run)? start\b|\bno production run is linked\b|\bnot (?:yet )?started\b/i.test(
			value,
		)
	) {
		return "Missing linked-production-start evidence is not stated explicitly.";
	}
	if (
		/\b(caused by|because of|due to)\b.*\b(spindle|operator|material|quality|tooling|maintenance)\b/i.test(
			value,
		)
	) {
		return "Narrative states an unsupported shop-floor cause.";
	}
	return null;
}

export function applyLlmRiskNarratives(
	rows: OtdRiskReportRow[],
	evidenceItems: OtdRiskNarrativeEvidence[],
	narratives: LlmRiskNarrative[],
): AppliedLlmNarratives {
	const evidenceById = new Map(
		evidenceItems.map((evidence) => [evidence.scheduledOperationId, evidence]),
	);
	const narrativesById = new Map<number, LlmRiskNarrative>();
	const duplicateIds = new Set<number>();
	for (const narrative of narratives) {
		if (narrativesById.has(narrative.scheduledOperationId))
			duplicateIds.add(narrative.scheduledOperationId);
		narrativesById.set(narrative.scheduledOperationId, narrative);
	}

	let llmNarratives = 0;
	const rejected: AppliedLlmNarratives["rejected"] = [];
	const updatedRows = rows.map((row) => {
		const evidence = evidenceById.get(row.scheduledOperationId);
		const narrative = narrativesById.get(row.scheduledOperationId);
		let reason: string | null = null;
		if (!evidence) reason = "Computed narrative evidence is missing.";
		else if (!narrative) reason = "The model did not return a narrative.";
		else if (duplicateIds.has(row.scheduledOperationId))
			reason = "The model returned duplicate narratives.";
		else reason = validateNarrative(narrative.explanation, evidence);

		if (reason) {
			rejected.push({ scheduledOperationId: row.scheduledOperationId, reason });
			return row;
		}
		llmNarratives += 1;
		return { ...row, explanation: narrative?.explanation.trim() ?? row.explanation };
	});

	return {
		rows: updatedRows,
		llmNarratives,
		fallbackNarratives: updatedRows.length - llmNarratives,
		rejected,
	};
}
