import type { OtdWorkOrderEvidence } from "./buildOtdEvidenceGraph.js";
import type { OtdWorkOrderReport } from "./generateOtdRiskHtml.js";

export interface LlmWorkOrderNarrative {
	workOrderRef: string;
	explanation: string;
}

export interface AppliedLlmWorkOrderNarratives {
	workOrders: OtdWorkOrderReport[];
	llmNarratives: number;
	fallbackNarratives: number;
	rejected: Array<{ workOrderRef: string; reason: string }>;
}

function sentenceCount(value: string): number {
	return (value.match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? []).length;
}

function standaloneNumbers(value: string): string[] {
	return value.match(/(?<![A-Za-z0-9_-])-?\d+(?:\.\d+)?(?![A-Za-z0-9_-])/g) ?? [];
}

export function validateNarrative(
	explanation: string,
	evidence: OtdWorkOrderEvidence,
): string | null {
	const value = explanation.trim();
	if (!value) return "Narrative is empty.";
	if (value.length > 2_500) return "Narrative exceeds the 2,500-character safety limit.";
	if (
		/\bsk-or-[A-Za-z0-9_-]+\b|\bAKIA[0-9A-Z]{16}\b|postgres(?:ql)?:\/\/[^\s]+|(?:PGPASSWORD|OPENROUTER_API_KEY)\s*=/i.test(
			value,
		)
	) {
		return "Narrative contains a credential or connection-secret pattern.";
	}
	if (/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
		return "Narrative exposes a raw ISO timestamp instead of a supervisor-friendly date.";
	}
	if (/\b(recommend|reschedule|add overtime|intervene|must move|should move)\b/i.test(value)) {
		return "Narrative recommends an intervention without a validated recovery scenario.";
	}
	for (const operation of evidence.operations) {
		if (
			operation.scheduledOperationId !== operation.operationNumber &&
			new RegExp(`\\boperations?\\s+${operation.scheduledOperationId}\\b`, "i").test(value)
		) {
			return `Narrative exposes internal scheduled-operation ID ${operation.scheduledOperationId}.`;
		}
	}

	const serializedEvidence = JSON.stringify(evidence.narrativeBrief);
	const allowedNumbers = new Set(standaloneNumbers(serializedEvidence));
	for (const numericValue of standaloneNumbers(value)) {
		if (!allowedNumbers.has(numericValue)) {
			return `Narrative contains unsupported number ${numericValue}.`;
		}
	}

	const validOperationReferences = new Set<number>();
	for (const operation of evidence.operations) {
		validOperationReferences.add(operation.operationNumber);
		for (const claim of operation.claims) {
			for (const operationId of [
				...(Array.isArray(claim.statementData.downstreamOperationNumbers)
					? claim.statementData.downstreamOperationNumbers
					: []),
				...(Array.isArray(claim.statementData.blockingOperationNumbers)
					? claim.statementData.blockingOperationNumbers
					: []),
			]) {
				if (typeof operationId === "number") validOperationReferences.add(operationId);
			}
		}
	}
	for (const match of value.matchAll(/\boperations?\s+(\d+)\b/gi)) {
		const operationReference = Number(match[1]);
		if (!validOperationReferences.has(operationReference)) {
			return `Narrative references unsupported operation ${operationReference}.`;
		}
	}
	const usedMetricLabels = evidence.narrativeBrief.approvedMetricLabels.filter((label) =>
		value.toLowerCase().includes(label.toLowerCase()),
	);
	if (usedMetricLabels.length > 4) {
		return "Narrative contains more than four decision-relevant metrics.";
	}
	if (
		evidence.projectedWorkOrderLateHours === null &&
		/\b(?:expected|projected|forecast)\b[^.!?]{0,80}\b\d+(?:\.\d+)?\s+hours?\s+late\b/i.test(value)
	) {
		return "Narrative invents a work-order late-hour total when the projection is unavailable.";
	}
	if (
		evidence.projectedWorkOrderLateHours === null &&
		!/\b(?:late-hour|delivery-delay|work-order finish)\b[^.!?]{0,100}\b(?:not calculated|cannot be calculated|unavailable|not converted)\b|\b(?:not calculated|cannot be calculated|unavailable)\b[^.!?]{0,100}\b(?:routing|predecessor|parallel)/i.test(
			value,
		)
	) {
		return "Narrative must explain why the work-order late-hour total is unavailable.";
	}
	if (/\b\d+(?:\.\d+)?%\s+slower than (?:the )?historical (?:median|cycle)/i.test(value)) {
		return "Cycle-duration comparisons must use longer or shorter, not slower.";
	}
	if (/\b\d+(?:\.\d+)?%\s+(?:longer|shorter)[^.!?]*\b(?:pace|rate)\b/i.test(value)) {
		return "Production-rate comparisons must use slower, faster, or below pace.";
	}
	if (
		evidence.narrativeBrief.usesEstimatedDuration &&
		/\b(?:needs?|remaining|production)\b.*\bhours?\b/i.test(value) &&
		!/\bestimat(?:e|ed|ion)\b/i.test(value)
	) {
		return "Estimated remaining duration must be labelled estimated.";
	}

	const referencedWorkOrders = [...value.matchAll(/\bwork order\s+([a-zA-Z0-9_-]+)\b/gi)].map(
		(match) => match[1] ?? "",
	);
	const contentionWorkOrderRefs = evidence.operations.flatMap((operation) =>
		operation.claims.flatMap((claim) =>
			Array.isArray(claim.statementData.overlappingWorkOrders)
				? claim.statementData.overlappingWorkOrders.filter(
						(workOrderRef): workOrderRef is string => typeof workOrderRef === "string",
					)
				: [],
		),
	);
	const briefWorkOrderRefs = [
		evidence.narrativeBrief.strongestEvidence,
		evidence.narrativeBrief.consequence,
	]
		.filter((text): text is string => Boolean(text))
		.flatMap((text) =>
			[...text.matchAll(/\bwork order\s+([a-zA-Z0-9_-]+)\b/gi)].map((match) => match[1] ?? ""),
		);
	const allowedWorkOrderRefs = new Set([
		evidence.workOrderRef,
		...evidence.narrativeBrief.relatedWorkOrderRefs,
		...contentionWorkOrderRefs,
		...briefWorkOrderRefs,
	]);
	for (const workOrderRef of referencedWorkOrders) {
		if (/\d/.test(workOrderRef) && !allowedWorkOrderRefs.has(workOrderRef)) {
			return `Narrative references unsupported work order ${workOrderRef}.`;
		}
	}

	const knownMachines = new Set(evidence.operations.map((operation) => operation.machineName));
	for (const machine of value.match(
		/\b(?:(?:VMC|CNC|HMC|MC)[-_ ]?[A-Za-z0-9-]+|Machine[-_ ]?[A-Za-z-]*\d[A-Za-z0-9-]*)\b/g,
	) ?? []) {
		if (![...knownMachines].some((known) => known.toLowerCase() === machine.toLowerCase())) {
			return `Narrative references unsupported machine ${machine}.`;
		}
	}

	const directCauseLabels = evidence.selectedNarrativeClaims
		.filter((claim) => claim.type === "recorded_downtime")
		.map((claim) => String(claim.statementData.label).toLowerCase());
	const unsupportedCausePattern = /\b(?:because of|caused by|due to)\s+(?:an?\s+)?([^.,;]+)/gi;
	for (const match of value.matchAll(unsupportedCausePattern)) {
		const causeText = (match[1] ?? "").toLowerCase();
		if (
			/\b(spindle|operator|material|quality|tooling|tool|maintenance|alarm|vibration|breakdown|setup|rework|shift|stoppage)\b/.test(
				causeText,
			) &&
			!directCauseLabels.some((label) => causeText.includes(label))
		) {
			return "Narrative states a shop-floor cause that is not directly supported.";
		}
	}
	if (
		evidence.narrativeBrief.relationshipStrengths.routing_exposure === "inferred" &&
		/\b(?:is|are)\s+blocked\b|\bcannot start\b|\bmust wait\b/i.test(value)
	) {
		return "Narrative presents inferred routing as a confirmed blocking relationship.";
	}
	if (/\boperator\b.*\b(?:caused|responsible|fault|slow)\b/i.test(value)) {
		return "Narrative converts operator context into unsupported blame.";
	}
	if (
		/\b(?:stopped|feed hold|program stopped)\b.*\b(?:caused by|failure|root cause)\b/i.test(value)
	) {
		return "Narrative converts machine-state evidence into an unsupported root cause.";
	}
	if (
		/the available records do not establish the shop-floor cause of the measured schedule risk/i.test(
			value,
		)
	) {
		return "Narrative uses the retired generic unknown-cause boilerplate.";
	}

	const sentences = sentenceCount(value);
	if (sentences < 3 || sentences > 7) {
		return "Narrative must contain three to seven complete sentences.";
	}
	const diagnosis = evidence.riskDiagnosis;
	if (diagnosis.primaryRiskNature === "measured_execution") {
		const readableComparison = diagnosis.historicalComparisonPresentation?.supervisorLabel;
		const exactComparison = diagnosis.historicalComparisonPresentation?.exactLabel;
		if (
			readableComparison &&
			exactComparison &&
			!value.toLowerCase().includes(readableComparison.toLowerCase()) &&
			!value.toLowerCase().includes(exactComparison.toLowerCase())
		) {
			return "Narrative omits the approved measured-performance finding.";
		}
	}
	if (
		diagnosis.primaryRiskNature === "execution_visibility" &&
		!/\b(?:cannot|could not|unable to)\s+(?:yet\s+)?confirm\b|\bmissing (?:live |observed )?(?:production|execution|cycle)|\bno\b[^.!?]{0,60}\bmeasured (?:production )?cycle\b|\bmeasured (?:production )?cycle (?:is|was) not recorded\b|\bproduction time records? could not be used\b/i.test(
			value,
		)
	) {
		return "Narrative omits the supplied execution-visibility finding.";
	}
	if (
		diagnosis.primaryRiskNature === "planning_assumption" &&
		!/\bplanned cycle time\b|\bplanned assumptions?\b|\bestimated\b/i.test(value)
	) {
		return "Narrative omits the supplied planning-assumption finding.";
	}
	const statedConfidence = value.match(/\bconfidence is (low|moderate|high)\b/i)?.[1];
	if (statedConfidence) {
		const allowedConfidence = new Set(
			Object.values(diagnosis.confidence).filter((item) => item !== "none"),
		);
		if (!allowedConfidence.has(statedConfidence.toLowerCase() as "low" | "moderate" | "high")) {
			return `Narrative uses unsupported confidence ${statedConfidence.toLowerCase()}.`;
		}
	}
	return null;
}

export function deterministicWorkOrderReports(
	evidenceItems: OtdWorkOrderEvidence[],
): OtdWorkOrderReport[] {
	return evidenceItems.map((evidence) => ({
		workOrderRef: evidence.workOrderRef,
		partNo: evidence.partNo,
		severity: evidence.severity,
		riskScore: evidence.riskScore,
		confidence: evidence.confidence,
		riskDiagnosis: evidence.riskDiagnosis,
		drivingScheduledOperationId: evidence.drivingScheduledOperationId,
		projectedWorkOrderFinishDate: evidence.projectedWorkOrderFinishDate,
		projectedWorkOrderLateHours: evidence.projectedWorkOrderLateHours,
		whyNow: evidence.narrativeBrief.whyNow,
		explanation: evidence.deterministicNarrative,
		evidencePanels: evidence.evidencePanels,
		explanationSource: "deterministic fallback",
	}));
}

export function applyLlmWorkOrderNarratives(
	evidenceItems: OtdWorkOrderEvidence[],
	narratives: LlmWorkOrderNarrative[],
): AppliedLlmWorkOrderNarratives {
	const narrativesByWorkOrder = new Map<string, LlmWorkOrderNarrative>();
	const duplicates = new Set<string>();
	for (const narrative of narratives) {
		if (narrativesByWorkOrder.has(narrative.workOrderRef)) {
			duplicates.add(narrative.workOrderRef);
		}
		narrativesByWorkOrder.set(narrative.workOrderRef, narrative);
	}

	let llmNarratives = 0;
	const rejected: AppliedLlmWorkOrderNarratives["rejected"] = [];
	const workOrders = evidenceItems.map((evidence): OtdWorkOrderReport => {
		const narrative = narrativesByWorkOrder.get(evidence.workOrderRef);
		let reason: string | null = null;
		if (!narrative) reason = "The model did not return a work-order narrative.";
		else if (duplicates.has(evidence.workOrderRef))
			reason = "The model returned duplicate work-order narratives.";
		else reason = validateNarrative(narrative.explanation, evidence);

		if (reason) {
			rejected.push({ workOrderRef: evidence.workOrderRef, reason });
			return deterministicWorkOrderReports([evidence])[0] as OtdWorkOrderReport;
		}
		llmNarratives += 1;
		return {
			...deterministicWorkOrderReports([evidence])[0],
			explanation: narrative?.explanation.trim() ?? evidence.deterministicNarrative,
			explanationSource: "llm",
		} as OtdWorkOrderReport;
	});

	return {
		workOrders,
		llmNarratives,
		fallbackNarratives: workOrders.length - llmNarratives,
		rejected,
	};
}
