import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { deterministicWorkOrderReports } from "./applyLlmWorkOrderNarratives.js";
import { assessOperationRisks, type RiskAssessment } from "./assessOperationRisk.js";
import { buildOperationRootCauseEvidence } from "./buildOperationRootCauseEvidence.js";
import { buildOtdEvidenceGraph, type OtdWorkOrderEvidence } from "./buildOtdEvidenceGraph.js";
import { buildWorkOrderDelayBreakdown } from "./buildWorkOrderDelayBreakdown.js";
import {
	computeRiskFeaturesForOpenOperations,
	type OpenOperation,
	type OperationRiskFeatureBatch,
	type OperationRiskFeatures,
} from "./computeOperationRiskFeatures.js";
import {
	type EvidencePanel,
	generateRiskHtml,
	type OtdRiskReportRow,
	type OtdRiskRunMetadata,
	type OtdWorkOrderReport,
} from "./generateOtdRiskHtml.js";
import { type DowntimeCauseSignal, getDowntimeCauseSignals } from "./getDowntimeCauseSignals.js";
import {
	getHistoricalComparableRuns,
	type HistoricalComparableRuns,
} from "./getHistoricalComparableRuns.js";
import {
	buildMachineContentionContext,
	type MachineContentionContext,
} from "./getMachineContention.js";
import { getOpenOperations } from "./getOpenOperations.js";
import type { CapacityCalendarEvidence } from "./getRemainingCapacity.js";
import { buildRoutingContext, type RoutingContext } from "./getRoutingContext.js";
import { buildWorkOrderImpact, type WorkOrderImpact } from "./getWorkOrderImpact.js";
import type { RelationshipEvidence } from "./relationshipEvidence.js";

export const OTD_EVIDENCE_COMPONENTS = [
	"getOpenOperations",
	"getOperationProgress",
	"getRemainingCapacity",
	"getUpstreamChainStatus",
	"getUpcomingUnavailability",
	"assessOperationRisks",
	"getHistoricalComparableRuns",
	"getDowntimeCauseSignals",
	"buildRoutingContext",
	"buildMachineContentionContext",
	"buildWorkOrderImpact",
	"buildWorkOrderDelayBreakdown",
	"buildOperationRootCauseEvidence",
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
	}): Promise<{ signals: DowntimeCauseSignal[] }>;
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
		if (operation.assignedMachineId === null) return { signals: [] };
		return getDowntimeCauseSignals.run({
			input: {
				organizationId,
				scheduledOperationId: operation.id,
				machineId: operation.assignedMachineId,
			},
		});
	},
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
	targetQuantity: number;
	quantityProduced: number;
	actualStartTime: string | null;
	requiredRate: number | null;
	actualRate: number | null;
	remainingAvailableHours: number | null;
	capacityCalendarEvidence?: CapacityCalendarEvidence;
	plannedFinishDate: string;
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
}

function buildEvidencePanels(evidence: OtdRiskNarrativeEvidence): EvidencePanel[] {
	const panels: EvidencePanel[] = [];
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
			label: `${signal.label} added ${signal.lostHours} lost hour${signal.lostHours === 1 ? "" : "s"}`,
			why:
				signal.proofStrength === "recorded"
					? "This lost time is recorded against downtime events for the production run."
					: "This is an operational signal and should not be treated as a proven root cause by itself.",
			calculation: "Lost hours = sum of downtime event overlap durations.",
			inputsUsed: [
				`eventCount ${signal.eventCount}`,
				`lostHours ${signal.lostHours}`,
				`source ${signal.source}`,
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
			evidence.cycleTimeSource === "observed" ? "Confidence is higher" : "Confidence is moderate",
		why:
			evidence.cycleTimeSource === "observed"
				? "The projection uses observed cycle-time data from production progress."
				: "The projection falls back to scheduled estimates because observed cycle-time data was not available.",
		calculation: "cycleTimeSource = observed when average cycle time exists; otherwise estimated.",
		inputsUsed: [
			`actualStartTime ${evidence.actualStartTime ?? "not available"}`,
			`cycleTimeSource ${evidence.cycleTimeSource}`,
		],
		sourceRecords: [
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
}

export async function prepareOrganizationRiskReport(
	input: { organizationId: number; workOrderLimit?: number; workOrderRefs?: string[] },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now = new Date(),
): Promise<PreparedOtdRiskReport> {
	const { operations: allOpenOperations } = await dependencies.getOpenOperations({
		organizationId: input.organizationId,
	});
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
			impact.delayBreakdown = buildWorkOrderDelayBreakdown({
				plannedFinishDate: impact.plannedWorkOrderFinishDate,
				calculationTime: now.toISOString(),
				projectedFinishDate: impact.projectedWorkOrderFinishDate,
				operationsAreConfirmedSequential: false,
				operationContributions: workOrderOperations.map((candidate) => {
					const candidateFeatures = featuresById.get(candidate.scheduledOperationId);
					const candidateOperation = operationsById.get(candidate.scheduledOperationId);
					const cycleMinutes =
						candidateFeatures?.currentCycleTimeMinutes ??
						candidateOperation?.estimatedCycleTimeMinutes ??
						0;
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
							candidateFeatures?.cycleTimeSource === "observed" ? "high" : "moderate",
					};
				}),
			});
		}
		workOrderImpactByRef.set(workOrderRef, impact);
	}

	const historicalById = new Map<number, HistoricalComparableRuns | null>();
	const downtimeById = new Map<number, DowntimeCauseSignal[]>();
	await mapWithConcurrency(assessments, 6, async (assessment) => {
		const operation = operationsById.get(assessment.scheduledOperationId);
		const features = featuresById.get(assessment.scheduledOperationId);
		if (!operation || !features) return;
		const [historical, downtime] = await Promise.all([
			dependencies.getHistoricalComparison?.({
				organizationId: input.organizationId,
				operation,
				features,
			}) ?? Promise.resolve(null),
			dependencies.getDowntimeSignals?.({
				organizationId: input.organizationId,
				operation,
				features,
			}) ?? Promise.resolve({ signals: [] }),
		]);
		historicalById.set(assessment.scheduledOperationId, historical);
		downtimeById.set(assessment.scheduledOperationId, downtime.signals);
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
						operations: operations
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
		const downtimeSignals = downtimeById.get(assessment.scheduledOperationId) ?? [];
		const rootCauseEvidence = buildOperationRootCauseEvidence({
			scheduledOperationId: assessment.scheduledOperationId,
			operationNumber: operation.operationNumber,
			machineName: operation.machineName ?? `Machine ${assessment.machineId}`,
			estimatedSetupTimeMinutes: operation.estimatedSetupTimeMinutes ?? null,
			actualSetupDurationMinutes: features.setupDurationMinutes ?? 0,
			reworkRecorded: operation.rework ?? false,
			downtimeSignals,
		});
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
				targetQuantity: features.targetQuantity ?? operation.targetQuantity,
				quantityProduced: features.quantityProduced ?? 0,
				actualStartTime: features.actualStartTime ?? null,
				requiredRate: features.requiredRate,
				actualRate: features.actualRate,
				remainingAvailableHours: features.remainingAvailableHours ?? null,
				capacityCalendarEvidence: features.capacityCalendarEvidence,
				plannedFinishDate: operation.plannedFinishDate,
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
				historicalComparison: historicalById.get(assessment.scheduledOperationId) ?? null,
				downtimeSignals,
				workOrderImpact:
					workOrderImpactByRef.get(operation.workOrderRef) ??
					buildWorkOrderImpact(operation.workOrderRef, []),
				isEarliestRiskyOpenStep:
					Math.min(...riskyOperationNumbersInWorkOrder) === operation.operationNumber,
				rootCauseEvidence,
			},
		];
	});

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
	};
}

export async function generateOrganizationRiskReport(
	input: { organizationId: number; outputPath?: string; metadata?: OtdRiskRunMetadata },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now = new Date(),
): Promise<OtdRiskReportResult> {
	const prepared = await prepareOrganizationRiskReport(input, dependencies, now);

	const htmlResult = await dependencies.writeHtml(
		input.organizationId,
		prepared.rows,
		input.outputPath ?? `output/otd-risk-org-${input.organizationId}.html`,
		input.metadata,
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
		metadata: input.metadata,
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
