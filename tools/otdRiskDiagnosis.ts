import type { OtdRiskNarrativeEvidence } from "./generateOtdRiskReport.js";

export type OtdRiskNature =
	| "measured_execution"
	| "routing_cascade"
	| "capacity_conflict"
	| "planning_assumption"
	| "execution_visibility"
	| "proven_cause";

export type OtdDiagnosisConfidence = "low" | "moderate" | "high";

export interface OtdClaimConfidence {
	scheduleRisk: OtdDiagnosisConfidence;
	performanceDiagnosis: OtdDiagnosisConfidence | "none";
	routingImpact: OtdDiagnosisConfidence | "none";
	machineCapacityImpact: OtdDiagnosisConfidence | "none";
	rootCause: OtdDiagnosisConfidence | "none";
}

export interface OtdSupervisorFinding {
	type:
		| "proven_cause"
		| "measured_abnormality"
		| "visibility_gap"
		| "planning_dependency"
		| "routing_exposure"
		| "capacity_pressure"
		| "schedule_exposure";
	finding: string;
	whyItMatters: string;
	evidenceStrength: OtdDiagnosisConfidence;
	supportingClaimIds: string[];
}

export interface SupervisorMetricPresentation {
	exactLabel: string;
	supervisorLabel: string;
	ratio: number | null;
	calculation: string | null;
}

export interface OtdRiskDiagnosis {
	primaryRiskNature: OtdRiskNature;
	secondaryRiskNatures: OtdRiskNature[];
	displayLabel: string;
	finding: OtdSupervisorFinding;
	confidence: OtdClaimConfidence;
	supportingClaimIds: string[];
	historicalComparisonPresentation: SupervisorMetricPresentation | null;
}

export interface DiagnosisClaim {
	claimId: string;
	type: string;
	operationId: number;
	relationshipStrength: "direct" | "derived" | "inferred" | "correlated";
	claimConfidence?: "high" | "moderate" | "low" | "none";
	label: string;
}

function confidenceOrNone(claim: DiagnosisClaim | undefined): OtdDiagnosisConfidence | "none" {
	if (!claim) return "none";
	if (claim.claimConfidence && claim.claimConfidence !== "none") return claim.claimConfidence;
	if (claim.relationshipStrength === "direct" || claim.relationshipStrength === "derived")
		return "high";
	if (claim.relationshipStrength === "inferred") return "moderate";
	return "low";
}

function confidenceOrFallback(
	claim: DiagnosisClaim | undefined,
	fallback: OtdDiagnosisConfidence,
): OtdDiagnosisConfidence {
	const confidence = confidenceOrNone(claim);
	return confidence === "none" ? fallback : confidence;
}

function diagnosisLabel(primary: OtdRiskNature, secondary: OtdRiskNature[]): string {
	const labels: Record<OtdRiskNature, string> = {
		measured_execution: "Measured production slowdown",
		routing_cascade: "Routing exposure",
		capacity_conflict: "Shared-machine capacity conflict",
		planning_assumption: "Planning-dependent projection",
		execution_visibility: "Execution evidence missing",
		proven_cause: "Recorded shop-floor cause",
	};
	return [labels[primary], ...secondary.slice(0, 1).map((nature) => labels[nature])].join(" · ");
}

export function cycleComparisonPresentation(
	differencePercent: number | null | undefined,
	currentCycleMinutes: number | null | undefined,
	historicalMedianMinutes: number | null | undefined,
): SupervisorMetricPresentation | null {
	if (
		differencePercent === null ||
		differencePercent === undefined ||
		currentCycleMinutes === null ||
		currentCycleMinutes === undefined ||
		historicalMedianMinutes === null ||
		historicalMedianMinutes === undefined ||
		historicalMedianMinutes <= 0
	) {
		return null;
	}
	const roundedPercent = Number(differencePercent.toFixed(1));
	const ratio = currentCycleMinutes / historicalMedianMinutes;
	let supervisorLabel: string;
	if (ratio >= 3) supervisorLabel = `about ${ratio.toFixed(1)} times the normal cycle time`;
	else if (ratio >= 2) supervisorLabel = "more than twice the normal cycle time";
	else if (ratio >= 1.5) supervisorLabel = "about one and a half times the normal cycle time";
	else supervisorLabel = `${roundedPercent}% longer than comparable completed work`;
	return {
		exactLabel: `${roundedPercent}% longer than comparable completed work`,
		supervisorLabel,
		ratio: Number(ratio.toFixed(4)),
		calculation: `${currentCycleMinutes} / ${historicalMedianMinutes} = ${ratio.toFixed(4)} times the historical median cycle time`,
	};
}

export function classifyOtdRiskDiagnosis(input: {
	driving: OtdRiskNarrativeEvidence;
	claims: DiagnosisClaim[];
}): OtdRiskDiagnosis {
	const { driving, claims } = input;
	const drivingClaims = claims.filter(
		(claim) => claim.operationId === driving.scheduledOperationId,
	);
	const claim = (type: string) => drivingClaims.find((candidate) => candidate.type === type);
	const outcome = claims.find((candidate) => candidate.type === "work_order_lateness");
	const cause = claim("recorded_downtime");
	const pace = claim("pace_gap");
	const history = claim("historical_deviation");
	const routing = claim("routing_exposure");
	const machine = claim("machine_contention");
	const capacity = claim("capacity_shortfall");
	const planningDependent = driving.cycleTimeSource === "estimated";
	const measuredExecution =
		driving.cycleTimeSource === "observed" && (pace !== undefined || history !== undefined);
	const plannedFinishPassed =
		new Date(driving.plannedFinishDate).getTime() <
		new Date(
			driving.workOrderImpact.delayBreakdown?.calculationTime ?? new Date().toISOString(),
		).getTime();
	const visibilityGap =
		plannedFinishPassed &&
		(planningDependent ||
			driving.actualStartTime === null ||
			(driving.quantityProduced === 0 && driving.currentCycleTimeMinutes === null));
	const confirmedRouting =
		routing?.relationshipStrength === "direct" || routing?.relationshipStrength === "derived";
	// Planned-window overlap alone is a warning, not a proven capacity conflict.
	const confirmedCapacityConflict =
		machine !== undefined &&
		(machine.relationshipStrength === "direct" || machine.relationshipStrength === "derived");

	let primaryRiskNature: OtdRiskNature;
	if (cause) primaryRiskNature = "proven_cause";
	else if (measuredExecution) primaryRiskNature = "measured_execution";
	else if (visibilityGap) primaryRiskNature = "execution_visibility";
	else if (planningDependent) primaryRiskNature = "planning_assumption";
	else if (confirmedRouting) primaryRiskNature = "routing_cascade";
	else primaryRiskNature = "routing_cascade";

	const secondaryRiskNatures: OtdRiskNature[] = [];
	const addSecondary = (nature: OtdRiskNature, condition: boolean) => {
		if (condition && nature !== primaryRiskNature && !secondaryRiskNatures.includes(nature))
			secondaryRiskNatures.push(nature);
	};
	addSecondary("measured_execution", measuredExecution);
	addSecondary("routing_cascade", routing !== undefined);
	addSecondary("capacity_conflict", confirmedCapacityConflict);
	addSecondary("execution_visibility", visibilityGap);
	addSecondary("planning_assumption", planningDependent);

	const historyPresentation = cycleComparisonPresentation(
		driving.historicalComparison?.cycleDurationDifferencePercent,
		driving.historicalComparison?.currentCycleTimeMinutes,
		driving.historicalComparison?.historicalMedianCycleTimeMinutes,
	);
	let finding: OtdSupervisorFinding;
	if (cause) {
		finding = {
			type: "proven_cause",
			finding: `Operation ${driving.operationNumber} has a directly linked shop-floor cause: ${cause.label}.`,
			whyItMatters:
				"The delay has linked event evidence, so the report can explain more than the schedule symptom.",
			evidenceStrength: confidenceOrFallback(cause, "low"),
			supportingClaimIds: [cause.claimId],
		};
	} else if (measuredExecution && historyPresentation && history) {
		finding = {
			type: "measured_abnormality",
			finding: `Operation ${driving.operationNumber} is taking ${historyPresentation.supervisorLabel}.`,
			whyItMatters:
				"The schedule warning is supported by measured execution, not only an expired planned date.",
			evidenceStrength: confidenceOrFallback(history, "moderate"),
			supportingClaimIds: [history.claimId],
		};
	} else if (measuredExecution && pace) {
		finding = {
			type: "measured_abnormality",
			finding: `Operation ${driving.operationNumber} is running ${pace.label}.`,
			whyItMatters:
				"The operation's observed production pace is below the pace required by the schedule.",
			evidenceStrength: confidenceOrFallback(pace, "moderate"),
			supportingClaimIds: [pace.claimId],
		};
	} else if (visibilityGap) {
		finding = {
			type: "visibility_gap",
			finding: `The schedule shows a major risk for Operation ${driving.operationNumber}, but live production evidence cannot confirm its actual pace.`,
			whyItMatters:
				"The warning may reflect real delay, missing execution reporting, stale operation status, or a planning assumption.",
			evidenceStrength: "moderate",
			supportingClaimIds: drivingClaims
				.filter((candidate) =>
					["capacity_shortfall", "data_quality", "not_started"].includes(candidate.type),
				)
				.map((candidate) => candidate.claimId),
		};
	} else if (planningDependent) {
		finding = {
			type: "planning_dependency",
			finding: `Operation ${driving.operationNumber}'s remaining duration depends on planned cycle time rather than measured execution.`,
			whyItMatters:
				"The schedule exposure is valid, but its size can change when observed production becomes available.",
			evidenceStrength: "moderate",
			supportingClaimIds: drivingClaims
				.filter((candidate) => ["capacity_shortfall", "data_quality"].includes(candidate.type))
				.map((candidate) => candidate.claimId),
		};
	} else if (routing) {
		finding = {
			type: "routing_exposure",
			finding:
				routing.relationshipStrength === "inferred" && capacity
					? `Operation ${driving.operationNumber} has work remaining after its planned finish, with later routing work now exposed.`
					: `Operation ${driving.operationNumber} is exposing later routing work to delay.`,
			whyItMatters:
				routing.relationshipStrength === "inferred"
					? "The local schedule miss is measured, while its downstream spread remains a warning rather than a confirmed dependency."
					: "A local schedule problem may spread beyond the current operation.",
			evidenceStrength: confidenceOrFallback(routing, "low"),
			supportingClaimIds: [routing.claimId],
		};
	} else {
		finding = {
			type: "schedule_exposure",
			finding: `Operation ${driving.operationNumber} is the largest calculated schedule concern in this work order.`,
			whyItMatters: "Its projected effect is larger than the other supplied operation risks.",
			evidenceStrength: "moderate",
			supportingClaimIds: outcome ? [outcome.claimId] : [],
		};
	}

	const supportingClaimIds = [
		...(outcome ? [outcome.claimId] : []),
		...finding.supportingClaimIds,
		...(routing ? [routing.claimId] : []),
		...(confirmedCapacityConflict && machine ? [machine.claimId] : []),
	].filter((id, index, all) => all.indexOf(id) === index);

	return {
		primaryRiskNature,
		secondaryRiskNatures,
		displayLabel:
			primaryRiskNature === "routing_cascade" && !confirmedRouting
				? "Schedule overrun · Routing warning"
				: diagnosisLabel(primaryRiskNature, secondaryRiskNatures),
		finding,
		confidence: {
			scheduleRisk: confidenceOrFallback(outcome, "moderate"),
			performanceDiagnosis:
				confidenceOrNone(history) !== "none" ? confidenceOrNone(history) : confidenceOrNone(pace),
			routingImpact: confidenceOrNone(routing),
			machineCapacityImpact: confidenceOrNone(machine),
			rootCause: confidenceOrNone(cause),
		},
		supportingClaimIds,
		historicalComparisonPresentation: historyPresentation,
	};
}
