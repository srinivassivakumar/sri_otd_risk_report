import type { OtdEvidenceClaim } from "./buildOtdEvidenceGraph.js";
import type { OtdRiskDiagnosis } from "./otdRiskDiagnosis.js";

function confidenceScore(claim: OtdEvidenceClaim): number {
	if (claim.claimConfidence === "high") return 30;
	if (claim.claimConfidence === "moderate") return 20;
	if (claim.claimConfidence === "low") return 8;
	if (claim.relationshipStrength === "direct" || claim.relationshipStrength === "derived")
		return 25;
	if (claim.relationshipStrength === "inferred") return 12;
	return 5;
}

function distinctivenessScore(type: OtdEvidenceClaim["type"]): number {
	if (type === "recorded_downtime") return 30;
	if (type === "historical_deviation") return 28;
	if (type === "pace_gap") return 25;
	if (type === "routing_exposure") return 22;
	if (type === "machine_contention") return 18;
	if (type === "data_quality") return 20;
	return 10;
}

function insightScore(claim: OtdEvidenceClaim): number {
	return claim.importance + confidenceScore(claim) + distinctivenessScore(claim.type);
}

export function selectOtdSupervisorInsights(input: {
	claims: OtdEvidenceClaim[];
	drivingOperationId: number;
	diagnosis: OtdRiskDiagnosis;
}): OtdEvidenceClaim[] {
	const { claims, drivingOperationId, diagnosis } = input;
	const drivingClaims = claims.filter((claim) => claim.operationId === drivingOperationId);
	const selected: OtdEvidenceClaim[] = [];
	const add = (claim: OtdEvidenceClaim | undefined) => {
		if (claim && !selected.some((candidate) => candidate.claimId === claim.claimId))
			selected.push(claim);
	};

	add(claims.find((claim) => claim.type === "work_order_lateness"));
	for (const claimId of diagnosis.finding.supportingClaimIds) {
		add(claims.find((claim) => claim.claimId === claimId));
	}

	const driverPriority: OtdEvidenceClaim["type"][] =
		diagnosis.primaryRiskNature === "measured_execution"
			? ["capacity_shortfall", "pace_gap", "not_started", "upstream_blocked"]
			: ["recorded_downtime", "capacity_shortfall", "not_started", "upstream_blocked", "pace_gap"];
	const primaryDriver = driverPriority
		.flatMap((type) =>
			drivingClaims
				.filter((claim) => claim.type === type)
				.toSorted((a, b) => insightScore(b) - insightScore(a)),
		)
		.at(0);
	add(primaryDriver);

	const consequence = drivingClaims
		.filter((claim) => ["routing_exposure", "machine_contention"].includes(claim.type))
		.toSorted((a, b) => insightScore(b) - insightScore(a))[0];
	add(consequence);

	// Keep the outcome plus at most three distinct decision-relevant claims.
	return selected.slice(0, 4);
}
