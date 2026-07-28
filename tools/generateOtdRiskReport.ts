import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { hasActiveDatabaseSnapshot, withReadOnlySnapshot } from "../db/client.js";
import { type OtdRiskSnapshot, readOtdRiskHistory } from "../state/otdRiskHistory.js";
import { deterministicWorkOrderReports } from "./applyLlmWorkOrderNarratives.js";
import { assessOperationRisks, type RiskAssessment } from "./assessOperationRisk.js";
import {
	buildFactoryRippleMap,
	buildProbabilisticFinishWindow,
	buildRiskAcceleration,
	buildScheduleAssumptionChallenge,
	type FactoryRippleMap,
	type ProbabilisticFinishWindow,
	type RiskAcceleration,
	type ScheduleAssumptionChallenge,
} from "./buildAdvancedOtdInsights.js";
import {
	buildCrossWorkOrderPatterns,
	type CrossWorkOrderPattern,
} from "./buildCrossWorkOrderPatterns.js";
import { buildOperationRootCauseEvidence } from "./buildOperationRootCauseEvidence.js";
import { buildOtdEvidenceGraph, type OtdWorkOrderEvidence } from "./buildOtdEvidenceGraph.js";
import { buildWorkOrderDelayBreakdown } from "./buildWorkOrderDelayBreakdown.js";
import {
	computeRiskFeaturesForOpenOperations,
	type OpenOperation,
	type OperationRiskFeatureBatch,
	type OperationRiskFeatures,
} from "./computeOperationRiskFeatures.js";
import type { CycleValueQuality } from "./cycleValueQuality.js";
import {
	type EvidencePanel,
	generateRiskHtml,
	type OtdRiskReportRow,
	type OtdRiskRunMetadata,
	type OtdWorkOrderReport,
} from "./generateOtdRiskHtml.js";
import {
	type DowntimeCauseSignal,
	type DowntimeEvidenceResult,
	getDowntimeCauseSignals,
} from "./getDowntimeCauseSignals.js";
import {
	getHistoricalComparableRuns,
	type HistoricalComparableRuns,
} from "./getHistoricalComparableRuns.js";
import {
	buildMachineContentionContext,
	type MachineContentionContext,
} from "./getMachineContention.js";
import { getOpenOperations } from "./getOpenOperations.js";
import {
	getOperationExecutionEvidence,
	type OperationExecutionEvidence,
} from "./getOperationExecutionEvidence.js";
import type { CapacityCalendarEvidence } from "./getRemainingCapacity.js";
import { buildRoutingContext, type RoutingContext } from "./getRoutingContext.js";
import { buildWorkOrderImpact, type WorkOrderImpact } from "./getWorkOrderImpact.js";
import type { RelationshipEvidence } from "./relationshipEvidence.js";
import type { OperationPlanValidation } from "./validateOperationPlanValues.js";
import { type DataSourceVerification, verifyLiveDataSource } from "./verifyDataSource.js";

export const OTD_EVIDENCE_COMPONENTS = [
	"verifyDataSource",
	"validateOperationPlanValues",
	"getOpenOperations",
	"getOperationProgress",
	"assessCycleValueQuality",
	"classifyDurationRecord",
	"getRemainingCapacity",
	"getUpstreamChainStatus",
	"getUpcomingUnavailability",
	"assessOperationRisks",
	"getHistoricalComparableRuns",
	"getDowntimeCauseSignals",
	"getOperationExecutionEvidence",
	"detectProductionLinkageGap",
	"summarizeCycleFlow",
	"validateTelemetryProvenance",
	"buildRoutingContext",
	"buildMachineContentionContext",
	"buildWorkOrderImpact",
	"buildWorkOrderDelayBreakdown",
	"buildOperationRootCauseEvidence",
	"buildCounterfactualDelayContribution",
	"buildFactoryRippleMap",
	"buildCrossWorkOrderPatterns",
	"buildRiskAcceleration",
	"buildProbabilisticFinishWindow",
	"buildScheduleAssumptionChallenge",
	"detectRepeatedMicroLosses",
	"classifyDowntimeTruthTier",
	"classifyOtdRiskDiagnosis",
	"selectOtdSupervisorInsights",
	"buildSupervisorMetricPresentations",
] as const;

export interface ReportOpenOperation extends OpenOperation {
	partNo: string;
	operationName: string;
	machineName: string | null;
	estimatedSetupTimeMinutes?: number;
	status?: string;
	rework?: boolean;
	ncProgramName?: string | null;
}

export interface OtdRiskReportDependencies {
	getOpenOperations(input: { organizationId: number }): Promise<{
		operations: ReportOpenOperation[];
	}>;
	computeFeatures(
		input: { organizationId: number; operations: OpenOperation[] },
		now: Date,
	): Promise<OperationRiskFeatureBatch>;
	writeHtml(
		organizationId: number,
		rows: OtdRiskReportRow[],
		outputPath: string,
		metadata?: OtdRiskRunMetadata,
		workOrders?: OtdWorkOrderReport[],
	): Promise<{ outputPath: string; operationsWritten: number; machinesWritten: number }>;
	getHistoricalComparison?(input: {
		organizationId: number;
		operation: ReportOpenOperation;
		features: OperationRiskFeatures;
	}): Promise<HistoricalComparableRuns>;
	getDowntimeSignals?(input: {
		organizationId: number;
		operation: ReportOpenOperation;
		features: OperationRiskFeatures;
	}): Promise<DowntimeEvidenceResult>;
	getExecutionEvidence?(input: {
		organizationId: number;
		operation: ReportOpenOperation;
	}): Promise<OperationExecutionEvidence>;
	getRiskHistory?(organizationId: number): Promise<OtdRiskSnapshot[]>;
}

const defaultDependencies: OtdRiskReportDependencies = {
	getOpenOperations: async (input) => getOpenOperations.run({ input }),
	computeFeatures: async (input, now) =>
		computeRiskFeaturesForOpenOperations(input, undefined, now),
	writeHtml: generateRiskHtml,
	getHistoricalComparison: async ({ organizationId, operation, features }) => {
		if (features.cycleTimeSource !== "observed") {
			return {
				sampleSize: 0,
				completedOperationSampleSize: 0,
				currentCycleTimeMinutes: null,
				historicalMedianCycleTimeMinutes: null,
				cycleDurationDifferencePercent: null,
				slowerThanHistoricalPercent: null,
				historicalPercentile25Minutes: null,
				historicalPercentile75Minutes: null,
				historyStartDate: null,
				historyEndDate: null,
				lookbackDaysUsed: 0,
				maximumLookbackDays: 180,
				targetSampleSize: 30,
				maximumSampleSize: 50,
				maximumCyclesPerCompletedOperation: 15,
				selectionPolicy: "not evaluated because no observed current cycle time is available",
				comparisonGroup: "not evaluated because the current operation has no observed cycle time",
				inclusionCriteria: [],
				unavailableCriteria: ["observed current cycle time"],
				exclusionReasons: ["current operation has no observed cycle time"],
				sourceRecords: [
					`scheduled_operations.id=${operation.id}`,
					`part_events.scheduled_operation_id=${operation.id}`,
				],
				confidence: "none",
			};
		}
		return getHistoricalComparableRuns.run({
			input: {
				organizationId,
				partNo: operation.partNo,
				operationNumber: operation.operationNumber,
				operationName: operation.operationName,
				machineName: operation.machineName,
				rework: operation.rework ?? false,
				targetQuantity: operation.targetQuantity,
				ncProgramName: operation.ncProgramName ?? null,
				currentCycleTimeMinutes: features.currentCycleTimeMinutes ?? null,
			},
		});
	},
	getDowntimeSignals: async ({ organizationId, operation }) => {
		if (operation.assignedMachineId === null) return { signals: [], excludedEvents: null };
		return getDowntimeCauseSignals.run({
			input: {
				organizationId,
				scheduledOperationId: operation.id,
				machineId: operation.assignedMachineId,
			},
		});
	},
	getExecutionEvidence: async ({ organizationId, operation }) =>
		getOperationExecutionEvidence.run({
			input: {
				organizationId,
				scheduledOperationId: operation.id,
				workOrderRef: operation.workOrderRef,
				partNo: operation.partNo,
				operationNumber: operation.operationNumber,
			},
		}),
	getRiskHistory: readOtdRiskHistory,
};

async function mapWithConcurrency<T>(
	items: readonly T[],
	concurrency: number,
	mapper: (item: T) => Promise<void>,
): Promise<void> {
	let nextIndex = 0;
	const workerCount = Math.min(Math.max(1, concurrency), items.length);
	await Promise.all(
		Array.from({ length: workerCount }, async () => {
			while (nextIndex < items.length) {
				const index = nextIndex;
				nextIndex += 1;
				const item = items[index];
				if (item !== undefined) await mapper(item);
			}
		}),
	);
}

export interface OtdRiskReportResult {
	organizationId: number;
	openOperations: number;
	flaggedOperations: number;
	atRisk: number;
	watch: number;
	failedOperations: number;
	errors: OperationRiskFeatureBatch["errors"];
	assessments: RiskAssessment[];
	outputPath: string;
	operationsWritten: number;
	machinesWritten: number;
	metadata?: OtdRiskRunMetadata;
}

export interface OtdRiskNarrativeEvidence {
	scheduledOperationId: number;
	workOrderRef: string;
	partNo: string;
	operationName: string;
	operationNumber: number;
	machineName: string;
	severity: "watch" | "at risk";
	notStarted: boolean;
	upstreamBlocked: boolean;
	hoursShort: number | null;
	upcomingUnavailabilityHours: number;
	cycleTimeSource: OperationRiskFeatures["cycleTimeSource"];
	projectionCycleSource?: NonNullable<OperationRiskFeatures["projectionCycleSource"]>;
	projectionBlockedReason?: string | null;
	planValidation?: OperationPlanValidation;
	cycleQuality?: CycleValueQuality;
	provenance?: OperationRiskFeatures["provenance"];
	metricProvenance?: OperationRiskFeatures["metricProvenance"];
	targetQuantity: number;
	quantityProduced: number;
	actualStartTime: string | null;
	requiredRate: number | null;
	actualRate: number | null;
	remainingAvailableHours: number | null;
	capacityCalendarEvidence?: CapacityCalendarEvidence;
	plannedStartDate: string;
	plannedFinishDate: string;
	calculationTime: string;
	projectedFinishDate: string | null;
	remainingQuantity: number;
	requiredCycleTimeMinutes: number | null;
	currentCycleTimeMinutes: number | null;
	paceGapPercent: number | null;
	actualDowntimeMinutes: number;
	setupDurationMinutes: number;
	estimatedSetupTimeMinutes: number | null;
	setupOverrunHours: number | null;
	spindleTimeMinutes: number;
	cuttingTimeMinutes: number;
	dataQualityIssues: string[];
	routing: RoutingContext;
	machineContention: MachineContentionContext | null;
	historicalComparison: HistoricalComparableRuns | null;
	downtimeSignals: DowntimeCauseSignal[];
	workOrderImpact: WorkOrderImpact;
	isEarliestRiskyOpenStep: boolean;
	rootCauseEvidence: RelationshipEvidence[];
	executionEvidence?: OperationExecutionEvidence | null;
	factoryRipple?: FactoryRippleMap | null;
	riskAcceleration?: RiskAcceleration | null;
	probabilisticFinish?: ProbabilisticFinishWindow | null;
	scheduleAssumptionChallenge?: ScheduleAssumptionChallenge | null;
	crossWorkOrderPattern?: CrossWorkOrderPattern | null;
}

function buildEvidencePanels(evidence: OtdRiskNarrativeEvidence): EvidencePanel[] {
	const panels: EvidencePanel[] = [];
	if (evidence.planValidation && evidence.planValidation.status !== "valid") {
		panels.push({
			label: "planning values need verification",
			entityType: "cause_or_signal",
			why: "The raw plan contains a value combination that cannot safely support an unqualified projection.",
			calculation:
				"Validate target quantity, per-unit cycle, setup, assigned machine, planned window, and implied load without changing units.",
			inputsUsed: [
				`plan status ${evidence.planValidation.status}`,
				`planned window ${evidence.planValidation.plannedWindowHours ?? "not available"} hours`,
				`implied load ${evidence.planValidation.impliedLoadHours ?? "not available"} hours`,
			],
			sourceRecords: evidence.planValidation.sourceRecords,
			currentState:
				evidence.projectionCycleSource === "unavailable"
					? "Plan-based projection withheld."
					: `Projection uses ${evidence.projectionCycleSource} cycle evidence instead of the questionable planned value.`,
			evidenceLevel: "recorded",
			confidence: "high",
		});
	}
	if (evidence.cycleQuality && evidence.cycleQuality.excludedSampleCount > 0) {
		panels.push({
			label: `${evidence.cycleQuality.excludedSampleCount} cycle samples excluded`,
			entityType: "metric",
			why: "These raw machine-cycle readings failed the conservative cycle-quality rules.",
			calculation:
				"Exclude sub-second, over-shift, and more-than-ten-times recent-median samples; use the median of retained STANDARD cycles.",
			inputsUsed: [
				`raw samples ${evidence.cycleQuality.rawSampleCount}`,
				`accepted samples ${evidence.cycleQuality.acceptedSampleCount}`,
				`quality status ${evidence.cycleQuality.status}`,
			],
			sourceRecords: [`part_events.scheduled_operation_id=${evidence.scheduledOperationId}`],
			evidenceLevel: "proven",
			confidence: "high",
		});
	}
	if (evidence.routing.openDownstreamOperations.length > 0) {
		panels.push({
			label: `operations ${evidence.routing.openDownstreamOperations
				.map((operation) => operation.operationNumber)
				.join(", ")} may also be affected`,
			why: `Later routing steps in work order ${evidence.workOrderRef} come after operation ${evidence.operationNumber}, so they are exposed when this step remains risky.`,
			calculation:
				"Possible later steps = open operations in the same work order with a greater operation number. This does not prove blocking.",
			inputsUsed: [
				`current operation ${evidence.operationNumber}`,
				`later operations ${evidence.routing.openDownstreamOperations
					.map((operation) => operation.operationNumber)
					.join(", ")}`,
				`work_order_ref ${evidence.workOrderRef}`,
			],
			sourceRecords: [
				`scheduled_operations.id=${evidence.scheduledOperationId}`,
				`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
			],
		});
	}
	if (evidence.paceGapPercent !== null && evidence.paceGapPercent > 0) {
		panels.push({
			label: `${evidence.paceGapPercent}% below the pace needed`,
			why: "The current production rate is slower than the rate needed to finish by the planned completion time.",
			calculation: "(required rate - actual rate) / required rate * 100.",
			inputsUsed: [
				`requiredRate ${evidence.requiredRate ?? "not available"}`,
				`actualRate ${evidence.actualRate ?? "not available"}`,
				`remainingQuantity ${evidence.remainingQuantity}`,
				`remainingAvailableHours ${evidence.remainingAvailableHours ?? "not available"}`,
			],
			sourceRecords: [
				`scheduled_operations.id=${evidence.scheduledOperationId}`,
				`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
				`part_events.scheduled_operation_id=${evidence.scheduledOperationId}`,
			],
		});
	}
	if (
		evidence.historicalComparison?.cycleDurationDifferencePercent !== null &&
		evidence.historicalComparison?.cycleDurationDifferencePercent !== undefined &&
		evidence.historicalComparison.cycleDurationDifferencePercent > 0 &&
		(evidence.historicalComparison.confidence === "moderate" ||
			evidence.historicalComparison.confidence === "high")
	) {
		panels.push({
			label: `${evidence.historicalComparison.cycleDurationDifferencePercent}% longer than comparable completed work`,
			why: "The current observed cycle duration is longer than the median duration of the approved comparable completed work.",
			calculation:
				"(current observed cycle time - historical median cycle time) / historical median cycle time * 100.",
			inputsUsed: [
				`currentCycleTimeMinutes ${evidence.historicalComparison.currentCycleTimeMinutes ?? "not available"}`,
				`historicalMedianCycleTimeMinutes ${evidence.historicalComparison.historicalMedianCycleTimeMinutes ?? "not available"}`,
				`sampleSize ${evidence.historicalComparison.sampleSize}`,
				`comparisonGroup ${evidence.historicalComparison.comparisonGroup}`,
			],
			sourceRecords: [
				`scheduled_operations.part_no=${evidence.partNo}`,
				`scheduled_operations.operation_number=${evidence.operationNumber}`,
				"part_events.cycle_time",
			],
		});
	}
	if (evidence.machineContention?.overlappingOperations.length) {
		const conflictCount = evidence.machineContention.overlappingOperations.length;
		panels.push({
			label: `${conflictCount} other open operation${conflictCount === 1 ? "" : "s"} have overlapping planned windows on ${evidence.machineName}`,
			why: "Other open work is assigned to the same machine during an overlapping planned window; readiness and dispatch order are not yet proven.",
			calculation:
				"Machine contention = open operations on the same assigned machine whose planned windows overlap this operation.",
			inputsUsed: evidence.machineContention.overlappingOperations.map(
				(operation) =>
					`operation ${operation.scheduledOperationId}, work order ${operation.workOrderRef}, op ${operation.operationNumber}`,
			),
			sourceRecords: [
				`scheduled_operations.assigned_machine_id=${evidence.machineContention.machineId}`,
				`machines.name=${evidence.machineName}`,
			],
		});
	}
	if (evidence.quantityProduced === 0) {
		panels.push({
			label: "produced quantity is 0",
			why: "The operation has no produced quantity recorded in its production progress.",
			calculation:
				"Produced quantity is rolled up from production progress for this scheduled operation.",
			inputsUsed: [
				`scheduledOperationId ${evidence.scheduledOperationId}`,
				`quantityProduced ${evidence.quantityProduced}`,
				`targetQuantity ${evidence.targetQuantity}`,
			],
			sourceRecords: [
				`scheduled_operations.id=${evidence.scheduledOperationId}`,
				`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
			],
		});
	}
	for (const signal of evidence.downtimeSignals.filter((item) => item.lostHours > 0).slice(0, 2)) {
		panels.push({
			label:
				signal.proofStrength === "recorded"
					? `${signal.label} accounts for ${signal.lostHours} linked downtime hour${signal.lostHours === 1 ? "" : "s"}`
					: `${signal.lostHours} stopped hour${signal.lostHours === 1 ? "" : "s"} recorded as ${signal.label}`,
			why:
				signal.proofStrength === "recorded"
					? "This lost time is recorded against downtime events for the production run."
					: "This is an operational signal and should not be treated as a proven root cause by itself.",
			calculation: "Lost hours = sum of downtime event overlap durations.",
			inputsUsed: [
				`eventCount ${signal.eventCount}`,
				`lostHours ${signal.lostHours}`,
				`source ${signal.source}`,
				`captureSource ${signal.captureSource}`,
				`attributionMethod ${signal.attributionMethod}`,
			],
			sourceRecords: signal.sourceRecords,
		});
	}
	if (evidence.hoursShort !== null && evidence.hoursShort > 0) {
		panels.push({
			label: `${evidence.hoursShort} more production hours than available`,
			why: "The projected remaining production time is larger than the remaining available machine capacity before the planned finish.",
			calculation:
				"hoursShort = projected remaining production hours - remaining available capacity hours.",
			inputsUsed: [
				`requiredRate ${evidence.requiredRate ?? "not available"}`,
				`actualRate ${evidence.actualRate ?? "not available"}`,
				`hoursShort ${evidence.hoursShort}`,
				`cycleTimeSource ${evidence.cycleTimeSource}`,
			],
			sourceRecords: [
				`scheduled_operations.id=${evidence.scheduledOperationId}`,
				`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
				`machine_unavailabilities for machine ${evidence.machineName}`,
			],
		});
	}
	if ((evidence.workOrderImpact.projectedWorkOrderLateHours ?? 0) > 0) {
		panels.push({
			label: `work order ${evidence.workOrderRef} is projected ${evidence.workOrderImpact.projectedWorkOrderLateHours} hours late`,
			why: "The projected work-order finish is later than the planned finish for the work order.",
			calculation: "projected work-order finish - planned work-order finish.",
			inputsUsed: [
				`plannedWorkOrderFinishDate ${evidence.workOrderImpact.plannedWorkOrderFinishDate ?? "not available"}`,
				`projectedWorkOrderFinishDate ${evidence.workOrderImpact.projectedWorkOrderFinishDate ?? "not available"}`,
				`drivingScheduledOperationId ${evidence.workOrderImpact.drivingScheduledOperationId ?? "not available"}`,
			],
			sourceRecords: [
				`scheduled_operations.work_order_ref=${evidence.workOrderRef}`,
				"computed operation projected finish dates",
			],
		});
	}
	panels.push({
		label:
			evidence.projectionCycleSource === "observed"
				? "Confidence is higher"
				: evidence.projectionCycleSource === "unavailable"
					? "Projection unavailable"
					: "Confidence is moderate",
		why:
			evidence.projectionCycleSource === "observed"
				? "The projection uses the validated median of observed STANDARD cycle-time data."
				: evidence.projectionCycleSource === "unavailable"
					? (evidence.projectionBlockedReason ?? "No defensible cycle value is available.")
					: "The projection falls back to a validated planned estimate because observed cycle-time data was not available.",
		calculation:
			"Cycle priority = validated observed cycle, then validated historical cycle, then validated planned cycle; otherwise withhold the projection.",
		inputsUsed: [
			`actualStartTime ${evidence.actualStartTime ?? "not available"}`,
			`cycleTimeSource ${evidence.projectionCycleSource}`,
		],
		sourceRecords: evidence.provenance?.sourceRecords ?? [
			`scheduled_operations.id=${evidence.scheduledOperationId}`,
			`production_runs.scheduled_operation_id=${evidence.scheduledOperationId}`,
		],
	});
	return panels;
}

function buildSupervisorFallback(evidence: OtdRiskNarrativeEvidence): string {
	const sentences: string[] = [];
	const downstreamNumbers = evidence.routing.openDownstreamOperations
		.map((operation) => operation.operationNumber)
		.join(", ");
	const riskDriver =
		evidence.isEarliestRiskyOpenStep && evidence.routing.openDownstreamOperations.length > 0
			? "the current leading routing risk for this work order"
			: "a current schedule risk in this work order";
	const productionState =
		evidence.quantityProduced === 0
			? `Operation ${evidence.operationNumber} has not produced any quantity`
			: `has produced ${evidence.quantityProduced} of ${evidence.targetQuantity}`;

	const shortfallText =
		(evidence.hoursShort ?? 0) > 0
			? ` and ${
					evidence.cycleTimeSource === "estimated" ? "is estimated to have" : "has"
				} ${evidence.hoursShort} more production hours than the schedule currently allows`
			: "";
	sentences.push(
		evidence.quantityProduced === 0
			? `Work order ${evidence.workOrderRef} is ${evidence.severity} because ${productionState}${shortfallText}.`
			: `Work order ${evidence.workOrderRef} is ${evidence.severity} because Operation ${evidence.operationNumber} ${productionState}${shortfallText}.`,
	);
	if (evidence.paceGapPercent !== null && evidence.paceGapPercent > 0) {
		sentences.push(
			`Its current pace is ${evidence.paceGapPercent}% below the pace needed to finish on time.`,
		);
	}
	if (
		evidence.historicalComparison?.cycleDurationDifferencePercent !== null &&
		evidence.historicalComparison?.cycleDurationDifferencePercent !== undefined &&
		evidence.historicalComparison.cycleDurationDifferencePercent > 0 &&
		(evidence.historicalComparison.confidence === "moderate" ||
			evidence.historicalComparison.confidence === "high") &&
		sentences.length < 3
	) {
		sentences.push(
			`Its cycle time is ${evidence.historicalComparison.cycleDurationDifferencePercent}% longer than comparable completed work.`,
		);
	}
	if (evidence.routing.openDownstreamOperations.length > 0 && sentences.length < 3) {
		sentences.push(
			`Operations ${downstreamNumbers} are later routing steps that may be affected, making Operation ${evidence.operationNumber} ${riskDriver}.`,
		);
	}
	if (evidence.machineContention?.overlappingOperations.length && sentences.length < 3) {
		const conflictCount = evidence.machineContention.overlappingOperations.length;
		sentences.push(
			`${evidence.machineName} also has ${conflictCount} other open operation${conflictCount === 1 ? "" : "s"} in overlapping planned windows, which indicates possible shared-capacity pressure.`,
		);
	}
	if ((evidence.workOrderImpact.projectedWorkOrderLateHours ?? 0) > 0 && sentences.length < 3) {
		sentences.push(
			`If the current projection holds, work order ${evidence.workOrderRef} is projected ${evidence.workOrderImpact.projectedWorkOrderLateHours} hours late.`,
		);
	}
	if (evidence.cycleTimeSource === "estimated" && sentences.length < 3) {
		sentences.push(
			"Confidence is moderate because the system has planned timing data, but no observed cycle-time evidence for this operation.",
		);
	} else if (sentences.length < 3) {
		sentences.push(
			"Confidence is higher because the projection uses observed cycle-time evidence.",
		);
	}

	return sentences.slice(0, 3).join(" ");
}

export interface PreparedOtdRiskReport {
	organizationId: number;
	openOperations: number;
	flaggedOperations: number;
	atRisk: number;
	watch: number;
	failedOperations: number;
	errors: OperationRiskFeatureBatch["errors"];
	assessments: RiskAssessment[];
	rows: OtdRiskReportRow[];
	narrativeEvidence: OtdRiskNarrativeEvidence[];
	workOrderEvidence: OtdWorkOrderEvidence[];
	workOrders: OtdWorkOrderReport[];
	dataSource?: DataSourceVerification;
}

async function prepareOrganizationRiskReportCore(
	input: { organizationId: number; workOrderLimit?: number; workOrderRefs?: string[] },
	dependencies: OtdRiskReportDependencies,
	now: Date,
	dataSource?: DataSourceVerification,
): Promise<PreparedOtdRiskReport> {
	const riskHistoryPromise =
		dependencies.getRiskHistory?.(input.organizationId) ?? Promise.resolve([]);
	const { operations: allOpenOperations } = await dependencies.getOpenOperations({
		organizationId: input.organizationId,
	});
	const riskHistory = await riskHistoryPromise;
	const selectedWorkOrders =
		input.workOrderRefs && input.workOrderRefs.length > 0
			? new Set(input.workOrderRefs)
			: input.workOrderLimit === undefined
				? null
				: new Set(
						[...new Set(allOpenOperations.map((operation) => operation.workOrderRef))].slice(
							0,
							input.workOrderLimit,
						),
					);
	const operations =
		selectedWorkOrders === null
			? allOpenOperations
			: allOpenOperations.filter((operation) => selectedWorkOrders.has(operation.workOrderRef));
	const featureBatch = await dependencies.computeFeatures(
		{ organizationId: input.organizationId, operations },
		now,
	);
	const operationsById = new Map(operations.map((operation) => [operation.id, operation]));
	const featuresById = new Map(
		featureBatch.features.map((features) => [features.scheduledOperationId, features]),
	);

	const assessments = assessOperationRisks(
		featureBatch.features.flatMap((features) => {
			const operation = operationsById.get(features.scheduledOperationId);
			return operation?.assignedMachineId === null || operation === undefined
				? []
				: [{ features, machineId: operation.assignedMachineId }];
		}),
	);

	const rows = assessments.flatMap((assessment): OtdRiskReportRow[] => {
		const operation = operationsById.get(assessment.scheduledOperationId);
		if (!operation) return [];
		return [
			{
				...assessment,
				machineName: operation.machineName ?? `Machine ${assessment.machineId}`,
				operationNumber: operation.operationNumber,
				workOrderRef: operation.workOrderRef,
				partNo: operation.partNo,
				operationName: operation.operationName,
				plannedFinishDate: operation.plannedFinishDate,
			},
		];
	});

	const assessmentById = new Map(
		assessments.map((assessment) => [assessment.scheduledOperationId, assessment]),
	);
	const workOrderImpactByRef = new Map<string, WorkOrderImpact>();
	for (const workOrderRef of new Set(operations.map((operation) => operation.workOrderRef))) {
		const workOrderOperations = operations.flatMap((operation) => {
			const features = featuresById.get(operation.id);
			const assessment = assessmentById.get(operation.id);
			if (!features || operation.workOrderRef !== workOrderRef) return [];
			return [
				{
					scheduledOperationId: operation.id,
					operationNumber: operation.operationNumber,
					plannedStartDate: operation.plannedStartDate,
					plannedFinishDate: operation.plannedFinishDate,
					projectedFinishDate: features.projectedFinishDate,
					hoursShort: features.hoursShort,
					severity: assessment?.severity,
					notStarted: features.notStarted,
				},
			];
		});
		const impact = buildWorkOrderImpact(workOrderRef, workOrderOperations, now);
		if (
			impact.plannedWorkOrderFinishDate &&
			impact.projectedWorkOrderFinishDate &&
			impact.projectedWorkOrderLateHours !== null
		) {
			const delayBreakdown = buildWorkOrderDelayBreakdown({
				plannedFinishDate: impact.plannedWorkOrderFinishDate,
				calculationTime: now.toISOString(),
				projectedFinishDate: impact.projectedWorkOrderFinishDate,
				operationsAreConfirmedSequential: false,
				operationContributions: workOrderOperations.map((candidate) => {
					const candidateFeatures = featuresById.get(candidate.scheduledOperationId);
					const candidateOperation = operationsById.get(candidate.scheduledOperationId);
					const cycleMinutes =
						candidateFeatures?.projectionCycleSource === "unavailable"
							? 0
							: (candidateFeatures?.currentCycleTimeMinutes ?? 0);
					const remainingQuantity =
						candidateFeatures?.remainingQuantity ??
						Math.max(
							0,
							(candidateOperation?.targetQuantity ?? 0) -
								(candidateFeatures?.quantityProduced ?? 0),
						);
					return {
						scheduledOperationId: candidate.scheduledOperationId,
						operationNumber: candidate.operationNumber,
						processingHours: (cycleMinutes * remainingQuantity) / 60,
						waitingHours: 0,
						confirmedUnavailabilityHours: candidateFeatures?.upcomingUnavailabilityHours ?? 0,
						unavailabilityIncludedInProjectedFinish: true,
						relationshipConfidence:
							candidateFeatures?.projectionCycleSource === "observed"
								? "high"
								: candidateFeatures?.projectionCycleSource === "historical"
									? "moderate"
									: "low",
					};
				}),
			});
			impact.delayBreakdown = delayBreakdown;
			if (delayBreakdown.unattributedHours > 0.1) {
				impact.projectedWorkOrderFinishDate = null;
				impact.projectedWorkOrderLateHours = null;
			}
		}
		workOrderImpactByRef.set(workOrderRef, impact);
	}

	const historicalById = new Map<number, HistoricalComparableRuns | null>();
	const downtimeById = new Map<number, DowntimeEvidenceResult>();
	const executionEvidenceById = new Map<number, OperationExecutionEvidence | null>();
	await mapWithConcurrency(assessments, 6, async (assessment) => {
		const operation = operationsById.get(assessment.scheduledOperationId);
		const features = featuresById.get(assessment.scheduledOperationId);
		if (!operation || !features) return;
		const [historical, downtime, executionEvidence] = await Promise.all([
			dependencies.getHistoricalComparison?.({
				organizationId: input.organizationId,
				operation,
				features,
			}) ?? Promise.resolve(null),
			dependencies.getDowntimeSignals?.({
				organizationId: input.organizationId,
				operation,
				features,
			}) ?? Promise.resolve({ signals: [], excludedEvents: null }),
			dependencies.getExecutionEvidence?.({
				organizationId: input.organizationId,
				operation,
			}) ?? Promise.resolve(null),
		]);
		historicalById.set(assessment.scheduledOperationId, historical);
		downtimeById.set(assessment.scheduledOperationId, downtime);
		executionEvidenceById.set(assessment.scheduledOperationId, executionEvidence);
	});

	const narrativeEvidence = assessments.flatMap((assessment): OtdRiskNarrativeEvidence[] => {
		const features = featuresById.get(assessment.scheduledOperationId);
		const operation = operationsById.get(assessment.scheduledOperationId);
		if (!features || !operation) return [];
		const routing = buildRoutingContext(
			operations
				.filter((candidate) => candidate.workOrderRef === operation.workOrderRef)
				.map((candidate) => ({
					scheduledOperationId: candidate.id,
					operationNumber: candidate.operationNumber,
					operationName: candidate.operationName,
					status: candidate.status ?? "scheduled",
					machineName: candidate.machineName,
					plannedStartDate: candidate.plannedStartDate,
					plannedFinishDate: candidate.plannedFinishDate,
					projectedFinishDate: featuresById.get(candidate.id)?.projectedFinishDate ?? null,
					actualStartTime: featuresById.get(candidate.id)?.actualStartTime ?? null,
					quantityProduced: featuresById.get(candidate.id)?.quantityProduced ?? 0,
				})),
			operation.operationNumber,
		);
		const machineContention =
			operation.assignedMachineId === null
				? null
				: buildMachineContentionContext({
						machineId: operation.assignedMachineId,
						machineName: operation.machineName,
						currentScheduledOperationId: operation.id,
						currentPlannedStartDate: operation.plannedStartDate,
						currentPlannedFinishDate: operation.plannedFinishDate,
						operations: allOpenOperations
							.filter((candidate) => candidate.assignedMachineId === operation.assignedMachineId)
							.map((candidate) => ({
								scheduledOperationId: candidate.id,
								workOrderRef: candidate.workOrderRef,
								partNo: candidate.partNo,
								operationNumber: candidate.operationNumber,
								operationName: candidate.operationName,
								plannedStartDate: candidate.plannedStartDate,
								plannedFinishDate: candidate.plannedFinishDate,
								status: candidate.status ?? "scheduled",
							})),
					});
		const riskyOperationNumbersInWorkOrder = assessments.flatMap((candidateAssessment) => {
			const candidate = operationsById.get(candidateAssessment.scheduledOperationId);
			return candidate?.workOrderRef === operation.workOrderRef ? [candidate.operationNumber] : [];
		});
		const downtimeEvidence = downtimeById.get(assessment.scheduledOperationId) ?? {
			signals: [],
			excludedEvents: null,
		};
		const downtimeSignals = downtimeEvidence.signals;
		const executionEvidence = executionEvidenceById.get(assessment.scheduledOperationId) ?? null;
		const workOrderImpact =
			workOrderImpactByRef.get(operation.workOrderRef) ??
			buildWorkOrderImpact(operation.workOrderRef, []);
		const factoryRipple = buildFactoryRippleMap({
			drivingScheduledOperationId:
				workOrderImpact.drivingScheduledOperationId ?? assessment.scheduledOperationId,
			currentWorkOrderRef: operation.workOrderRef,
			downstreamOperations: routing.openDownstreamOperations.map((candidate) => ({
				scheduledOperationId: candidate.scheduledOperationId,
				operationNumber: candidate.operationNumber,
			})),
			machineContention,
			routingConfidence: routing.relationshipConfidence,
		});
		const riskAcceleration = buildRiskAcceleration({
			workOrderRef: operation.workOrderRef,
			currentSnapshotTime: now.toISOString(),
			currentLateHours: workOrderImpact.projectedWorkOrderLateHours,
			history: riskHistory,
		});
		const historicalComparison = historicalById.get(assessment.scheduledOperationId) ?? null;
		const probabilisticFinish =
			workOrderImpact.drivingScheduledOperationId === assessment.scheduledOperationId
				? buildProbabilisticFinishWindow({
						plannedFinishDate: workOrderImpact.plannedWorkOrderFinishDate,
						projectedFinishDate: workOrderImpact.projectedWorkOrderFinishDate,
						remainingQuantity:
							features.remainingQuantity ??
							Math.max(0, operation.targetQuantity - (features.quantityProduced ?? 0)),
						selectedCycleTimeMinutes: features.currentCycleTimeMinutes ?? null,
						historical: historicalComparison,
						routingConfidence: routing.relationshipConfidence,
					})
				: null;
		const scheduleAssumptionChallenge = buildScheduleAssumptionChallenge({
			plannedCycleTimeMinutes: operation.estimatedCycleTimeMinutes,
			historical: historicalComparison,
		});
		const rootCauseEvidence = [
			...buildOperationRootCauseEvidence({
				scheduledOperationId: assessment.scheduledOperationId,
				operationNumber: operation.operationNumber,
				machineName: operation.machineName ?? `Machine ${assessment.machineId}`,
				estimatedSetupTimeMinutes: operation.estimatedSetupTimeMinutes ?? null,
				actualSetupDurationMinutes: features.setupDurationMinutes ?? 0,
				reworkRecorded: operation.rework ?? false,
				downtimeSignals,
				downtimeExclusion: downtimeEvidence.excludedEvents,
			}),
			...(executionEvidence?.relationshipEvidence ?? []),
		];
		return [
			{
				scheduledOperationId: assessment.scheduledOperationId,
				workOrderRef: operation.workOrderRef,
				partNo: operation.partNo,
				operationName: operation.operationName,
				operationNumber: operation.operationNumber,
				machineName: operation.machineName ?? `Machine ${assessment.machineId}`,
				severity: assessment.severity,
				notStarted: features.notStarted,
				upstreamBlocked: features.upstreamBlocked,
				hoursShort: features.hoursShort,
				upcomingUnavailabilityHours: features.upcomingUnavailabilityHours,
				cycleTimeSource: features.cycleTimeSource,
				projectionCycleSource:
					features.projectionCycleSource ??
					(features.cycleTimeSource === "observed" ? "observed" : "planned"),
				projectionBlockedReason: features.projectionBlockedReason ?? null,
				planValidation: features.planValidation,
				cycleQuality: features.cycleQuality,
				provenance: features.provenance,
				metricProvenance: features.metricProvenance,
				targetQuantity: features.targetQuantity ?? operation.targetQuantity,
				quantityProduced: features.quantityProduced ?? 0,
				actualStartTime: features.actualStartTime ?? null,
				requiredRate: features.requiredRate,
				actualRate: features.actualRate,
				remainingAvailableHours: features.remainingAvailableHours ?? null,
				capacityCalendarEvidence: features.capacityCalendarEvidence,
				plannedStartDate: operation.plannedStartDate,
				plannedFinishDate: operation.plannedFinishDate,
				calculationTime: now.toISOString(),
				projectedFinishDate: features.projectedFinishDate,
				remainingQuantity:
					features.remainingQuantity ??
					Math.max(0, operation.targetQuantity - (features.quantityProduced ?? 0)),
				requiredCycleTimeMinutes: features.requiredCycleTimeMinutes ?? null,
				currentCycleTimeMinutes: features.currentCycleTimeMinutes ?? null,
				paceGapPercent: features.paceGapPercent ?? null,
				actualDowntimeMinutes: features.actualDowntimeMinutes ?? 0,
				setupDurationMinutes: features.setupDurationMinutes ?? 0,
				estimatedSetupTimeMinutes: operation.estimatedSetupTimeMinutes ?? null,
				setupOverrunHours: features.setupOverrunHours ?? null,
				spindleTimeMinutes: features.spindleTimeMinutes ?? 0,
				cuttingTimeMinutes: features.cuttingTimeMinutes ?? 0,
				dataQualityIssues: features.dataQualityIssues ?? [],
				routing,
				machineContention,
				historicalComparison,
				downtimeSignals,
				workOrderImpact,
				isEarliestRiskyOpenStep:
					Math.min(...riskyOperationNumbersInWorkOrder) === operation.operationNumber,
				rootCauseEvidence,
				executionEvidence,
				factoryRipple,
				riskAcceleration,
				probabilisticFinish,
				scheduleAssumptionChallenge,
			},
		];
	});

	const crossWorkOrderPatterns = buildCrossWorkOrderPatterns(
		narrativeEvidence.map((evidence) => ({
			workOrderRef: evidence.workOrderRef,
			scheduledOperationId: evidence.scheduledOperationId,
			operationNumber: evidence.operationNumber,
			operationName: evidence.operationName,
			machineName: evidence.machineName,
			partNo: evidence.partNo,
			projectedWorkOrderLateHours: evidence.workOrderImpact.projectedWorkOrderLateHours,
			hoursShort: evidence.hoursShort,
			notStarted: evidence.notStarted,
			isWorkOrderDriver:
				evidence.workOrderImpact.drivingScheduledOperationId === evidence.scheduledOperationId,
		})),
	);
	for (const evidence of narrativeEvidence) {
		evidence.crossWorkOrderPattern =
			crossWorkOrderPatterns.get(evidence.scheduledOperationId) ?? null;
	}
	const evidenceById = new Map(
		narrativeEvidence.map((evidence) => [evidence.scheduledOperationId, evidence]),
	);
	for (const row of rows) {
		const evidence = evidenceById.get(row.scheduledOperationId);
		if (evidence) {
			row.explanation = buildSupervisorFallback(evidence);
			row.evidencePanels = buildEvidencePanels(evidence);
		}
	}
	const workOrderEvidence = buildOtdEvidenceGraph(narrativeEvidence);
	const workOrders = deterministicWorkOrderReports(workOrderEvidence);

	return {
		organizationId: input.organizationId,
		openOperations: operations.length,
		flaggedOperations: assessments.length,
		atRisk: assessments.filter((assessment) => assessment.severity === "at risk").length,
		watch: assessments.filter((assessment) => assessment.severity === "watch").length,
		failedOperations: featureBatch.errors.length,
		errors: featureBatch.errors,
		assessments,
		rows,
		narrativeEvidence,
		workOrderEvidence,
		workOrders,
		dataSource,
	};
}

export async function prepareOrganizationRiskReport(
	input: { organizationId: number; workOrderLimit?: number; workOrderRefs?: string[] },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now?: Date,
): Promise<PreparedOtdRiskReport> {
	if (dependencies === defaultDependencies && !hasActiveDatabaseSnapshot()) {
		return withReadOnlySnapshot(async (snapshot) => {
			const dataSource = await verifyLiveDataSource(input.organizationId);
			return prepareOrganizationRiskReportCore(
				input,
				dependencies,
				new Date(snapshot.snapshotTime),
				dataSource,
			);
		});
	}
	return prepareOrganizationRiskReportCore(input, dependencies, now ?? new Date());
}

export async function generateOrganizationRiskReport(
	input: { organizationId: number; outputPath?: string; metadata?: OtdRiskRunMetadata },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now?: Date,
): Promise<OtdRiskReportResult> {
	const prepared = await prepareOrganizationRiskReport(input, dependencies, now);
	const metadata =
		input.metadata && prepared.dataSource
			? { ...input.metadata, dataSource: prepared.dataSource }
			: input.metadata;

	const htmlResult = await dependencies.writeHtml(
		input.organizationId,
		prepared.rows,
		input.outputPath ?? `output/otd-risk-org-${input.organizationId}.html`,
		metadata,
		prepared.workOrders,
	);

	return {
		organizationId: prepared.organizationId,
		openOperations: prepared.openOperations,
		flaggedOperations: prepared.flaggedOperations,
		atRisk: prepared.atRisk,
		watch: prepared.watch,
		failedOperations: prepared.failedOperations,
		errors: prepared.errors,
		assessments: prepared.assessments,
		...htmlResult,
		metadata,
	};
}

export const prepareOtdRiskReport = defineTool({
	name: "prepareOtdEvidenceGraph",
	description:
		"Loads open operations once, computes and classifies operation risk, builds work-order relationship evidence and auditable claims, and returns the complete OTD evidence graph without writing HTML.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
	}),
	output: v.object({
		organizationId: v.number(),
		openOperations: v.number(),
		flaggedOperations: v.number(),
		atRisk: v.number(),
		watch: v.number(),
		failedOperations: v.number(),
		errors: v.array(v.object({ scheduledOperationId: v.number(), error: v.string() })),
		rows: v.array(
			v.object({
				scheduledOperationId: v.number(),
				machineId: v.number(),
				machineName: v.string(),
				operationNumber: v.optional(v.number()),
				severity: v.union([v.literal("watch"), v.literal("at risk")]),
				explanation: v.string(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationName: v.string(),
				plannedFinishDate: v.string(),
				projectedFinishDate: v.nullable(v.string()),
				evidencePanels: v.optional(
					v.array(
						v.object({
							label: v.string(),
							entityType: v.optional(
								v.union([
									v.literal("work_order"),
									v.literal("operation"),
									v.literal("machine"),
									v.literal("part"),
									v.literal("customer"),
									v.literal("routing_step"),
									v.literal("metric"),
									v.literal("cause_or_signal"),
								]),
							),
							why: v.string(),
							calculation: v.string(),
							inputsUsed: v.array(v.string()),
							sourceRecords: v.array(v.string()),
							whatItDoes: v.optional(v.string()),
							whyItMatters: v.optional(v.string()),
							currentState: v.optional(v.string()),
						}),
					),
				),
			}),
		),
		narrativeEvidence: v.array(v.any()),
		workOrderEvidence: v.array(v.any()),
		workOrders: v.array(v.any()),
		dataSource: v.optional(v.any()),
	}),
	async run({ input }) {
		const { assessments: _assessments, ...prepared } = await prepareOrganizationRiskReport(input);
		return prepared;
	},
});

export const generateOtdRiskReport = defineTool({
	name: "generateOtdRiskReport",
	description:
		"Generates a complete OTD risk report for one organization in a single call. It loads open operations once, computes all features with bounded concurrency, applies deterministic risk policy and narratives, and renders HTML without recomputing features.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		outputPath: v.optional(v.pipe(v.string(), v.minLength(1))),
		metadata: v.optional(
			v.object({
				executionMode: v.union([
					v.literal("llm"),
					v.literal("deterministic"),
					v.literal("fallback"),
				]),
				model: v.string(),
				toolsUsed: v.array(v.string()),
				evidenceComponentsUsed: v.optional(v.array(v.string())),
				modelRuntime: v.optional(v.string()),
				skillsUsed: v.array(v.string()),
				narrativeSource: v.optional(
					v.union([v.literal("llm with validated fallback"), v.literal("deterministic")]),
				),
				llmNarratives: v.optional(v.number()),
				fallbackNarratives: v.optional(v.number()),
			}),
		),
	}),
	output: v.object({
		organizationId: v.number(),
		openOperations: v.number(),
		flaggedOperations: v.number(),
		atRisk: v.number(),
		watch: v.number(),
		failedOperations: v.number(),
		errors: v.array(
			v.object({
				scheduledOperationId: v.number(),
				error: v.string(),
			}),
		),
		outputPath: v.string(),
		operationsWritten: v.number(),
		machinesWritten: v.number(),
		metadata: v.optional(
			v.object({
				executionMode: v.union([
					v.literal("llm"),
					v.literal("deterministic"),
					v.literal("fallback"),
				]),
				model: v.string(),
				toolsUsed: v.array(v.string()),
				evidenceComponentsUsed: v.optional(v.array(v.string())),
				modelRuntime: v.optional(v.string()),
				skillsUsed: v.array(v.string()),
				narrativeSource: v.optional(
					v.union([v.literal("llm with validated fallback"), v.literal("deterministic")]),
				),
				llmNarratives: v.optional(v.number()),
				fallbackNarratives: v.optional(v.number()),
			}),
		),
	}),
	async run({ input }) {
		const { assessments: _assessments, ...summary } = await generateOrganizationRiskReport(input);
		return summary;
	},
});
