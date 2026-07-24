export type EvidenceLevel = "proven" | "recorded" | "inferred" | "correlated" | "unavailable";

export type ClaimConfidence = "high" | "moderate" | "low" | "none";

export interface RelationshipEvidenceInput {
	label: string;
	value: string | number | boolean | null;
}

export interface RelationshipEvidenceSource {
	recordType: string;
	recordId?: string | number;
	relationship: string;
}

export interface RelationshipEvidence {
	claimType: string;
	claim: string;
	evidenceLevel: EvidenceLevel;
	confidence: ClaimConfidence;
	/**
	 * True only when the relationship is strong enough to support causal wording.
	 * Recorded or proven observations are not automatically causes.
	 */
	supportsCausalConclusion?: boolean;
	provenFacts: string[];
	unsupportedConclusion?: string;
	limitationReason?: string;
	missingRelationships: string[];
	calculation?: string;
	inputsUsed: RelationshipEvidenceInput[];
	sourceRecords: RelationshipEvidenceSource[];
	dataQualityIssues: string[];
}

const MAX_CONFIDENCE_BY_LEVEL: Record<EvidenceLevel, ClaimConfidence> = {
	proven: "high",
	recorded: "high",
	inferred: "moderate",
	correlated: "low",
	unavailable: "none",
};

const CONFIDENCE_WEIGHT: Record<ClaimConfidence, number> = {
	none: 0,
	low: 1,
	moderate: 2,
	high: 3,
};

export function validateRelationshipEvidence(evidence: RelationshipEvidence): string[] {
	const errors: string[] = [];
	if (
		CONFIDENCE_WEIGHT[evidence.confidence] >
		CONFIDENCE_WEIGHT[MAX_CONFIDENCE_BY_LEVEL[evidence.evidenceLevel]]
	) {
		errors.push(
			`${evidence.evidenceLevel} evidence cannot have ${evidence.confidence} confidence.`,
		);
	}
	if (evidence.evidenceLevel === "correlated" || evidence.evidenceLevel === "unavailable") {
		if (!evidence.unsupportedConclusion?.trim()) {
			errors.push(`${evidence.evidenceLevel} evidence requires an unsupported conclusion.`);
		}
		if (!evidence.limitationReason?.trim()) {
			errors.push(`${evidence.evidenceLevel} evidence requires a limitation reason.`);
		}
		if (evidence.missingRelationships.length === 0) {
			errors.push(`${evidence.evidenceLevel} evidence requires a missing relationship.`);
		}
	}
	if (
		evidence.supportsCausalConclusion &&
		evidence.evidenceLevel !== "proven" &&
		evidence.evidenceLevel !== "recorded"
	) {
		errors.push(`${evidence.evidenceLevel} evidence cannot support a causal conclusion.`);
	}
	return errors;
}

export function assertRelationshipEvidence(evidence: RelationshipEvidence): RelationshipEvidence {
	const errors = validateRelationshipEvidence(evidence);
	if (errors.length > 0) {
		throw new Error(`Invalid relationship evidence: ${errors.join(" ")}`);
	}
	return evidence;
}
