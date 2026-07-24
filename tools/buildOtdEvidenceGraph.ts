import type { EvidencePanel } from "./generateOtdRiskHtml.js";
import type { OtdRiskNarrativeEvidence } from "./generateOtdRiskReport.js";
import {
	classifyOtdRiskDiagnosis,
	type OtdRiskDiagnosis,
	type OtdRiskNature,
} from "./otdRiskDiagnosis.js";
import { metricFormula } from "./otdMetricDefinitions.js";
import type { RelationshipEvidence } from "./relationshipEvidence.js";
import { selectOtdSupervisorInsights } from "./selectOtdSupervisorInsights.js";

export type EvidenceStrength = "direct" | "derived" | "inferred" | "correlated";
export type EvidenceConfidence = "low" | "moderate" | "high";

export type OtdEvidenceClaimType =
	| "operation_risk"
	| "not_started"
	| "upstream_blocked"
	| "capacity_shortfall"
	| "pace_gap"
	| "historical_deviation"
	| "routing_exposure"
	| "machine_contention"
	| "recorded_downtime"
	| "operational_signal"
	| "work_order_lateness"
	| "critical_path_driver"
	| "data_quality";

export interface OtdEvidenceClaim {
	claimId: string;
	type: OtdEvidenceClaimType;
	operationId: number;
	importance: number;
	relationshipStrength: EvidenceStrength;
	claimConfidence?: "high" | "moderate" | "low" | "none";
	label: string;
	statementData: Record<string, string | number | boolean | null | string[] | number[]>;
	evidence: EvidencePanel;
}

export interface OtdWorkOrderOperationEvidence {
	scheduledOperationId: number;
	operationNumber: number;
	operationName: string;
	machineName: string;
	severity: "watch" | "at risk";
	claims: OtdEvidenceClaim[];
}

export interface OtdWorkOrderEvidence {
	workOrderRef: string;
	partNo: string;
	severity: "watch" | "at risk";
	riskScore: number;
	confidence: EvidenceConfidence;
	confidenceReasons: string[];
	drivingScheduledOperationId: number;
	projectedWorkOrderFinishDate: string | null;
	projectedWorkOrderLateHours: number | null;
	operations: OtdWorkOrderOperationEvidence[];
	candidateClaims: OtdEvidenceClaim[];
	selectedNarrativeClaims: OtdEvidenceClaim[];
	riskDiagnosis: OtdRiskDiagnosis;
	narrativeBrief: OtdSupervisorNarrativeBrief;
	deterministicNarrative: string;
	evidencePanels: EvidencePanel[];
}

export interface OtdSupervisorNarrativeBrief {
	workOrderRef: string;
	severity: "watch" | "at risk";
	confidence: EvidenceConfidence;
	outcome: {
		label: string;
		confidence: EvidenceConfidence;
	};
	diagnosis: {
		type: OtdRiskNature;
		label: string;
		finding: string;
		whyItMatters: string;
		confidence: EvidenceConfidence;
	};
	whyNow: string;
	drivingOperation: {
		display: string;
		operationNumber: number;
		operationName: string;
		machineName: string;
		partNo: string;
	};
	strongestEvidence: string | null;
	consequence: string | null;
	importantDistinction: string;
	rootCauseStatus: {
		status: "established" | "not_established";
		visibleInParagraph: boolean;
		summary: string;
	};
	projectedFinish: string | null;
	approvedClaims: Array<{
		claimId: string;
		type: OtdEvidenceClaimType;
		label: string;
		confidence: "high" | "moderate" | "low" | "none";
	}>;
	approvedMetricLabels: string[];
	relationshipStrengths: Record<string, EvidenceStrength>;
	usesEstimatedDuration: boolean;
}

function claimId(
	workOrderRef: string,
	operationId: number,
	type: OtdEvidenceClaimType,
	suffix = "",
): string {
	const safeWorkOrder = workOrderRef.replace(/[^a-zA-Z0-9_-]/g, "-");
	return `${safeWorkOrder}.operation-${operationId}.${type}${suffix}`;
}

function panel(
	label: string,
	why: string,
	calculation: string,
	inputsUsed: string[],
	sourceRecords: string[],
	extra: Partial<EvidencePanel> = {},
): EvidencePanel {
	return {
		label,
		why,
		calculation,
		inputsUsed,
		sourceRecords,
		evidenceLevel: "proven",
		confidence: "high",
		provenFacts: [why],
		...extra,
	};
}

function displayNumber(value: number, maximumFractionDigits = 1): string {
	return new Intl.NumberFormat("en-US", {
		maximumFractionDigits,
		minimumFractionDigits: 0,
	}).format(value);
}

function displayUtcDate(value: string | null): string | null {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return `${date.getUTCDate()} ${
		["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
			date.getUTCMonth()
		]
	} ${date.getUTCFullYear()}, ${String(date.getUTCHours()).padStart(
		2,
		"0",
	)}:${String(date.getUTCMinutes()).padStart(2, "0")} UTC`;
}

function displayUtcDay(value: string | null): string | null {
	return displayUtcDate(value)?.replace(/, \d{2}:\d{2} UTC$/, "") ?? null;
}

function confidenceForStrength(strength: EvidenceStrength): "high" | "moderate" | "low" {
	if (strength === "direct" || strength === "derived") return "high";
	if (strength === "inferred") return "moderate";
	return "low";
}

function levelForStrength(
	strength: EvidenceStrength,
): "proven" | "recorded" | "inferred" | "correlated" {
	if (strength === "direct" || strength === "derived") return "proven";
	if (strength === "inferred") return "inferred";
	return "correlated";
}

function relationshipPanel(
	relationship: RelationshipEvidence,
	label = relationship.claim,
): EvidencePanel {
	return panel(
		label,
		relationship.claim,
		relationship.calculation ?? "No causal calculation is available.",
		relationship.inputsUsed.map(({ label: inputLabel, value }) => `${inputLabel} ${value}`),
		relationship.sourceRecords.map(
			(source) =>
				`${source.recordType}${source.recordId === undefined ? "" : `.id=${source.recordId}`}: ${source.relationship}`,
		),
		{
			entityType: "cause_or_signal",
			evidenceLevel: relationship.evidenceLevel,
			confidence: relationship.confidence,
			provenFacts: relationship.provenFacts,
			unsupportedConclusion: relationship.unsupportedConclusion,
			limitationReason: relationship.limitationReason,
			missingRelationships: relationship.missingRelationships,
			dataQualityIssues: relationship.dataQualityIssues,
		},
	);
}

function buildOperationClaims(evidence: OtdRiskNarrativeEvidence): OtdEvidenceClaim[] {
	const claims: OtdEvidenceClaim[] = [];
	const baseImportance = evidence.severity === "at risk" ? 80 : 55;

	claims.push({
		claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "operation_risk"),
		type: "operation_risk",
		operationId: evidence.scheduledOperationId,
		importance: baseImportance,
		relationshipStrength: "derived",
		label: `Operation ${evidence.operationNumber}`,
		statementData: {
			severity: evidence.severity,
			operationNumber: evidence.operationNumber,
		},
		evidence: panel(
			`Operation ${evidence.operationNumber}`,
			"The operation crossed the configured OTD risk rules.",
			"Classification is produced deterministically from the operation-risk feature policy.",
			[
				`notStarted ${evidence.notStarted}`,
				`upstreamBlocked ${evidence.upstreamBlocked}`,
				`hoursShort ${evidence.hoursShort ?? "not available"}`,
				`upcomingUnavailabilityHours ${evidence.upcomingUnavailabilityHours}`,
			],
			[`scheduled_operations.id=${evidence.scheduledOperationId}`],
		),
	});

	if (evidence.notStarted) {
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "not_started"),
			type: "not_started",
			operationId: evidence.scheduledOperationId,
			importance: 96,
			relationshipStrength: "derived",
			label: `Operation ${evidence.operationNumber}`,
			statementData: {
				plannedFinishDate: evidence.plannedFinishDate,
				actualStartTime: evidence.actualStartTime,
			},
			evidence: panel(
				`Operation ${evidence.operationNumber}`,
				"No production start is recorded even though its planned start has passed.",
				"notStarted = actualStartTime is null AND current time is later than plannedStartDate.",
				[
					`actualStartTime ${evidence.actualStartTime ?? "not available"}`,
					`quantityProduced ${evidence.quantityProduced}`,
				],
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
				],
			),
		});
	}

	if (evidence.upstreamBlocked) {
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "upstream_blocked"),
			type: "upstream_blocked",
			operationId: evidence.scheduledOperationId,
			importance: 94,
			relationshipStrength: "inferred",
			label: `Operation ${evidence.operationNumber}`,
			statementData: {
				blockingOperationIds: evidence.routing.blockingUpstreamOperations.map(
					(operation) => operation.scheduledOperationId,
				),
				blockingOperationNumbers: evidence.routing.blockingUpstreamOperations.map(
					(operation) => operation.operationNumber,
				),
			},
			evidence: panel(
				`Operation ${evidence.operationNumber}`,
				"An earlier operation in the same work-order sequence is still open.",
				"Fallback routing inference = same work order and smaller operation number with a non-completed status.",
				evidence.routing.blockingUpstreamOperations.map(
					(operation) =>
						`operation ${operation.operationNumber}, scheduledOperationId ${operation.scheduledOperationId}, status ${operation.status}`,
				),
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
				],
				{
					evidenceLevel: "inferred",
					confidence: evidence.routing.relationshipConfidence,
					provenFacts: evidence.routing.blockingUpstreamOperations.map(
						(operation) => `Operation ${operation.operationNumber} has a non-completed status.`,
					),
					inferredFacts: ["A smaller operation number suggests an earlier routing position."],
					unsupportedConclusion: "The earlier operation is a confirmed blocking dependency.",
					limitationReason:
						"Confidence is limited because a smaller operation number does not prove a predecessor relationship.",
					missingRelationships: ["confirmed predecessor relationship"],
				},
			),
		});
	}

	if ((evidence.hoursShort ?? 0) > 0) {
		const hoursDisplay = displayNumber(evidence.hoursShort ?? 0);
		const capacityLabel =
			evidence.remainingAvailableHours === 0
				? `about ${hoursDisplay} hours of production`
				: `about ${hoursDisplay} more production hours than available`;
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "capacity_shortfall"),
			type: "capacity_shortfall",
			operationId: evidence.scheduledOperationId,
			importance: Math.min(93, 68 + (evidence.hoursShort ?? 0)),
			relationshipStrength: "derived",
			claimConfidence: evidence.cycleTimeSource === "observed" ? "high" : "moderate",
			label: capacityLabel,
			statementData: {
				hoursShort: evidence.hoursShort,
				remainingQuantity: evidence.remainingQuantity,
				remainingAvailableHours: evidence.remainingAvailableHours,
			},
			evidence: panel(
				capacityLabel,
				evidence.remainingAvailableHours === 0
					? "The operation still has unfinished production, but no usable capacity remains before its planned finish."
					: "The production time still needed is greater than the usable machine capacity remaining before plan.",
				metricFormula("capacityShortfallHours"),
				[
					`remainingQuantity ${evidence.remainingQuantity}`,
					`${evidence.cycleTimeSource === "observed" ? "observedRate" : "plannedRateEstimate"} ${evidence.actualRate ?? "not available"}`,
					`cycleTimeSource ${evidence.cycleTimeSource}`,
					`remainingAvailableHours ${evidence.remainingAvailableHours ?? "not available"}`,
					...(evidence.capacityCalendarEvidence
						? [
								`calendarTimezone ${evidence.capacityCalendarEvidence.timezone}`,
								`calendarIds ${evidence.capacityCalendarEvidence.calendarIds.join(", ") || "none"}`,
								`shiftIds ${evidence.capacityCalendarEvidence.shiftIds.join(", ") || "none"}`,
								`shiftBreaksApplied ${evidence.capacityCalendarEvidence.shiftBreakCount}`,
								`globalBreaksApplied ${evidence.capacityCalendarEvidence.globalBreakCount}`,
								`weeklyOffDatesExcluded ${evidence.capacityCalendarEvidence.weeklyOffDatesExcluded.join(", ") || "none"}`,
								`holidayDatesExcluded ${evidence.capacityCalendarEvidence.holidayDatesExcluded.join(", ") || "none"}`,
								`machineUnavailableDatesExcluded ${evidence.capacityCalendarEvidence.machineUnavailableDatesExcluded.join(", ") || "none"}`,
							]
						: ["calendarEvidence not available"]),
					`hoursShort ${evidence.hoursShort}`,
				],
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
					...(evidence.capacityCalendarEvidence?.sourceTables ?? [
						`machine_unavailabilities for ${evidence.machineName}`,
					]),
				],
				{
					evidenceLevel: evidence.cycleTimeSource === "observed" ? "proven" : "inferred",
					confidence: evidence.cycleTimeSource === "observed" ? "high" : "moderate",
					provenFacts: [
						`Remaining quantity is ${evidence.remainingQuantity}.`,
						`Remaining available capacity before plan is ${evidence.remainingAvailableHours ?? "not available"} hours.`,
					],
					inferredFacts:
						evidence.cycleTimeSource === "estimated"
							? ["Remaining production duration uses planned cycle time."]
							: [],
					unsupportedConclusion:
						evidence.cycleTimeSource === "estimated"
							? "The remaining duration is fully supported by observed cycle-time performance."
							: undefined,
					limitationReason:
						evidence.cycleTimeSource === "estimated"
							? "Observed cycle time is missing, so planned cycle time supplies the remaining-duration estimate."
							: undefined,
					missingRelationships:
						evidence.cycleTimeSource === "estimated"
							? ["observed cycle events for this operation"]
							: [],
					dataQualityIssues: [
						...(evidence.cycleTimeSource === "estimated"
							? ["observed cycle time is unavailable"]
							: []),
						...(evidence.capacityCalendarEvidence?.dataQualityIssues ?? []),
					],
				},
			),
		});
	}

	if ((evidence.paceGapPercent ?? 0) > 0) {
		const paceDisplay = displayNumber(evidence.paceGapPercent ?? 0, 0);
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "pace_gap"),
			type: "pace_gap",
			operationId: evidence.scheduledOperationId,
			importance: Math.min(92, 65 + (evidence.paceGapPercent ?? 0) / 2),
			relationshipStrength: "derived",
			label: `${paceDisplay}% below the pace needed`,
			statementData: {
				paceGapPercent: evidence.paceGapPercent,
				requiredRate: evidence.requiredRate,
				actualRate: evidence.actualRate,
			},
			evidence: panel(
				`${paceDisplay}% below the pace needed`,
				"The observed production rate is slower than the rate required to complete the remaining quantity by plan.",
				metricFormula("paceGapPercent"),
				[
					`requiredRate ${evidence.requiredRate ?? "not available"} units/hour`,
					`actualRate ${evidence.actualRate ?? "not available"} units/hour`,
					`remainingQuantity ${evidence.remainingQuantity}`,
					`remainingAvailableHours ${evidence.remainingAvailableHours ?? "not available"}`,
				],
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
					`part_events.scheduled_operation_id=${evidence.scheduledOperationId}`,
				],
			),
		});
	}

	const historical = evidence.historicalComparison;
	if (
		historical?.cycleDurationDifferencePercent !== null &&
		historical?.cycleDurationDifferencePercent !== undefined &&
		historical.cycleDurationDifferencePercent > 0 &&
		(historical.confidence === "moderate" || historical.confidence === "high")
	) {
		const differencePercent = historical.cycleDurationDifferencePercent;
		const historyDisplay = displayNumber(differencePercent, 0);
		const exactDisplay = displayNumber(differencePercent, 2);
		const historicalConfidence =
			historical.confidence === "high" ? ("high" as const) : ("moderate" as const);
		claims.push({
			claimId: claimId(
				evidence.workOrderRef,
				evidence.scheduledOperationId,
				"historical_deviation",
			),
			type: "historical_deviation",
			operationId: evidence.scheduledOperationId,
			importance: Math.min(86, 55 + differencePercent / 2),
			relationshipStrength: "derived",
			claimConfidence: historicalConfidence,
			label: `${historyDisplay}% longer than comparable completed work`,
			statementData: {
				cycleDurationDifferencePercent: differencePercent,
				sampleSize: historical.sampleSize,
				currentCycleTimeMinutes: historical.currentCycleTimeMinutes,
				historicalMedianCycleTimeMinutes: historical.historicalMedianCycleTimeMinutes,
			},
			evidence: panel(
				`${historyDisplay}% longer than comparable completed work`,
				"The current observed cycle duration is longer than the median duration of the deterministically selected comparable completed work.",
				`(${historical.currentCycleTimeMinutes} - ${historical.historicalMedianCycleTimeMinutes}) / ${historical.historicalMedianCycleTimeMinutes} × 100 = ${exactDisplay}% longer cycle time; displayed as ${historyDisplay}%.`,
				[
					`currentCycleTimeMinutes ${historical.currentCycleTimeMinutes ?? "not available"}`,
					`historicalMedianCycleTimeMinutes ${historical.historicalMedianCycleTimeMinutes ?? "not available"}`,
					`historicalRange ${historical.historicalPercentile25Minutes ?? "not available"} to ${historical.historicalPercentile75Minutes ?? "not available"} min/unit`,
					`sampleSize ${historical.sampleSize}`,
					`completedOperationSampleSize ${historical.completedOperationSampleSize}`,
					`historyDates ${historical.historyStartDate ?? "not available"} to ${historical.historyEndDate ?? "not available"}`,
					`lookbackDaysUsed ${historical.lookbackDaysUsed}`,
					`targetSampleSize ${historical.targetSampleSize}`,
					`maximumSampleSize ${historical.maximumSampleSize}`,
					`maximumCyclesPerCompletedOperation ${historical.maximumCyclesPerCompletedOperation}`,
					`selectionPolicy ${historical.selectionPolicy}`,
					`inclusionCriteria ${historical.inclusionCriteria.join(", ")}`,
					`unavailableCriteria ${historical.unavailableCriteria.join(", ") || "none"}`,
					`exclusionReasons ${historical.exclusionReasons.join(", ") || "none"}`,
				],
				historical.sourceRecords,
				{
					evidenceLevel: "proven",
					confidence: historicalConfidence,
					provenFacts: [
						`Current observed cycle is ${historical.currentCycleTimeMinutes} min/unit.`,
						`Historical median is ${historical.historicalMedianCycleTimeMinutes} min/unit from ${historical.sampleSize} comparable cycles.`,
					],
					missingRelationships: historical.unavailableCriteria,
					dataQualityIssues: historical.exclusionReasons,
				},
			),
		});
	}

	if (evidence.routing.openDownstreamOperations.length > 0) {
		const operationNumbers = evidence.routing.openDownstreamOperations.map(
			(operation) => operation.operationNumber,
		);
		const relationships = evidence.routing.relationships.filter((relationship) =>
			evidence.routing.openDownstreamOperations.some(
				(operation) => operation.scheduledOperationId === relationship.toScheduledOperationId,
			),
		);
		const confirmed =
			relationships.length > 0 &&
			relationships.every((relationship) => relationship.basis === "confirmed predecessor");
		const routingConfidence = evidence.routing.relationshipConfidence;
		const contradictions = relationships.flatMap((relationship) => relationship.contradictions);
		const missingRelationships = [
			...new Set(relationships.flatMap((relationship) => relationship.missingRelationships)),
		];
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "routing_exposure"),
			type: "routing_exposure",
			operationId: evidence.scheduledOperationId,
			importance: Math.min(91, 65 + operationNumbers.length * 5),
			relationshipStrength: confirmed ? "direct" : "inferred",
			claimConfidence: routingConfidence,
			label: `Operation ${operationNumbers[0]}`,
			statementData: {
				downstreamOperationIds: evidence.routing.openDownstreamOperations.map(
					(operation) => operation.scheduledOperationId,
				),
				downstreamOperationNumbers: operationNumbers,
			},
			evidence: panel(
				`Operation ${operationNumbers[0]}`,
				confirmed
					? "A stored predecessor relationship places these operations later in the routing."
					: "These open operations have greater operation numbers, so they are treated as later routing steps that may be affected.",
				confirmed
					? "Use confirmed predecessor and successor relationships."
					: "Infer routing position from the same work order and greater operation number. This does not prove blocking or sequential execution.",
				[
					`currentOperationNumber ${evidence.operationNumber}`,
					`laterOperationNumbers ${operationNumbers.join(", ")}`,
					...evidence.routing.openDownstreamOperations.map(
						(operation) =>
							`Operation ${operation.operationNumber}: status ${operation.status}; produced ${operation.quantityProduced ?? "not available"}; planned ${operation.plannedStartDate ?? "not available"} to ${operation.plannedFinishDate ?? "not available"}; projected finish ${operation.projectedFinishDate ?? "not available"}`,
					),
				],
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
				],
				{
					evidenceLevel: confirmed ? "proven" : "inferred",
					confidence: routingConfidence,
					provenFacts: evidence.routing.openDownstreamOperations.map(
						(operation) =>
							`Operation ${operation.operationNumber} is an open step in work order ${evidence.workOrderRef}.`,
					),
					inferredFacts: confirmed
						? []
						: [
								`Greater operation numbers suggest that ${operationNumbers.join(", ")} are later routing steps.`,
							],
					unsupportedConclusion: confirmed
						? undefined
						: `${joinOperationNumbers(operationNumbers)} are blocked by Operation ${evidence.operationNumber}.`,
					limitationReason: confirmed
						? undefined
						: `Confidence is ${routingConfidence} to declare blocking because the database does not contain a confirmed predecessor relationship${
								contradictions.length > 0
									? ` and contains contradictory schedule or progress evidence: ${contradictions.join(" ")}`
									: ""
							}.`,
					missingRelationships,
					dataQualityIssues: contradictions,
				},
			),
		});
	}

	const overlaps = evidence.machineContention?.overlappingOperations ?? [];
	if (overlaps.length > 0) {
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "machine_contention"),
			type: "machine_contention",
			operationId: evidence.scheduledOperationId,
			importance: Math.min(88, 62 + overlaps.length * 6),
			relationshipStrength: "inferred",
			label: `${overlaps.length} other open operation${overlaps.length === 1 ? "" : "s"}`,
			statementData: {
				machineName: evidence.machineName,
				overlappingOperationIds: overlaps.map((operation) => operation.scheduledOperationId),
				overlappingWorkOrders: overlaps.map((operation) => operation.workOrderRef),
			},
			evidence: panel(
				`${overlaps.length} other open operation${overlaps.length === 1 ? "" : "s"}`,
				"Other open operations are planned on the same machine during an overlapping time window.",
				`${metricFormula("machinePlannedOverlapCount")}. Readiness and dispatch order are not proven by this calculation.`,
				overlaps.map(
					(operation) =>
						`operation ${operation.scheduledOperationId}, work order ${operation.workOrderRef}, operation number ${operation.operationNumber}, planned ${operation.plannedStartDate} to ${operation.plannedFinishDate}`,
				),
				[
					`scheduled_operations.assigned_machine_id=${evidence.machineContention?.machineId}`,
					`machines.name=${evidence.machineName}`,
				],
				{
					evidenceLevel: "inferred",
					confidence: "moderate",
					provenFacts: [
						"The operations share an assigned machine and overlapping planned windows.",
					],
					inferredFacts: ["The overlap may create shared-capacity pressure."],
					unsupportedConclusion:
						"These operations are dispatch-ready or will definitely delay one another.",
					limitationReason:
						"Readiness, dispatch order, and actual machine occupation are not fully established by planned windows.",
					missingRelationships: ["dispatch priority and actual machine occupation"],
				},
			),
		});
	}

	if ((evidence.workOrderImpact.projectedWorkOrderLateHours ?? 0) > 0) {
		const lateDisplay = displayNumber(evidence.workOrderImpact.projectedWorkOrderLateHours ?? 0, 1);
		const breakdown = evidence.workOrderImpact.delayBreakdown;
		const breakdownCalculation = breakdown
			? [
					`Planned work-order finish: ${displayUtcDate(breakdown.plannedFinishDate)}`,
					`Calculation time: ${displayUtcDate(breakdown.calculationTime)}`,
					`Projected work-order finish: ${displayUtcDate(breakdown.projectedFinishDate)}`,
					`Delay already accumulated: ${breakdown.accumulatedLatenessHours} hours`,
					`Possible delay from remaining routing: ${breakdown.futureRoutingExposureHours} hours`,
					`Overlap adjustment: -${breakdown.overlapAdjustmentHours} hours`,
					`Delay not yet assignable to one operation: ${breakdown.unattributedHours} hours`,
					`Projected lateness: ${breakdown.projectedLatenessHours} hours`,
				].join("\n")
			: `Projected terminal finish - planned terminal finish = ${lateDisplay} hours.`;
		const latenessConfidence =
			breakdown?.reconciles === false || evidence.routing.relationshipConfidence === "low"
				? ("low" as const)
				: evidence.routing.relationshipConfidence;
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "work_order_lateness"),
			type: "work_order_lateness",
			operationId: evidence.scheduledOperationId,
			importance: 99,
			relationshipStrength: "derived",
			claimConfidence: latenessConfidence,
			label: `about ${lateDisplay} hours late`,
			statementData: {
				projectedWorkOrderLateHours: evidence.workOrderImpact.projectedWorkOrderLateHours,
				plannedWorkOrderFinishDate: evidence.workOrderImpact.plannedWorkOrderFinishDate,
				projectedWorkOrderFinishDate: evidence.workOrderImpact.projectedWorkOrderFinishDate,
				drivingOperationImpactHours: evidence.workOrderImpact.drivingOperationImpactHours ?? null,
				routingBasis: evidence.workOrderImpact.routingBasis ?? "unavailable",
			},
			evidence: panel(
				`about ${lateDisplay} hours late`,
				"The projected terminal work-order finish is later than the planned terminal finish.",
				breakdownCalculation,
				[
					`plannedWorkOrderFinishDate ${evidence.workOrderImpact.plannedWorkOrderFinishDate ?? "not available"}`,
					`calculationTime ${breakdown?.calculationTime ?? "not available"}`,
					`projectedWorkOrderFinishDate ${evidence.workOrderImpact.projectedWorkOrderFinishDate ?? "not available"}`,
					`drivingScheduledOperationId ${evidence.workOrderImpact.drivingScheduledOperationId ?? "not available"}`,
					`drivingOperationImpactHours ${evidence.workOrderImpact.drivingOperationImpactHours ?? "not available"}`,
					`routingBasis ${evidence.workOrderImpact.routingBasis ?? "unavailable"}`,
					...(breakdown?.operationContributions.map(
						(operation) =>
							`Operation ${operation.operationNumber}: processing ${operation.processingHours}h, waiting ${operation.waitingHours}h, confirmed unavailability ${operation.confirmedUnavailabilityHours}h, contribution ${operation.contributionHours}h`,
					) ?? []),
				],
				[
					`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
					`production_runs for work_order_ref=${evidence.workOrderRef}`,
					`part_events for work_order_ref=${evidence.workOrderRef}`,
					`machine_unavailabilities for work_order_ref=${evidence.workOrderRef}`,
					"computed routing and projected finish records",
				],
				{
					evidenceLevel: "inferred",
					confidence: latenessConfidence,
					provenFacts: [
						`Planned terminal finish is ${
							displayUtcDate(evidence.workOrderImpact.plannedWorkOrderFinishDate) ?? "not available"
						}.`,
						`Projected terminal finish is ${
							displayUtcDate(evidence.workOrderImpact.projectedWorkOrderFinishDate) ??
							"not available"
						}.`,
					],
					inferredFacts: [
						"The projection uses supplied remaining durations and the available routing order.",
					],
					unsupportedConclusion: evidence.routing.hasConfirmedDependencies
						? undefined
						: "Every remaining operation must run sequentially and contributes additively to lateness.",
					limitationReason: evidence.routing.hasConfirmedDependencies
						? undefined
						: "The database does not prove every predecessor relationship or whether all remaining operations run sequentially.",
					missingRelationships: evidence.routing.hasConfirmedDependencies
						? []
						: ["confirmed routing predecessor and parallel-execution relationships"],
					dataQualityIssues: evidence.routing.hasContradictoryScheduleEvidence
						? ["planned dates or observed progress contradict operation-number order"]
						: [],
					warning:
						breakdown?.reconciles === false
							? "The delay components do not reconcile within the configured rounding tolerance."
							: breakdown && breakdown.unattributedHours > 0
								? `${breakdown.unattributedHours} hours remain unattributed because the database does not prove whether all remaining operations run sequentially or in parallel.`
								: undefined,
				},
			),
		});
	}

	if (
		evidence.workOrderImpact.drivingScheduledOperationId === evidence.scheduledOperationId &&
		(evidence.workOrderImpact.drivingOperationImpactHours ?? 0) > 0
	) {
		claims.push({
			claimId: claimId(
				evidence.workOrderRef,
				evidence.scheduledOperationId,
				"critical_path_driver",
			),
			type: "critical_path_driver",
			operationId: evidence.scheduledOperationId,
			importance: 98,
			relationshipStrength: "inferred",
			label: `Operation ${evidence.operationNumber}`,
			statementData: {
				drivingOperationImpactHours: evidence.workOrderImpact.drivingOperationImpactHours ?? null,
				routingBasis: evidence.workOrderImpact.routingBasis ?? "unavailable",
			},
			evidence: panel(
				`Operation ${evidence.operationNumber}`,
				"Removing this operation's own projected delay produced the largest improvement in the calculated terminal work-order finish.",
				metricFormula("workOrderDriverImpactHours"),
				[
					`drivingOperationImpactHours ${evidence.workOrderImpact.drivingOperationImpactHours}`,
					`routingBasis ${evidence.workOrderImpact.routingBasis ?? "unavailable"}`,
				],
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
					"computed work-order routing projection",
				],
				{
					evidenceLevel: "inferred",
					confidence: evidence.routing.relationshipConfidence,
					provenFacts: ["Removing this operation's delay produced the largest calculated change."],
					inferredFacts: ["It is treated as the main schedule concern in this projection."],
					unsupportedConclusion: "It is a confirmed physical critical-path dependency.",
					limitationReason:
						"The database does not prove every predecessor or parallel relationship.",
					missingRelationships: ["confirmed routing network"],
				},
			),
		});
	}

	if (evidence.dataQualityIssues.length > 0 || evidence.cycleTimeSource === "estimated") {
		const issues = [
			...evidence.dataQualityIssues,
			...(evidence.cycleTimeSource === "estimated"
				? ["remaining duration uses estimated cycle time"]
				: []),
		];
		claims.push({
			claimId: claimId(evidence.workOrderRef, evidence.scheduledOperationId, "data_quality"),
			type: "data_quality",
			operationId: evidence.scheduledOperationId,
			importance: 58,
			relationshipStrength: "direct",
			label: "confidence is limited by incomplete execution evidence",
			statementData: {
				cycleTimeSource: evidence.cycleTimeSource,
				issues,
			},
			evidence: panel(
				"confidence is limited by incomplete execution evidence",
				"Some information needed for a high-confidence projection is missing or estimated.",
				"Confidence is reduced when observed quantity, start, cycle, or linked execution evidence is unavailable.",
				issues,
				[
					`scheduled_operations.id=${evidence.scheduledOperationId}`,
					`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
					`part_events.scheduled_operation_id=${evidence.scheduledOperationId}`,
				],
			),
		});
	}

	for (const relationship of evidence.rootCauseEvidence) {
		const isSupportedCause =
			relationship.evidenceLevel === "proven" || relationship.evidenceLevel === "recorded";
		claims.push({
			claimId: claimId(
				evidence.workOrderRef,
				evidence.scheduledOperationId,
				isSupportedCause ? "recorded_downtime" : "operational_signal",
				`-${relationship.claimType}`,
			),
			type: isSupportedCause ? "recorded_downtime" : "operational_signal",
			operationId: evidence.scheduledOperationId,
			importance: isSupportedCause ? 89 : 32,
			relationshipStrength:
				relationship.evidenceLevel === "proven"
					? "direct"
					: relationship.evidenceLevel === "inferred"
						? "inferred"
						: "correlated",
			claimConfidence: relationship.confidence,
			label: relationship.claim,
			statementData: {
				claimType: relationship.claimType,
				label: relationship.claim,
				evidenceLevel: relationship.evidenceLevel,
				confidence: relationship.confidence,
			},
			evidence: relationshipPanel(relationship),
		});
	}

	return claims
		.map((claim) => {
			const claimConfidence =
				claim.claimConfidence ?? confidenceForStrength(claim.relationshipStrength);
			return {
				...claim,
				claimConfidence,
				evidence: {
					...claim.evidence,
					evidenceLevel:
						claim.evidence.evidenceLevel ?? levelForStrength(claim.relationshipStrength),
					confidence: claim.evidence.confidence ?? claimConfidence,
					provenFacts: claim.evidence.provenFacts ?? [claim.evidence.why],
				},
			};
		})
		.toSorted((a, b) => b.importance - a.importance);
}

function confidenceForWorkOrder(operations: OtdRiskNarrativeEvidence[]): {
	level: EvidenceConfidence;
	reasons: string[];
} {
	const reasons: string[] = [];
	const hasObserved = operations.some((operation) => operation.cycleTimeSource === "observed");
	const usesEstimated = operations.some((operation) => operation.cycleTimeSource === "estimated");
	const issues = [...new Set(operations.flatMap((operation) => operation.dataQualityIssues))];

	if (usesEstimated)
		reasons.push("at least one remaining-duration estimate uses planned cycle time");
	if (issues.length > 0) reasons.push(...issues);
	if (!hasObserved) reasons.push("no flagged operation has observed cycle-time evidence");

	if (!usesEstimated && issues.length === 0 && hasObserved) {
		return { level: "high", reasons: ["current execution and cycle-time evidence are observed"] };
	}
	if (hasObserved || issues.length <= 2) return { level: "moderate", reasons };
	return { level: "low", reasons };
}

function joinOperationNumbers(numbers: number[]): string {
	const labels = numbers.map((number) => `Operation ${number}`);
	if (labels.length <= 1) return labels[0] ?? "";
	return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

function buildNarrativeBrief(input: {
	workOrderRef: string;
	severity: "watch" | "at risk";
	driving: OtdRiskNarrativeEvidence;
	claims: OtdEvidenceClaim[];
	confidence: EvidenceConfidence;
	diagnosis: OtdRiskDiagnosis;
}): OtdSupervisorNarrativeBrief {
	const { workOrderRef, severity, driving, claims, confidence, diagnosis } = input;
	const workOrderLate = claims.find((claim) => claim.type === "work_order_lateness");
	const primary = claims.find((claim) =>
		[
			"recorded_downtime",
			"pace_gap",
			"capacity_shortfall",
			"not_started",
			"upstream_blocked",
		].includes(claim.type),
	);
	const relationship = claims.find((claim) =>
		["routing_exposure", "machine_contention"].includes(claim.type),
	);
	const lateHours = workOrderLate?.statementData.projectedWorkOrderLateHours;
	const workOrderOutcome =
		typeof lateHours === "number"
			? `Work order ${workOrderRef} is expected to finish about ${displayNumber(lateHours)} hours late.`
			: `Work order ${workOrderRef} is ${severity}.`;
	const calculationTime =
		driving.workOrderImpact.delayBreakdown?.calculationTime ?? new Date().toISOString();
	const plannedFinishPassed =
		new Date(driving.plannedFinishDate).getTime() < new Date(calculationTime).getTime();
	const whyNow = plannedFinishPassed
		? `Why now: Operation ${driving.operationNumber} is already past its planned finish and is the main concern because it currently creates the largest calculated effect on this work order's projected finish.`
		: driving.notStarted
			? `Why now: Operation ${driving.operationNumber} has passed its planned start without a recorded production start and is the main concern for this work order.`
			: `Why now: Operation ${driving.operationNumber} is the main concern because it currently creates the largest calculated effect on this work order's projected finish.`;

	let strongestEvidence: string | null = null;
	if (primary?.type === "recorded_downtime") {
		strongestEvidence = `Operation ${driving.operationNumber} on ${driving.machineName} has linked evidence that ${primary.label}.`;
	} else if (primary?.type === "pace_gap") {
		strongestEvidence = `Its measured production pace is ${primary.label}.`;
	} else if (primary?.type === "capacity_shortfall") {
		const remainingVerb =
			driving.cycleTimeSource === "estimated" ? "is estimated to still need" : "still needs";
		strongestEvidence =
			driving.remainingAvailableHours === 0 && plannedFinishPassed
				? `Operation ${driving.operationNumber} on ${driving.machineName} ${remainingVerb} ${primary.label} after its planned finish.`
				: `Operation ${driving.operationNumber} on ${driving.machineName} ${remainingVerb} ${primary.label} before its planned finish.`;
	} else if (primary?.type === "not_started") {
		strongestEvidence = `Operation ${driving.operationNumber} on ${driving.machineName} has not started after its planned start.`;
	} else if (primary?.type === "upstream_blocked") {
		strongestEvidence = `An earlier routing step is still open ahead of Operation ${driving.operationNumber} on ${driving.machineName}.`;
	}

	let consequence: string | null = null;
	if (relationship?.type === "routing_exposure") {
		const numbers = relationship.statementData.downstreamOperationNumbers as number[];
		consequence = `${joinOperationNumbers(numbers)} ${
			numbers.length === 1 ? "comes" : "come"
		} next in the routing and may inherit this delay if Operation ${driving.operationNumber} does not finish.`;
	} else if (relationship?.type === "machine_contention") {
		const count = (relationship.statementData.overlappingOperationIds as number[]).length;
		consequence = `${driving.machineName} also has ${count} other open operation${
			count === 1 ? "" : "s"
		} in overlapping planned windows, so shared capacity may add further schedule pressure.`;
	}

	const hasSupportedShopFloorCause = driving.rootCauseEvidence.some(
		(item) => item.evidenceLevel === "proven" || item.evidenceLevel === "recorded",
	);
	let importantDistinction: string;
	if (diagnosis.primaryRiskNature === "measured_execution") {
		const performanceConfidence = diagnosis.confidence.performanceDiagnosis;
		const routingConfidence = diagnosis.confidence.routingImpact;
		importantDistinction =
			routingConfidence === "none"
				? `The measured slowdown has ${performanceConfidence} confidence; no complete downstream effect is claimed.`
				: `The measured slowdown has ${performanceConfidence} confidence, while the downstream routing effect has ${routingConfidence} confidence.`;
	} else if (diagnosis.primaryRiskNature === "execution_visibility") {
		importantDistinction =
			"The projected work-order delay is therefore a planning-based warning, not measured proof of poor production performance.";
	} else if (diagnosis.primaryRiskNature === "planning_assumption") {
		importantDistinction =
			"The projected delay depends on planned cycle time and may change when observed production becomes available.";
	} else if (diagnosis.primaryRiskNature === "proven_cause") {
		importantDistinction = `The linked cause evidence has ${diagnosis.confidence.rootCause} confidence.`;
	} else {
		importantDistinction =
			driving.cycleTimeSource === "observed"
				? "The remaining production time is supported by observed execution, but the exact work-order delay and downstream effect remain less certain because the routing order is inferred."
				: `The schedule exposure has ${diagnosis.confidence.scheduleRisk} confidence, while the routing effect has ${diagnosis.confidence.routingImpact} confidence.`;
	}
	return {
		workOrderRef,
		severity,
		confidence,
		outcome: {
			label: workOrderOutcome,
			confidence: diagnosis.confidence.scheduleRisk,
		},
		diagnosis: {
			type: diagnosis.primaryRiskNature,
			label: diagnosis.displayLabel,
			finding: diagnosis.finding.finding,
			whyItMatters: diagnosis.finding.whyItMatters,
			confidence: diagnosis.finding.evidenceStrength,
		},
		whyNow,
		drivingOperation: {
			display: `Operation ${driving.operationNumber}`,
			operationNumber: driving.operationNumber,
			operationName: driving.operationName,
			machineName: driving.machineName,
			partNo: driving.partNo,
		},
		strongestEvidence,
		consequence,
		importantDistinction,
		rootCauseStatus: {
			status: hasSupportedShopFloorCause ? "established" : "not_established",
			visibleInParagraph: false,
			summary: hasSupportedShopFloorCause
				? "A directly linked shop-floor cause is available in the approved evidence."
				: "No directly linked shop-floor cause is established by the available records.",
		},
		projectedFinish: displayUtcDay(driving.workOrderImpact.projectedWorkOrderFinishDate),
		approvedClaims: claims.map((claim) => ({
			claimId: claim.claimId,
			type: claim.type,
			label: claim.label,
			confidence: claim.claimConfidence ?? confidenceForStrength(claim.relationshipStrength),
		})),
		approvedMetricLabels: claims
			.filter((claim) =>
				[
					"work_order_lateness",
					"recorded_downtime",
					"pace_gap",
					"capacity_shortfall",
					"historical_deviation",
					"machine_contention",
				].includes(claim.type),
			)
			.map((claim) => claim.label),
		relationshipStrengths: Object.fromEntries(
			claims.map((claim) => [claim.type, claim.relationshipStrength]),
		),
		usesEstimatedDuration: driving.cycleTimeSource === "estimated",
	};
}

function deterministicNarrative(brief: OtdSupervisorNarrativeBrief): string {
	const sentences = [
		brief.outcome.label,
		`${brief.diagnosis.finding} ${brief.diagnosis.whyItMatters}`,
		brief.strongestEvidence,
		brief.consequence,
		brief.importantDistinction,
	];
	return sentences.filter((sentence): sentence is string => sentence !== null).join(" ");
}

function buildEntityPanels(
	workOrderRef: string,
	driving: OtdRiskNarrativeEvidence,
	operations: OtdRiskNarrativeEvidence[],
	brief: OtdSupervisorNarrativeBrief,
): EvidencePanel[] {
	const mainConcernPanel = panel(
		"main concern",
		`Operation ${driving.operationNumber} creates the largest calculated schedule exposure in this work order.`,
		metricFormula("workOrderDriverImpactHours"),
		[
			`drivingOperationNumber ${driving.operationNumber}`,
			`drivingOperationImpactHours ${driving.workOrderImpact.drivingOperationImpactHours ?? "not available"}`,
			`remainingProductionHours ${driving.hoursShort ?? "not available"}`,
		],
		[
			`scheduled_operations.id=${driving.scheduledOperationId}`,
			`scheduled_operations.work_order_ref=${workOrderRef}`,
		],
		{
			entityType: "cause_or_signal",
			whatItDoes:
				"Identifies the operation with the largest calculated effect on the projected work-order finish.",
			whyItMatters: `Operation ${driving.operationNumber} is the best-supported place to understand the current schedule exposure for this work order.`,
			currentState: `At risk; ${displayNumber(driving.hoursShort ?? 0)} calculated production hours remain beyond available capacity.`,
			evidenceLevel: "inferred",
			confidence:
				driving.workOrderImpact.delayBreakdown?.reconciles === false
					? "low"
					: driving.routing.relationshipConfidence,
			provenFacts: [
				`Operation ${driving.operationNumber} is flagged ${driving.severity}.`,
				...(driving.historicalComparison?.cycleDurationDifferencePercent !== null &&
				driving.historicalComparison?.cycleDurationDifferencePercent !== undefined
					? [
							`Its observed cycle duration differs from the approved historical cohort by ${driving.historicalComparison.cycleDurationDifferencePercent}%.`,
						]
					: []),
			],
			inferredFacts: [
				"Driver status is based on the calculated change in work-order finish when operation delay is removed.",
			],
			limitationReason: driving.routing.hasConfirmedDependencies
				? undefined
				: "The exact downstream effect is not confirmed because complete predecessor relationships are unavailable.",
		},
	);
	const workOrderPanel = panel(
		`Work order ${workOrderRef}`,
		"This is the production order whose remaining routing determines the delivery projection.",
		"Work-order identity is copied from the scheduled-operation routing records.",
		[`part ${driving.partNo}`, `flagged operations ${operations.length}`],
		[`scheduled_operations.work_order_ref=${workOrderRef}`],
		{
			entityType: "work_order",
			whatItDoes: `Production order for part ${driving.partNo}.`,
			whyItMatters: `Its final open routing step determines whether this work order matches its planned completion.`,
			currentState: `${brief.severity}; ${brief.outcome.label.replace(
				`Work order ${workOrderRef} `,
				"",
			)}`,
		},
	);
	const partPanel = panel(
		`Part ${driving.partNo}`,
		"This is the part being produced by the work order.",
		"Part identity is copied from the scheduled operation.",
		[`partNo ${driving.partNo}`, `workOrderRef ${workOrderRef}`],
		[
			`scheduled_operations.part_no=${driving.partNo}`,
			`scheduled_operations.work_order_ref=${workOrderRef}`,
		],
		{
			entityType: "part",
			whatItDoes: `Part ${driving.partNo} is the item produced by work order ${workOrderRef}.`,
			whyItMatters:
				"All operation progress and schedule risk in this section contribute to this part's completion.",
			currentState: `${operations.length} flagged open operation${
				operations.length === 1 ? " is" : "s are"
			} included in this work-order risk assessment.`,
		},
	);
	const operationPanels = operations.map((operation) => {
		const isDriving = operation.scheduledOperationId === driving.scheduledOperationId;
		const downstream = operation.routing.openDownstreamOperations.map(
			(candidate) => candidate.operationNumber,
		);
		const incomingRoutingRelationship = operations
			.flatMap((candidate) => candidate.routing.relationships)
			.find(
				(relationship) => relationship.toScheduledOperationId === operation.scheduledOperationId,
			);
		const inferredIncoming =
			incomingRoutingRelationship !== undefined &&
			incomingRoutingRelationship.basis !== "confirmed predecessor";
		const currentState = [
			operation.severity,
			`${operation.quantityProduced} of ${operation.targetQuantity} produced`,
			operation.hoursShort && operation.hoursShort > 0
				? `${operation.hoursShort} calculated shortfall hours`
				: null,
		]
			.filter((value): value is string => value !== null)
			.join("; ");
		return panel(
			`Operation ${operation.operationNumber}`,
			isDriving
				? "This operation creates the largest calculated effect on the projected work-order finish."
				: "This is an open routing step included in the work-order risk assessment.",
			isDriving
				? metricFormula("workOrderDriverImpactHours")
				: "Operation position is taken from the work-order routing sequence.",
			[
				`operationNumber ${operation.operationNumber}`,
				`operationName ${operation.operationName}`,
				`machineName ${operation.machineName}`,
				`downstreamOperationNumbers ${downstream.join(", ") || "none"}`,
			],
			[
				`scheduled_operations.id=${operation.scheduledOperationId}`,
				`scheduled_operations.work_order_ref=${workOrderRef}`,
			],
			{
				entityType: "operation",
				whatItDoes: `${operation.operationName} step for part ${operation.partNo}.`,
				whyItMatters: isDriving
					? `It is the current main concern for work order ${workOrderRef}${
							downstream.length > 0 ? `, with ${joinOperationNumbers(downstream)} following it` : ""
						}.`
					: `It is part of the remaining routing for work order ${workOrderRef}.`,
				currentState,
				evidenceLevel: isDriving || inferredIncoming ? "inferred" : "proven",
				confidence: isDriving
					? operation.routing.relationshipConfidence
					: (incomingRoutingRelationship?.confidence ?? "high"),
				provenFacts: [
					`Operation ${operation.operationNumber} belongs to work order ${workOrderRef}.`,
					`Its current state is ${currentState}.`,
				],
				inferredFacts: [
					...(isDriving
						? ["It is selected as the main concern by counterfactual schedule impact."]
						: []),
					...(inferredIncoming
						? ["Its operation number places it later in the apparent routing order."]
						: []),
				],
				unsupportedConclusion: inferredIncoming
					? `Operation ${operation.operationNumber} is blocked by the earlier operation.`
					: isDriving
						? "This operation is a confirmed physical critical-path dependency."
						: undefined,
				limitationReason: inferredIncoming
					? `Confidence is ${incomingRoutingRelationship.confidence} to declare Operation ${operation.operationNumber} as blocked because the database does not contain a confirmed predecessor relationship${
							incomingRoutingRelationship.contradictions.length > 0
								? ` and schedule or progress evidence contradicts strict sequence: ${incomingRoutingRelationship.contradictions.join(" ")}`
								: ""
						}.`
					: isDriving
						? "Driver selection measures calculated schedule impact, but the database does not prove the complete physical routing network."
						: undefined,
				missingRelationships:
					incomingRoutingRelationship?.missingRelationships ??
					(isDriving ? ["confirmed routing network"] : []),
				dataQualityIssues: incomingRoutingRelationship?.contradictions ?? [],
			},
		);
	});
	const machinePanels = operations.map((operation) => {
		const overlaps = operation.machineContention?.overlappingOperations ?? [];
		const recordedDowntime = operation.downtimeSignals.filter(
			(signal) => signal.proofStrength === "recorded" && signal.lostHours > 0,
		);
		const currentEvidence =
			recordedDowntime.length > 0
				? `${recordedDowntime
						.map((signal) => `${signal.label}: ${signal.lostHours} recorded lost hours`)
						.join("; ")}.`
				: overlaps.length > 0
					? `${overlaps.length} other open operation${
							overlaps.length === 1 ? "" : "s"
						} have overlapping planned windows.`
					: operation.upcomingUnavailabilityHours > 0
						? `${operation.upcomingUnavailabilityHours} upcoming unavailable hours are recorded in the planning window.`
						: "No additional machine constraint is proven by the supplied evidence.";
		return panel(
			operation.machineName,
			`This is the machine assigned to Operation ${operation.operationNumber}.`,
			"Machine assignment is copied from the scheduled operation; constraints are shown only when supported by linked availability, downtime, or planned-window records.",
			[
				`operationNumber ${operation.operationNumber}`,
				`operationName ${operation.operationName}`,
				`overlappingOperations ${overlaps.length}`,
				`upcomingUnavailabilityHours ${operation.upcomingUnavailabilityHours}`,
			],
			[
				`scheduled_operations.id=${operation.scheduledOperationId}`,
				`scheduled_operations.assigned_machine_id=${operation.machineContention?.machineId ?? "recorded assignment"}`,
				`machines.name=${operation.machineName}`,
			],
			{
				entityType: "machine",
				whatItDoes: `Assigned machine for the ${operation.operationName} work in Operation ${operation.operationNumber}.`,
				whyItMatters: `Operation ${operation.operationNumber} depends on usable capacity on this machine to progress.`,
				currentState: currentEvidence,
				evidenceLevel:
					overlaps.length > 0 ? "inferred" : recordedDowntime.length > 0 ? "recorded" : "proven",
				confidence: overlaps.length > 0 ? "moderate" : "high",
				provenFacts: [
					`${operation.machineName} is assigned to Operation ${operation.operationNumber}.`,
					...recordedDowntime.map(
						(signal) => `${signal.label}: ${signal.lostHours} hours are directly linked.`,
					),
				],
				inferredFacts:
					overlaps.length > 0
						? ["Overlapping planned windows may create shared-capacity pressure."]
						: [],
				unsupportedConclusion:
					overlaps.length > 0
						? "The overlapping operations will definitely delay one another."
						: undefined,
				limitationReason:
					overlaps.length > 0
						? "Planned overlap does not prove dispatch readiness, execution order, or actual simultaneous demand."
						: undefined,
				missingRelationships:
					overlaps.length > 0 ? ["dispatch priority and actual machine occupation"] : [],
			},
		);
	});
	const routingPanels = operations.flatMap((operation) =>
		operation.routing.openDownstreamOperations.map((downstream) => {
			const relationship = operation.routing.relationships.find(
				(item) => item.toScheduledOperationId === downstream.scheduledOperationId,
			);
			const confirmed = relationship?.basis === "confirmed predecessor";
			return panel(
				`Operation ${downstream.operationNumber}`,
				"This open step appears later in the same work-order routing sequence.",
				confirmed
					? "A confirmed predecessor relationship identifies the dependency."
					: "Routing exposure is inferred from the same work order and a greater operation number; it is not treated as a proven direct dependency.",
				[
					`upstreamOperationNumber ${operation.operationNumber}`,
					`downstreamOperationNumber ${downstream.operationNumber}`,
					`status ${downstream.status}`,
					`quantityProduced ${downstream.quantityProduced ?? "not available"}`,
					`plannedStartDate ${downstream.plannedStartDate ?? "not available"}`,
					`plannedFinishDate ${downstream.plannedFinishDate ?? "not available"}`,
					`projectedFinishDate ${downstream.projectedFinishDate ?? "not available"}`,
				],
				[
					`scheduled_operations.id=${downstream.scheduledOperationId}`,
					`scheduled_operations.work_order_ref=${workOrderRef}`,
				],
				{
					entityType: "routing_step",
					whatItDoes: `${downstream.operationName} step in work order ${workOrderRef}.`,
					whyItMatters: `It follows Operation ${operation.operationNumber} in the recorded routing sequence and may inherit its delay.`,
					currentState: `${downstream.status}; assigned machine ${
						downstream.machineName ?? "not recorded"
					}.`,
					evidenceLevel: confirmed ? "proven" : "inferred",
					confidence: relationship?.confidence ?? "low",
					provenFacts: [
						`Operation ${downstream.operationNumber} belongs to work order ${workOrderRef}.`,
						`Its current status is ${downstream.status} and produced quantity is ${downstream.quantityProduced ?? "not available"}.`,
					],
					inferredFacts: confirmed
						? []
						: [
								`Its greater operation number suggests it is later than Operation ${operation.operationNumber}.`,
							],
					unsupportedConclusion: confirmed
						? undefined
						: `Operation ${downstream.operationNumber} is blocked by Operation ${operation.operationNumber}.`,
					limitationReason: confirmed
						? undefined
						: `Confidence is ${relationship?.confidence ?? "low"} to declare Operation ${downstream.operationNumber} as blocked because the database does not contain a confirmed predecessor relationship.`,
					missingRelationships: relationship?.missingRelationships ?? [
						"confirmed predecessor relationship",
					],
					dataQualityIssues: relationship?.contradictions ?? [],
				},
			);
		}),
	);
	return [
		mainConcernPanel,
		workOrderPanel,
		partPanel,
		...operationPanels,
		...routingPanels,
		...machinePanels,
	].filter(
		(item, index, all) =>
			all.findIndex(
				(candidate) =>
					candidate.label.toLowerCase() === item.label.toLowerCase() &&
					(candidate.entityType === item.entityType ||
						["operation", "routing_step"].includes(candidate.entityType ?? "") ||
						["operation", "routing_step"].includes(item.entityType ?? "")),
			) === index,
	);
}

export function buildOtdEvidenceGraph(
	evidenceItems: OtdRiskNarrativeEvidence[],
): OtdWorkOrderEvidence[] {
	const byWorkOrder = new Map<string, OtdRiskNarrativeEvidence[]>();
	for (const evidence of evidenceItems) {
		const existing = byWorkOrder.get(evidence.workOrderRef);
		if (existing) existing.push(evidence);
		else byWorkOrder.set(evidence.workOrderRef, [evidence]);
	}

	return Array.from(byWorkOrder.entries())
		.map(([workOrderRef, operations]): OtdWorkOrderEvidence => {
			for (const operation of operations) {
				if (operation.workOrderImpact.delayBreakdown?.reconciles === false) {
					throw new Error(`Work-order delay breakdown does not reconcile for ${workOrderRef}.`);
				}
			}
			const impactDriver = operations[0]?.workOrderImpact.drivingScheduledOperationId;
			const driving =
				operations.find((operation) => operation.scheduledOperationId === impactDriver) ??
				operations.toSorted((a, b) => {
					if (a.severity !== b.severity) return a.severity === "at risk" ? -1 : 1;
					const shortfall = (b.hoursShort ?? 0) - (a.hoursShort ?? 0);
					if (shortfall !== 0) return shortfall;
					return a.operationNumber - b.operationNumber;
				})[0];
			if (!driving) throw new Error(`No operation evidence exists for work order ${workOrderRef}`);

			const operationEvidence = operations
				.map((operation) => ({
					scheduledOperationId: operation.scheduledOperationId,
					operationNumber: operation.operationNumber,
					operationName: operation.operationName,
					machineName: operation.machineName,
					severity: operation.severity,
					claims: buildOperationClaims(operation),
				}))
				.toSorted((a, b) => {
					if (a.severity !== b.severity) return a.severity === "at risk" ? -1 : 1;
					return a.operationNumber - b.operationNumber;
				});
			const candidateClaims = operationEvidence
				.flatMap((operation) => operation.claims)
				.filter(
					(claim, index, all) =>
						all.findIndex((candidate) =>
							claim.type === "work_order_lateness"
								? candidate.type === claim.type
								: candidate.claimId === claim.claimId,
						) === index,
				)
				.toSorted((a, b) => b.importance - a.importance);
			const severity = operations.some((operation) => operation.severity === "at risk")
				? "at risk"
				: "watch";
			const confidence = confidenceForWorkOrder(operations);
			const projectedWorkOrderLateHours =
				driving.workOrderImpact.projectedWorkOrderLateHours ?? null;
			const riskScore = Math.min(
				100,
				Math.round(
					(severity === "at risk" ? 65 : 40) +
						Math.min(20, projectedWorkOrderLateHours ?? 0) +
						Math.min(15, operations.length * 3),
				),
			);
			const riskDiagnosis = classifyOtdRiskDiagnosis({
				driving,
				claims: candidateClaims,
			});
			const selectedNarrativeClaims = selectOtdSupervisorInsights({
				claims: candidateClaims,
				drivingOperationId: driving.scheduledOperationId,
				diagnosis: riskDiagnosis,
			});
			const narrativeBrief = buildNarrativeBrief({
				workOrderRef,
				severity,
				driving,
				claims: selectedNarrativeClaims,
				confidence: confidence.level,
				diagnosis: riskDiagnosis,
			});
			const metricPanels = [
				panel(
					riskDiagnosis.displayLabel,
					riskDiagnosis.finding.finding,
					"Apply deterministic risk-nature rules to the approved operation, execution, routing, capacity, planning, and directly linked cause claims.",
					[
						`primaryRiskNature ${riskDiagnosis.primaryRiskNature}`,
						`secondaryRiskNatures ${riskDiagnosis.secondaryRiskNatures.join(", ") || "none"}`,
						`supportingClaimIds ${riskDiagnosis.supportingClaimIds.join(", ") || "none"}`,
					],
					[
						...new Set(
							riskDiagnosis.supportingClaimIds.flatMap(
								(id) =>
									candidateClaims.find((claim) => claim.claimId === id)?.evidence.sourceRecords ??
									[],
							),
						),
					],
					{
						entityType: "cause_or_signal",
						whatItDoes: "Names the evidence-backed kind of schedule risk, not merely its severity.",
						whyItMatters: riskDiagnosis.finding.whyItMatters,
						currentState: riskDiagnosis.finding.finding,
						evidenceLevel:
							riskDiagnosis.finding.evidenceStrength === "high" ? "proven" : "inferred",
						confidence: riskDiagnosis.finding.evidenceStrength,
						provenFacts:
							riskDiagnosis.finding.evidenceStrength === "high"
								? [riskDiagnosis.finding.finding]
								: [],
						inferredFacts:
							riskDiagnosis.finding.evidenceStrength === "high"
								? []
								: [riskDiagnosis.finding.finding],
					},
				),
				...(riskDiagnosis.historicalComparisonPresentation
					? [
							panel(
								riskDiagnosis.historicalComparisonPresentation.supervisorLabel,
								"This plain-language comparison translates the approved current-versus-historical cycle calculation without changing its value.",
								riskDiagnosis.historicalComparisonPresentation.calculation ??
									"No valid comparison calculation is available.",
								[
									`exactLabel ${riskDiagnosis.historicalComparisonPresentation.exactLabel}`,
									`ratio ${riskDiagnosis.historicalComparisonPresentation.ratio ?? "not available"}`,
								],
								driving.historicalComparison?.sourceRecords ?? [],
								{
									entityType: "metric",
									evidenceLevel: "proven",
									confidence: riskDiagnosis.finding.evidenceStrength,
									provenFacts: [riskDiagnosis.historicalComparisonPresentation.exactLabel],
								},
							),
						]
					: []),
				...selectedNarrativeClaims.map((claim) => ({
					...claim.evidence,
					entityType:
						claim.type === "recorded_downtime" || claim.type === "operational_signal"
							? ("cause_or_signal" as const)
							: ("metric" as const),
				})),
				...operations.flatMap((operation) =>
					operation.rootCauseEvidence.map((relationship) => relationshipPanel(relationship)),
				),
				...(narrativeBrief.projectedFinish
					? [
							panel(
								narrativeBrief.projectedFinish,
								"This is the current projected terminal finish for the remaining work-order routing.",
								"Forward-schedule the remaining open operations in routing order using their supplied projected duration.",
								[
									`projectedWorkOrderFinishDate ${driving.workOrderImpact.projectedWorkOrderFinishDate}`,
									`routingBasis ${driving.workOrderImpact.routingBasis ?? "unavailable"}`,
								],
								[
									`scheduled_operations.work_order_ref=${workOrderRef}`,
									"computed operation projected finish dates",
								],
								{
									entityType: "metric",
									evidenceLevel: "inferred",
									confidence: driving.routing.relationshipConfidence,
									provenFacts: [
										"Planned dates, operation status, and supplied duration evidence are recorded.",
									],
									inferredFacts: [
										"The terminal finish is projected through the available routing order.",
									],
									unsupportedConclusion:
										"Every operation follows a confirmed sequential dependency.",
									limitationReason:
										"The database does not contain confirmed predecessor and parallel-execution relationships for every operation.",
									missingRelationships: [
										"confirmed routing predecessor and parallel-execution relationships",
									],
									dataQualityIssues: driving.routing.hasContradictoryScheduleEvidence
										? ["schedule or progress evidence contradicts operation-number order"]
										: [],
								},
							),
						]
					: []),
				...(driving.historicalComparison?.confidence &&
				driving.historicalComparison.confidence !== "none"
					? [
							panel(
								`Confidence in the measured cycle-time difference is ${driving.historicalComparison.confidence}`,
								"The cycle-time confidence applies only to the measured current-versus-historical comparison.",
								"Confidence is assigned from observed current cycle coverage, deterministic cohort size, matching criteria, history range, and unavailable cohort dimensions.",
								[
									`sampleSize ${driving.historicalComparison.sampleSize}`,
									`availableCriteria ${driving.historicalComparison.inclusionCriteria.join(", ")}`,
									`unavailableCriteria ${driving.historicalComparison.unavailableCriteria.join(", ") || "none"}`,
								],
								driving.historicalComparison.sourceRecords,
								{
									entityType: "metric",
									evidenceLevel: "proven",
									confidence: driving.historicalComparison.confidence,
									provenFacts: [
										"The current cycle and cohort statistics were calculated from recorded cycle data.",
									],
									missingRelationships: driving.historicalComparison.unavailableCriteria,
									dataQualityIssues: driving.historicalComparison.exclusionReasons,
								},
							),
						]
					: []),
				...(!driving.historicalComparison || driving.historicalComparison.confidence === "none"
					? [
							panel(
								driving.cycleTimeSource === "estimated"
									? "Confidence in the remaining duration is moderate because it is estimated from planned cycle time"
									: `Confidence in the remaining duration is ${confidence.level}`,
								driving.cycleTimeSource === "estimated"
									? "The remaining-duration claim uses planned cycle time because observed cycle evidence is unavailable."
									: "The remaining-duration claim uses observed production and cycle evidence.",
								"remaining duration = remaining quantity × selected cycle time; confidence depends on whether the selected cycle is observed or planned.",
								[
									`remainingQuantity ${driving.remainingQuantity}`,
									`cycleTimeSource ${driving.cycleTimeSource}`,
									`observedCycleTimeMinutes ${
										driving.cycleTimeSource === "observed"
											? driving.currentCycleTimeMinutes
											: "not available"
									}`,
									`plannedCycleTimeMinutes ${
										driving.cycleTimeSource === "estimated"
											? driving.currentCycleTimeMinutes
											: "not used"
									}`,
								],
								[
									`scheduled_operations.id=${driving.scheduledOperationId}`,
									`production_runs.scheduled_operation_id=${driving.scheduledOperationId}`,
									`part_events.scheduled_operation_id=${driving.scheduledOperationId}`,
								],
								{
									entityType: "metric",
									evidenceLevel: driving.cycleTimeSource === "estimated" ? "inferred" : "proven",
									confidence:
										driving.cycleTimeSource === "estimated" ? "moderate" : confidence.level,
									provenFacts: [
										`Remaining quantity is ${driving.remainingQuantity}.`,
										`Cycle-time source is ${driving.cycleTimeSource}.`,
									],
									inferredFacts:
										driving.cycleTimeSource === "estimated"
											? ["Planned cycle time is used to estimate remaining duration."]
											: [],
									unsupportedConclusion:
										driving.cycleTimeSource === "estimated"
											? "The duration reflects observed current production speed."
											: undefined,
									limitationReason:
										driving.cycleTimeSource === "estimated"
											? "Observed cycle-time evidence is missing for this operation."
											: undefined,
									missingRelationships:
										driving.cycleTimeSource === "estimated"
											? ["observed cycle events for this operation"]
											: [],
									dataQualityIssues:
										driving.cycleTimeSource === "estimated"
											? ["remaining duration uses planned cycle time"]
											: [],
								},
							),
						]
					: []),
				panel(
					`confidence in the complete routing projection is ${driving.routing.relationshipConfidence}`,
					"This confidence applies to dependency order and the full work-order finish projection.",
					"Routing confidence is high only for stored predecessor links; operation-number inference is moderate at most and becomes low when dates or progress contradict that order.",
					[
						`confirmedDependencies ${driving.routing.hasConfirmedDependencies}`,
						`contradictoryScheduleEvidence ${driving.routing.hasContradictoryScheduleEvidence}`,
					],
					[
						`scheduled_operations.work_order_ref=${workOrderRef}`,
						"routing predecessor records when available",
					],
					{
						entityType: "metric",
						evidenceLevel: driving.routing.hasConfirmedDependencies ? "proven" : "inferred",
						confidence: driving.routing.relationshipConfidence,
						provenFacts: [
							"Operation identities, statuses, planned dates, and progress are recorded.",
						],
						inferredFacts: driving.routing.hasConfirmedDependencies
							? []
							: ["Routing order is inferred from operation numbers."],
						unsupportedConclusion: driving.routing.hasConfirmedDependencies
							? undefined
							: "All later-numbered operations are blocked and must run sequentially.",
						limitationReason: driving.routing.hasConfirmedDependencies
							? undefined
							: "The database does not contain a confirmed predecessor relationship for every step.",
						missingRelationships: driving.routing.hasConfirmedDependencies
							? []
							: ["confirmed predecessor and parallel-execution relationships"],
						dataQualityIssues: driving.routing.hasContradictoryScheduleEvidence
							? ["schedule dates or recorded progress contradict operation-number order"]
							: [],
					},
				),
			];
			const entityPanels = buildEntityPanels(workOrderRef, driving, operations, narrativeBrief);

			return {
				workOrderRef,
				partNo: driving.partNo,
				severity,
				riskScore,
				confidence: confidence.level,
				confidenceReasons: confidence.reasons,
				drivingScheduledOperationId: driving.scheduledOperationId,
				projectedWorkOrderFinishDate: driving.workOrderImpact.projectedWorkOrderFinishDate ?? null,
				projectedWorkOrderLateHours,
				operations: operationEvidence,
				candidateClaims,
				selectedNarrativeClaims,
				riskDiagnosis,
				narrativeBrief,
				deterministicNarrative: deterministicNarrative(narrativeBrief),
				evidencePanels: [...entityPanels, ...metricPanels],
			};
		})
		.toSorted((a, b) => {
			if (a.severity !== b.severity) return a.severity === "at risk" ? -1 : 1;
			if (a.riskScore !== b.riskScore) return b.riskScore - a.riskScore;
			return (b.projectedWorkOrderLateHours ?? 0) - (a.projectedWorkOrderLateHours ?? 0);
		});
}
