import { expect, test } from "bun:test";
import {
	applyLlmWorkOrderNarratives,
	deterministicWorkOrderReports,
} from "./applyLlmWorkOrderNarratives.js";
import { buildOtdEvidenceGraph } from "./buildOtdEvidenceGraph.js";
import type { OtdRiskNarrativeEvidence } from "./generateOtdRiskReport.js";
import { cycleComparisonPresentation } from "./otdRiskDiagnosis.js";

function evidence(overrides: Partial<OtdRiskNarrativeEvidence> = {}): OtdRiskNarrativeEvidence {
	return {
		scheduledOperationId: 2043,
		workOrderRef: "WO-8712",
		partNo: "PART-1",
		operationName: "Milling",
		operationNumber: 30,
		machineName: "VMC-14",
		severity: "at risk",
		notStarted: false,
		upstreamBlocked: false,
		hoursShort: 6.5,
		upcomingUnavailabilityHours: 0,
		cycleTimeSource: "observed",
		targetQuantity: 100,
		quantityProduced: 50,
		actualStartTime: "2026-07-23T06:00:00.000Z",
		requiredRate: 10,
		actualRate: 8,
		remainingAvailableHours: 5,
		plannedFinishDate: "2026-07-23T12:00:00.000Z",
		projectedFinishDate: "2026-07-23T18:30:00.000Z",
		remainingQuantity: 50,
		requiredCycleTimeMinutes: 6,
		currentCycleTimeMinutes: 7.5,
		paceGapPercent: 20,
		actualDowntimeMinutes: 90,
		setupDurationMinutes: 60,
		estimatedSetupTimeMinutes: 45,
		setupOverrunHours: 0.25,
		spindleTimeMinutes: 200,
		cuttingTimeMinutes: 180,
		dataQualityIssues: [],
		routing: {
			upstreamOperations: [],
			blockingUpstreamOperations: [],
			downstreamOperations: [
				{
					scheduledOperationId: 2044,
					operationNumber: 40,
					operationName: "Drilling",
					status: "scheduled",
					machineName: "VMC-15",
				},
			],
			openDownstreamOperations: [
				{
					scheduledOperationId: 2044,
					operationNumber: 40,
					operationName: "Drilling",
					status: "scheduled",
					machineName: "VMC-15",
				},
			],
			isEarliestOpenStep: true,
			relationships: [
				{
					fromScheduledOperationId: 2043,
					toScheduledOperationId: 2044,
					basis: "operation number",
					evidenceLevel: "inferred",
					confidence: "moderate",
					mayRunInParallel: false,
					targetHasStarted: false,
					contradictions: [],
					missingRelationships: ["confirmed predecessor relationship"],
				},
			],
			hasConfirmedDependencies: false,
			hasContradictoryScheduleEvidence: false,
			relationshipConfidence: "moderate",
		},
		machineContention: {
			machineId: 14,
			machineName: "VMC-14",
			otherOpenOperations: [],
			overlappingOperations: [
				{
					scheduledOperationId: 2071,
					workOrderRef: "WO-8824",
					partNo: "PART-2",
					operationNumber: 20,
					operationName: "Milling",
					plannedStartDate: "2026-07-23T11:00:00.000Z",
					plannedFinishDate: "2026-07-23T15:00:00.000Z",
					status: "scheduled",
				},
			],
		},
		historicalComparison: {
			sampleSize: 12,
			completedOperationSampleSize: 4,
			currentCycleTimeMinutes: 7.5,
			historicalMedianCycleTimeMinutes: 6,
			cycleDurationDifferencePercent: 25,
			slowerThanHistoricalPercent: 25,
			historicalPercentile25Minutes: 5.5,
			historicalPercentile75Minutes: 6.5,
			historyStartDate: "2026-01-01T00:00:00.000Z",
			historyEndDate: "2026-07-01T00:00:00.000Z",
			lookbackDaysUsed: 180,
			maximumLookbackDays: 180,
			targetSampleSize: 30,
			maximumSampleSize: 50,
			maximumCyclesPerCompletedOperation: 15,
			selectionPolicy:
				"Use the shortest configured lookback reaching 30 cycles and at most 50 recent cycles.",
			comparisonGroup: "same part, operation, machine, and rework status",
			inclusionCriteria: ["same part", "same operation", "same machine"],
			unavailableCriteria: ["material identity"],
			exclusionReasons: [],
			sourceRecords: ["part_events.scheduled_operation_id"],
			confidence: "moderate",
		},
		downtimeSignals: [
			{
				label: "spindle fault",
				lostHours: 1.5,
				eventCount: 3,
				source: "downtime_events",
				captureSource: "manual",
				truthTier: 1,
				truthLabel: "direct manual run evidence",
				proofStrength: "recorded",
				observedOverlapHours: 1.5,
				evidenceLevel: "proven",
				confidence: "high",
				attributionMethod: "direct production-run link",
				candidateRunCount: 1,
				missingRelationships: [],
				sourceRecords: ["downtime_events.id=99"],
			},
		],
		workOrderImpact: {
			workOrderRef: "WO-8712",
			drivingScheduledOperationId: 2043,
			plannedWorkOrderFinishDate: "2026-07-23T20:00:00.000Z",
			projectedWorkOrderFinishDate: "2026-07-24T05:12:00.000Z",
			projectedWorkOrderLateHours: 9.2,
			flaggedOperationCount: 1,
		},
		isEarliestRiskyOpenStep: true,
		rootCauseEvidence: [
			{
				claimType: "downtime",
				claim: "spindle fault added 1.5 lost hours",
				evidenceLevel: "proven",
				confidence: "high",
				supportsCausalConclusion: true,
				provenFacts: ["Downtime event 99 is linked to production run 50."],
				missingRelationships: [],
				calculation: "sum linked downtime duration",
				inputsUsed: [{ label: "lost hours", value: 1.5 }],
				sourceRecords: [
					{
						recordType: "downtime_events",
						recordId: 99,
						relationship: "linked through production_run_id",
					},
				],
				dataQualityIssues: [],
			},
		],
		...overrides,
	};
}

test("builds a dynamic work-order evidence graph with auditable claims", () => {
	const [workOrder] = buildOtdEvidenceGraph([
		evidence(),
		evidence({
			scheduledOperationId: 2044,
			operationNumber: 40,
			operationName: "Drilling",
			machineName: "VMC-15",
			hoursShort: 1,
			paceGapPercent: 5,
			routing: {
				upstreamOperations: [],
				blockingUpstreamOperations: [],
				downstreamOperations: [],
				openDownstreamOperations: [],
				isEarliestOpenStep: false,
				relationships: [],
				hasConfirmedDependencies: false,
				hasContradictoryScheduleEvidence: false,
				relationshipConfidence: "moderate",
			},
			machineContention: null,
			historicalComparison: null,
			downtimeSignals: [],
			rootCauseEvidence: [],
			isEarliestRiskyOpenStep: false,
		}),
	]);
	expect(workOrder).toMatchObject({
		workOrderRef: "WO-8712",
		severity: "at risk",
		drivingScheduledOperationId: 2043,
		projectedWorkOrderLateHours: 9.2,
	});
	expect(workOrder?.candidateClaims.map((claim) => claim.type)).toEqual(
		expect.arrayContaining([
			"work_order_lateness",
			"pace_gap",
			"historical_deviation",
			"routing_exposure",
			"machine_contention",
			"recorded_downtime",
		]),
	);
	expect(workOrder?.deterministicNarrative).toContain("Work order WO-8712");
	expect(workOrder?.deterministicNarrative).toContain("1.5 lost hours");
	expect(workOrder?.deterministicNarrative).toContain("Operation 30 on VMC-14");
	expect(workOrder?.deterministicNarrative).not.toContain("Operation 2043");
	expect(workOrder?.deterministicNarrative).not.toContain("2026-07-24T");
	expect(workOrder?.selectedNarrativeClaims.length).toBeLessThanOrEqual(4);
	expect(workOrder?.selectedNarrativeClaims.map((claim) => claim.type)).toEqual([
		"work_order_lateness",
		"recorded_downtime",
		"routing_exposure",
		"machine_contention",
	]);
	expect(workOrder?.riskDiagnosis).toMatchObject({
		primaryRiskNature: "proven_cause",
		displayLabel: expect.stringContaining("Recorded shop-floor cause"),
	});
	expect(workOrder?.narrativeBrief.whyNow).toContain("Why now:");
	expect(workOrder?.evidencePanels).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ label: "Work order WO-8712", entityType: "work_order" }),
			expect.objectContaining({ label: "Operation 30", entityType: "operation" }),
			expect.objectContaining({ label: "VMC-14", entityType: "machine" }),
			expect.objectContaining({ label: "Part PART-1", entityType: "part" }),
		]),
	);
	const routingPanel = workOrder?.evidencePanels.find(
		(panel) => panel.label === "Operation 40" && panel.entityType === "operation",
	);
	expect(routingPanel).toMatchObject({
		evidenceLevel: "inferred",
		confidence: "moderate",
		unsupportedConclusion: expect.stringContaining("blocked"),
		missingRelationships: expect.arrayContaining(["confirmed predecessor relationship"]),
	});
	expect(routingPanel?.limitationReason).toContain(
		"does not contain a confirmed predecessor relationship",
	);
	const mainConcern = workOrder?.evidencePanels.find((panel) => panel.label === "main concern");
	expect(mainConcern?.currentState).toContain("calculated production hours remain");
	expect(mainConcern?.limitationReason).toContain("predecessor relationships");
	expect(mainConcern?.unsupportedConclusion).toBeUndefined();
	expect(mainConcern?.missingRelationships).toBeUndefined();
	expect(mainConcern?.dataQualityIssues).toBeUndefined();
	expect(
		workOrder?.candidateClaims.filter((claim) => claim.type === "work_order_lateness"),
	).toHaveLength(1);
	expect(workOrder?.evidencePanels[0]).toEqual(
		expect.objectContaining({
			why: expect.any(String),
			calculation: expect.any(String),
			inputsUsed: expect.any(Array),
			sourceRecords: expect.any(Array),
		}),
	);
});

test("turns advanced calculations into auditable, non-causal supervisor claims", () => {
	const [workOrder] = buildOtdEvidenceGraph([
		evidence({
			workOrderImpact: {
				workOrderRef: "WO-8712",
				drivingScheduledOperationId: 2043,
				drivingOperationImpactHours: 4.5,
				plannedWorkOrderFinishDate: "2026-07-23T20:00:00.000Z",
				projectedWorkOrderFinishDate: "2026-07-24T05:12:00.000Z",
				projectedWorkOrderLateHours: 9.2,
				flaggedOperationCount: 1,
				routingBasis: "operation sequence",
				relationshipStrength: "inferred",
				counterfactualContributions: [
					{
						scheduledOperationId: 2043,
						operationNumber: 30,
						currentProjectedFinishDate: "2026-07-24T05:12:00.000Z",
						restoredToPlanFinishDate: "2026-07-24T00:42:00.000Z",
						recoverableDelayHours: 4.5,
						relationshipConfidence: "low",
					},
				],
			},
			factoryRipple: {
				drivingScheduledOperationId: 2043,
				downstreamScheduledOperationIds: [2044],
				downstreamOperationNumbers: [40],
				sameMachineOperationIds: [2071],
				affectedWorkOrderRefs: ["WO-8824"],
				totalExposedOperations: 2,
				relationshipConfidence: "moderate",
			},
			riskAcceleration: {
				previousSnapshotTime: "2026-07-23T08:00:00.000Z",
				currentSnapshotTime: "2026-07-23T10:00:00.000Z",
				previousLateHours: 5.2,
				currentLateHours: 9.2,
				changeHours: 4,
				elapsedHours: 2,
				changePerElapsedHour: 2,
				direction: "worsening",
				confidence: "moderate",
			},
			probabilisticFinish: {
				plannedFinishDate: "2026-07-23T20:00:00.000Z",
				optimisticFinishDate: "2026-07-24T02:00:00.000Z",
				mostLikelyFinishDate: "2026-07-24T04:00:00.000Z",
				pessimisticFinishDate: "2026-07-24T08:00:00.000Z",
				estimatedMissProbabilityPercent: 100,
				method: "driver-cycle triangular approximation",
				confidence: "low",
				limitations: ["Driving-operation variability only."],
			},
			scheduleAssumptionChallenge: {
				plannedCycleTimeMinutes: 4,
				historicalMedianCycleTimeMinutes: 6,
				historicalPercentile25Minutes: 5.5,
				plannedCycleShorterThanMedianPercent: 33.3,
				sampleSize: 12,
				confidence: "moderate",
			},
			rootCauseEvidence: [
				...evidence().rootCauseEvidence,
				{
					claimType: "repeated_micro_loss",
					claim: "4 repeated small gaps account for 20 minutes outside reported machine cycle.",
					evidenceLevel: "proven",
					confidence: "moderate",
					supportsCausalConclusion: false,
					provenFacts: ["Four gaps between 3 and 10 minutes were measured."],
					unsupportedConclusion: "A specific shop-floor condition caused the gaps.",
					limitationReason: "The timing pattern does not identify a physical cause.",
					missingRelationships: ["gap to classified cause"],
					calculation: "Sum qualifying gaps.",
					inputsUsed: [
						{ label: "gap count", value: 4 },
						{ label: "total minutes", value: 20 },
					],
					sourceRecords: [
						{
							recordType: "part_events",
							relationship: "sequential completed-part events",
						},
					],
					dataQualityIssues: [],
				},
			],
		}),
	]);

	expect(workOrder?.candidateClaims.map((claim) => claim.type)).toEqual(
		expect.arrayContaining([
			"counterfactual_delay",
			"factory_ripple",
			"risk_acceleration",
			"probabilistic_finish",
			"schedule_assumption",
			"repeated_micro_loss",
		]),
	);
	expect(
		workOrder?.candidateClaims.find((claim) => claim.type === "counterfactual_delay")?.evidence
			.unsupportedConclusion,
	).toContain("guaranteed");
	expect(
		workOrder?.candidateClaims.find((claim) => claim.type === "factory_ripple")?.evidence
			.unsupportedConclusion,
	).toContain("confirmed blocked");
});

test("explains exact cross-work-order repeats without equating reused route numbers", () => {
	const [workOrder] = buildOtdEvidenceGraph([
		evidence({
			crossWorkOrderPattern: {
				exactProcessPeers: [
					{
						workOrderRef: "WO-8713",
						scheduledOperationId: 3043,
						operationNumber: 30,
						operationName: "Milling",
						machineName: "VMC-14",
						partNo: "PART-1",
						projectedWorkOrderLateHours: 5,
						hoursShort: 5.5,
					},
				],
				sameOperationNumberPeers: [
					{
						workOrderRef: "WO-9900",
						scheduledOperationId: 4043,
						operationNumber: 30,
						operationName: "Turning",
						machineName: "CNCT-01",
						partNo: "PART-9",
					},
				],
			},
		}),
	]);

	const pattern = workOrder?.candidateClaims.find(
		(claim) => claim.type === "cross_work_order_pattern",
	);
	expect(pattern?.label).toContain("WO-8713");
	expect(pattern?.evidence.sourceRecords).toEqual(
		expect.arrayContaining([
			"scheduled_operations.id=2043",
			"scheduled_operations.id=3043",
			"scheduled_operations.id=4043",
		]),
	);
	expect(pattern?.label).toContain("4.2 more hours of projected lateness");
	expect(pattern?.label).toContain("remaining production shortfalls differ by only about 1 hour");
	expect(pattern?.label).toContain("shared operation alone does not explain");
	expect(pattern?.label).toContain(
		"those records describe different parts, processes, or machines",
	);
	expect(workOrder?.selectedNarrativeClaims.map((claim) => claim.type)).not.toContain(
		"cross_work_order_pattern",
	);
	expect(workOrder?.narrativeBrief.relatedWorkOrderRefs).toEqual([]);
	expect(workOrder?.narrativeBrief.portfolioPattern).toBeNull();
});

test("explains why a watch operation has not crossed the at-risk threshold", () => {
	const [workOrder] = buildOtdEvidenceGraph([
		evidence({
			severity: "watch",
			hoursShort: 1.5,
			upcomingUnavailabilityHours: 0,
			notStarted: false,
			upstreamBlocked: false,
			workOrderImpact: {
				workOrderRef: "WO-8712",
				drivingScheduledOperationId: 2043,
				plannedWorkOrderFinishDate: "2026-07-23T20:00:00.000Z",
				projectedWorkOrderFinishDate: "2026-07-23T21:30:00.000Z",
				projectedWorkOrderLateHours: 1.5,
				flaggedOperationCount: 1,
			},
		}),
	]);

	const watch = workOrder?.evidencePanels.find((panel) => panel.label === "Watch");
	expect(watch?.calculation).toContain("hoursShort <= 2");
	expect(watch?.calculation).toContain("It becomes at risk");
	expect(watch?.sourceRecords).toContain("scheduled_operations.id=2043");
});

test("accepts supported work-order prose and rejects invented values", () => {
	const graph = buildOtdEvidenceGraph([evidence()]);
	const accepted = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation: graph[0]?.deterministicNarrative ?? "",
		},
	]);
	expect(accepted.rejected).toEqual([]);
	expect(accepted.llmNarratives).toBe(1);
	expect(accepted.workOrders[0]?.explanationSource).toBe("llm");

	const machineNameAccepted = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation: graph[0]?.deterministicNarrative ?? "",
		},
	]);
	expect(machineNameAccepted.llmNarratives).toBe(1);

	const rawTimestampRejected = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish at 2026-07-24T05:12:00.000Z. Confidence is high.",
		},
	]);
	expect(rawTimestampRejected.rejected[0]?.reason).toContain("raw ISO timestamp");

	const internalIdRejected = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is at risk because Operation 2043 is late. Confidence is high.",
		},
	]);
	expect(internalIdRejected.rejected[0]?.reason).toContain("internal scheduled-operation ID 2043");

	const rejected = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation: "Work order WO-8712 will be 99 hours late.",
		},
	]);
	expect(rejected.llmNarratives).toBe(0);
	expect(rejected.rejected[0]?.reason).toContain("unsupported number 99");
	expect(rejected.workOrders).toEqual(deterministicWorkOrderReports(graph));
});

test("rejects duration terminology, unlabelled estimates, and confirmed wording for inferred routing", () => {
	const observedGraph = buildOtdEvidenceGraph([
		evidence({ rootCauseEvidence: [], downtimeSignals: [] }),
	]);
	const wrongDurationTerm = applyLlmWorkOrderNarratives(observedGraph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish about 9.2 hours late. Operation 30 on VMC-14 has a cycle time that is 25% slower than the historical median.",
		},
	]);
	expect(wrongDurationTerm.rejected[0]?.reason).toContain("longer or shorter");

	const routingGraph = buildOtdEvidenceGraph([evidence({ historicalComparison: null })]);
	const inferredBlocked = applyLlmWorkOrderNarratives(routingGraph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish about 9.2 hours late. Operation 40 is blocked by Operation 30.",
		},
	]);
	expect(inferredBlocked.rejected[0]?.reason).toContain("inferred routing");

	const estimatedGraph = buildOtdEvidenceGraph([
		evidence({
			cycleTimeSource: "estimated",
			currentCycleTimeMinutes: null,
			paceGapPercent: null,
			historicalComparison: null,
			rootCauseEvidence: [],
		}),
	]);
	const unlabelledEstimate = applyLlmWorkOrderNarratives(estimatedGraph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish about 9.2 hours late. Operation 30 needs about 6.5 hours of production.",
		},
	]);
	expect(unlabelledEstimate.rejected[0]?.reason).toContain("labelled estimated");
});

test("does not parse hyphenated machine identifiers as negative numbers", () => {
	const graph = buildOtdEvidenceGraph([evidence()]);
	const result = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation: graph[0]?.deterministicNarrative ?? "",
		},
	]);
	expect(result.llmNarratives).toBe(1);
});

test("allows dynamic paragraph length and rejects retired unknown-cause boilerplate", () => {
	const supportedGraph = buildOtdEvidenceGraph([evidence()]);
	const tooShort = applyLlmWorkOrderNarratives(supportedGraph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish about 9.2 hours late. Operation 30 has linked downtime evidence.",
		},
	]);
	expect(tooShort.rejected[0]?.reason).toContain("three to six");

	const noCauseGraph = buildOtdEvidenceGraph([
		evidence({ rootCauseEvidence: [], downtimeSignals: [] }),
	]);
	expect(noCauseGraph[0]?.deterministicNarrative).not.toContain(
		"The available records do not establish",
	);
	const oldBoilerplate = applyLlmWorkOrderNarratives(noCauseGraph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is expected to finish about 9.2 hours late. Operation 30 is taking 25% longer than comparable completed work. The available records do not establish the shop-floor cause of the measured schedule risk. The measured slowdown has moderate confidence.",
		},
	]);
	expect(oldBoilerplate.rejected[0]?.reason).toContain("retired generic");
});

test("rejects credentials before an LLM narrative reaches the report", () => {
	const graph = buildOtdEvidenceGraph([evidence()]);
	const result = applyLlmWorkOrderNarratives(graph, [
		{
			workOrderRef: "WO-8712",
			explanation:
				"Work order WO-8712 is at risk. OPENROUTER_API_KEY=sk-or-example-secret. Operation 30 remains the main concern.",
		},
	]);
	expect(result.fallbackNarratives).toBe(1);
	expect(result.rejected[0]?.reason).toContain("credential");
});

test("distinguishes measured execution from an execution-visibility risk", () => {
	const [measured] = buildOtdEvidenceGraph([
		evidence({ rootCauseEvidence: [], downtimeSignals: [] }),
	]);
	const [visibility] = buildOtdEvidenceGraph([
		evidence({
			workOrderRef: "WO-VISIBILITY",
			cycleTimeSource: "estimated",
			actualStartTime: null,
			quantityProduced: 0,
			currentCycleTimeMinutes: null,
			actualRate: null,
			paceGapPercent: null,
			historicalComparison: null,
			rootCauseEvidence: [],
			downtimeSignals: [],
		}),
	]);
	expect(measured?.riskDiagnosis.primaryRiskNature).toBe("measured_execution");
	expect(measured?.riskDiagnosis.finding.finding).toContain(
		"longer than comparable completed work",
	);
	expect(visibility?.riskDiagnosis.primaryRiskNature).toBe("execution_visibility");
	expect(visibility?.riskDiagnosis.finding.finding).toContain(
		"has no measured production cycle recorded yet",
	);
	expect(visibility?.narrativeBrief.rootCauseStatus.visibleInParagraph).toBe(false);
	expect(measured?.deterministicNarrative).not.toBe(visibility?.deterministicNarrative);
});

test("precomputes an auditable supervisor-friendly historical comparison", () => {
	expect(cycleComparisonPresentation(109.42, 6.45, 3.08)).toEqual({
		exactLabel: "109.4% longer than comparable completed work",
		supervisorLabel: "more than twice the normal cycle time",
		ratio: 2.0942,
		calculation: "6.45 / 3.08 = 2.0942 times the historical median cycle time",
	});
});

test("promotes measured part-to-part loss without inventing its physical cause", () => {
	const [workOrder] = buildOtdEvidenceGraph([
		evidence({
			historicalComparison: null,
			rootCauseEvidence: [
				{
					claimType: "cycle_elapsed_gap",
					claim: "40% of measured part-to-part elapsed time is outside the machine-reported cycle.",
					evidenceLevel: "proven",
					confidence: "moderate",
					supportsCausalConclusion: false,
					provenFacts: [
						"The median machine cycle is 6 minutes.",
						"The median elapsed time is 10 minutes.",
					],
					unsupportedConclusion: "A specific shop-floor condition caused the elapsed gap.",
					limitationReason: "The gap shows when time was lost but no causal event identifies why.",
					missingRelationships: ["elapsed gap to classified causal event"],
					calculation: "sum(elapsed - cycle) / sum(elapsed) × 100",
					inputsUsed: [{ label: "cycle pairs", value: 8 }],
					sourceRecords: [
						{
							recordType: "part_events",
							relationship: "direct operation and production-run link",
						},
					],
					dataQualityIssues: [],
				},
			],
		}),
	]);
	expect(workOrder?.riskDiagnosis.primaryRiskNature).toBe("measured_execution");
	expect(workOrder?.riskDiagnosis.finding.finding).toContain(
		"40% of measured part-to-part elapsed time",
	);
	expect(workOrder?.riskDiagnosis.finding.finding).not.toContain("..");
	expect(workOrder?.narrativeBrief.rootCauseStatus.status).toBe("not_established");
});
