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
	if (type === "cycle_elapsed_gap") return 29;
	if (type === "planner_lineage") return 27;
	if (type === "telemetry_provenance") return 24;
	if (type === "flow_fragmentation") return 21;
	if (type === "repeated_micro_loss") return 30;
	if (type === "risk_acceleration") return 32;
	if (type === "counterfactual_delay") return 31;
	if (type === "factory_ripple") return 27;
	if (type === "cross_work_order_pattern") return 8;
	if (type === "probabilistic_finish") return 26;
	if (type === "schedule_assumption") return 29;
	if (type === "downtime_truth") return 16;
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

	add(
		drivingClaims
			.filter(
				(claim) =>
					claim.type === "risk_acceleration" && claim.statementData.direction === "worsening",
			)
			.toSorted((a, b) => insightScore(b) - insightScore(a))[0],
	);
	if (selected.length < 2) {
		add(
			drivingClaims
				.filter((claim) => claim.type === "probabilistic_finish")
				.toSorted((a, b) => insightScore(b) - insightScore(a))[0],
		);
	}

	const driverPriority: OtdEvidenceClaim["type"][] =
		diagnosis.primaryRiskNature === "measured_execution"
			? [
					"repeated_micro_loss",
					"cycle_elapsed_gap",
					"schedule_assumption",
					"capacity_shortfall",
					"pace_gap",
					"not_started",
					"upstream_blocked",
				]
			: ["recorded_downtime", "capacity_shortfall", "not_started", "upstream_blocked", "pace_gap"];
	const primaryDriver = driverPriority
		.flatMap((type) =>
			drivingClaims
				.filter((claim) => claim.type === type)
				.toSorted((a, b) => insightScore(b) - insightScore(a)),
		)
		.at(0);
	if (selected.length < 3) add(primaryDriver);

	// Consequences must explain this work order before any portfolio-level pattern.
	// Counterfactual impact says how much the driver matters; routing exposure says
	// what work may be affected next. A reused operation number is never allowed to
	// displace either of those supervisor-facing facts.
	const consequencePriority: OtdEvidenceClaim["type"][] = [
		"counterfactual_delay",
		"routing_exposure",
		"machine_contention",
		"factory_ripple",
		"flow_fragmentation",
	];
	for (const type of consequencePriority) {
		if (selected.length >= 4) break;
		add(
			drivingClaims
				.filter((claim) => claim.type === type)
				.toSorted((a, b) => insightScore(b) - insightScore(a))[0],
		);
	}

	if (selected.length < 4) {
		add(
			drivingClaims
				.filter((claim) => claim.type === "data_quality")
				.toSorted((a, b) => insightScore(b) - insightScore(a))[0],
		);
	}

	// Keep the outcome plus at most three distinct decision-relevant claims.
	return selected.slice(0, 4);
}
