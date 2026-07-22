import { getDb } from "../db/client.js";
import {
	classifyCyclesAndBurdenFromEvidence,
	type BurdenPartEvent,
	type CycleBurdenClassification,
} from "./classifyCycleBurden.js";
import {
	computeHistoricalBaselineFromEvidence,
	type HistoricalBaselineResult,
	type HistoricalRunEvidence,
} from "./computeHistoricalBaseline.js";
import {
	reconstructCycleBoundariesFromEvidence,
	createQuantityMismatchIssues,
	type CycleMetricSample,
	type CyclePartEvent,
	type ReconstructedCycleBoundary,
} from "./reconstructCycleBoundaries.js";
import { createDataQualityIssue, type DataQualityIssue } from "./cycleDataQualityIssues.js";
import { overlapMinutes, toIso } from "./evidenceUtils.js";

export type CycleQualityRun = {
	productionRunId: number;
	startedAt: string;
	endedAt: string | null;
	quantityProduced: number;
	partNo: string;
	operationNumber: number;
	operationName: string;
	targetQuantity: number;
	plannedCycleDurationSeconds: number | null;
	machineId: number | null;
	machineName: string | null;
	organizationSlug: string;
};

export type CycleQualityEvidence = {
	run: CycleQualityRun;
	partEvents: CyclePartEvent[];
	metrics: CycleMetricSample[];
	 downtimeEvents: DowntimeEventEvidence[];
	overlappingRuns: OverlappingRunEvidence[];
	timeLogs: TimeLogEvidence[];
	unlinkedPartEvents: UnlinkedPartEventEvidence[];
};

export type CycleQualityRunResult = {
	run: CycleQualityRun;
	evidence: CycleQualityEvidence;
	boundaries: {
		cycles: ReconstructedCycleBoundary[];
		runIssues: DataQualityIssue[];
	};
	classification: CycleBurdenClassification;
	runIssues: DataQualityIssue[];
};

export type CycleQualityPipelineResult = {
	target: CycleQualityRunResult;
	history: CycleQualityRunResult[];
	baseline: HistoricalBaselineResult;
};

type DowntimeEventEvidence = {
	id: number;
	startTime: string;
	endTime: string | null;
	machineId: number;
};

type OverlappingRunEvidence = {
	productionRunId: number;
	startTime: string;
	endTime: string | null;
	machineId: number;
};

type TimeLogEvidence = {
	id: number;
	durationMinutes: number;
	spindleTimeMinutes: number;
	quantityInSession: number;
};

type UnlinkedPartEventEvidence = {
	sampleTime: string;
	machineId: string;
	partCount: number;
	scheduledOperationId: number | null;
	productionRunId: number | null;
};

type RunRow = {
	id: number | string;
	actual_start_time: Date | string;
	actual_end_time: Date | string | null;
	quantity_produced: number | string;
	part_no: string;
	operation_number: number | string;
	operation_name: string;
	target_quantity: number | string;
	estimated_cycle_time_minutes: number | string | null;
	assigned_machine_id: number | string | null;
	machine_name: string | null;
	organization_slug: string;
};

function runFromRow(row: RunRow): CycleQualityRun {
	return {
		productionRunId: Number(row.id),
		startedAt: toIso(row.actual_start_time) ?? "",
		endedAt: toIso(row.actual_end_time),
		quantityProduced: Number(row.quantity_produced),
		partNo: row.part_no,
		operationNumber: Number(row.operation_number),
		operationName: row.operation_name,
		targetQuantity: Number(row.target_quantity),
		plannedCycleDurationSeconds:
			row.estimated_cycle_time_minutes == null
				? null
				: Number(row.estimated_cycle_time_minutes) * 60,
		machineId: row.assigned_machine_id == null ? null : Number(row.assigned_machine_id),
		machineName: row.machine_name,
		organizationSlug: row.organization_slug,
	};
}

function inRunWindow(event: DowntimeEventEvidence, run: CycleQualityRun): boolean {
	const runEnd = run.endedAt ?? new Date().toISOString();
	return event.startTime < runEnd && (event.endTime ?? new Date().toISOString()) > run.startedAt;
}

function overlappingRunsForEvent(
	event: DowntimeEventEvidence,
	runs: OverlappingRunEvidence[],
): OverlappingRunEvidence[] {
	const eventEnd = event.endTime ?? new Date().toISOString();
	return runs.filter(
		(run) =>
			run.machineId === event.machineId &&
			run.startTime < eventEnd &&
			(run.endTime ?? new Date().toISOString()) > event.startTime,
	);
}

function downtimeIssuesForRun(
	run: CycleQualityRun,
	events: DowntimeEventEvidence[],
	overlappingRuns: OverlappingRunEvidence[],
): DataQualityIssue[] {
	if (run.machineId == null) return [];
	const runEnd = run.endedAt ?? new Date().toISOString();
	const issues: DataQualityIssue[] = [];
	for (const event of events) {
		if (event.machineId !== run.machineId || !inRunWindow(event, run)) continue;
		const candidates = overlappingRunsForEvent(event, overlappingRuns);
		if (candidates.length === 1) {
			issues.push(
				createDataQualityIssue("downtime_missing_run_link", {
					downtimeEventId: event.id,
					machineId: run.machineId,
					inferredProductionRunId: run.productionRunId,
					overlapMinutes: overlapMinutes(event.startTime, event.endTime ?? runEnd, run.startedAt, runEnd),
				}),
			);
		} else if (candidates.length > 1) {
			issues.push(
				createDataQualityIssue("downtime_ambiguous_run_link", {
					downtimeEventId: event.id,
					machineId: run.machineId,
					candidates: candidates.map((candidate) => ({
						productionRunId: candidate.productionRunId,
						overlapMinutes: overlapMinutes(
							event.startTime,
							event.endTime ?? new Date().toISOString(),
							candidate.startTime,
							candidate.endTime ?? new Date().toISOString(),
						),
					})),
				}),
			);
		}
	}
	return issues;
}

function evaluateRun(
	run: CycleQualityRun,
	partEvents: CyclePartEvent[],
	metrics: CycleMetricSample[],
	downtimeEvents: DowntimeEventEvidence[],
	overlappingRuns: OverlappingRunEvidence[],
	timeLogs: TimeLogEvidence[],
	unlinkedPartEvents: UnlinkedPartEventEvidence[],
	historicalBaselineDurationSeconds: number | null = null,
): CycleQualityRunResult {
	const evidence: CycleQualityEvidence = {
		run,
		partEvents,
		metrics,
		downtimeEvents,
		overlappingRuns,
		timeLogs,
		unlinkedPartEvents,
	};
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: run.productionRunId,
		runStart: run.startedAt,
		plannedCycleDurationSeconds: run.plannedCycleDurationSeconds,
		partEvents,
		metrics,
		strictDataQuality: true,
	});
	const boundaryRunIssues = createQuantityMismatchIssues(
		run.productionRunId,
		run.quantityProduced,
		partEvents.filter((event) => event.classification.trim().toUpperCase() === "STANDARD").length,
	);
	const classification = classifyCyclesAndBurdenFromEvidence({
		productionRunId: run.productionRunId,
		runStart: run.startedAt,
		runEnd: run.endedAt ?? new Date().toISOString(),
		plannedCycleDurationSeconds: run.plannedCycleDurationSeconds,
		reconstructedCycles: cycles,
		partEvents: partEvents as BurdenPartEvent[],
		historicalBaselineDurationSeconds,
	});
	const runIssues = [
		...createQuantityMismatchIssues(
			run.productionRunId,
			run.quantityProduced,
			classification.acceptedStandardCycles.length,
		),
		...quantityQualityIssues(
			run,
			partEvents.filter((event) => event.classification.trim().toUpperCase() === "STANDARD").length,
		),
		...severeQuantityMismatchIssue(run, classification.acceptedStandardCycles.length),
		...timeLogs.flatMap((timeLog) => {
			const issues: DataQualityIssue[] = [];
			if (timeLog.quantityInSession > 0 && partEvents.filter((event) => event.classification.trim().toUpperCase() === "STANDARD").length === 0) {
				issues.push(
					createDataQualityIssue("manual_output_without_cycle_evidence", {
						productionRunId: run.productionRunId,
						timeLogId: timeLog.id,
						quantityInSession: timeLog.quantityInSession,
						partEventCount: partEvents.length,
					}),
				);
			}
			if (timeLog.durationMinutes === timeLog.spindleTimeMinutes && timeLog.durationMinutes > 0) {
				issues.push(
					createDataQualityIssue("duration_equals_spindle_time_logging_artifact", {
						productionRunId: run.productionRunId,
						timeLogId: timeLog.id,
						durationMinutes: timeLog.durationMinutes,
						spindleTimeMinutes: timeLog.spindleTimeMinutes,
					}),
				);
			}
			return issues;
		}),
		...unlinkedPartEvents.flatMap((event) => [
			...(event.productionRunId == null
				? [
						createDataQualityIssue("part_events_missing_run_link", {
							partEventSampleTime: event.sampleTime,
							machineId: event.machineId,
							partCount: event.partCount,
							scheduledOperationId: event.scheduledOperationId,
						}),
					]
				: []),
			...(event.scheduledOperationId == null
				? [
						createDataQualityIssue("part_events_missing_scheduled_operation_link", {
							partEventSampleTime: event.sampleTime,
							machineId: event.machineId,
							partCount: event.partCount,
							productionRunId: event.productionRunId,
						}),
					]
				: []),
		]),
		...downtimeIssuesForRun(run, downtimeEvents, overlappingRuns),
	];
	return {
		run,
		evidence,
		boundaries: {
			cycles,
			runIssues: boundaryRunIssues,
		},
		classification,
		runIssues,
	};
}

function historyEvidence(result: CycleQualityRunResult): HistoricalRunEvidence {
	return {
		productionRunId: result.run.productionRunId,
		startedAt: result.run.startedAt,
		acceptedStandardCycles: result.classification.acceptedStandardCycles,
		runIssues: result.runIssues,
		invalidCycleCount: result.classification.invalidCycles.length,
		unclassifiedShortCycleCount: result.classification.unclassifiedShortCycleBurden.events.length,
	};
}

function quantityQualityIssues(run: CycleQualityRun, standardCycleCount: number): DataQualityIssue[] {
	if (run.quantityProduced <= 0 || standardCycleCount > 0) return [];
	return [
		createDataQualityIssue("no_linked_standard_cycles_for_positive_output", {
			productionRunId: run.productionRunId,
			quantityProduced: run.quantityProduced,
			linkedStandardCycleCount: 0,
		}),
	];
}

function severeQuantityMismatchIssue(run: CycleQualityRun, standardCycleCount: number): DataQualityIssue[] {
	if (run.quantityProduced === standardCycleCount || run.quantityProduced <= 0) return [];
	const difference = run.quantityProduced - standardCycleCount;
	const mismatchRatio = Math.abs(difference) / Math.max(Math.abs(run.quantityProduced), 1);
	if (mismatchRatio < 0.5) return [];
	return [
		createDataQualityIssue("severe_quantity_cycle_mismatch", {
			productionRunId: run.productionRunId,
			quantityProduced: run.quantityProduced,
			standardCycleCount,
			difference,
			mismatchRatio,
		}),
	];
}

function possibleMultiPartCycleIssue(
	target: CycleQualityRunResult,
	history: CycleQualityRunResult[],
): DataQualityIssue[] {
	const comparable = [target, ...history]
		.map((result) => {
			const standardCount = result.evidence.partEvents.filter(
				(event) => event.classification.trim().toUpperCase() === "STANDARD",
			).length;
			return {
				result,
				standardCount,
				ratio: standardCount > 0 ? result.run.quantityProduced / standardCount : null,
			};
		})
		.filter((item) => item.ratio != null && item.ratio > 1);
	if (comparable.length < 3) return [];
	const ratios = comparable.map((item) => item.ratio as number);
	const minimum = Math.min(...ratios);
	const maximum = Math.max(...ratios);
	if (maximum - minimum > 0.05 || Math.abs(minimum - 1) < 0.05) return [];
	const first = comparable[0];
	return [
		createDataQualityIssue("possible_multi_part_cycle_needs_confirmation", {
			partNo: target.run.partNo,
			operationNumber: target.run.operationNumber,
			comparableRunCount: comparable.length,
			quantityProduced: first?.result.run.quantityProduced ?? 0,
			standardCycleCount: first?.standardCount ?? 0,
			observedPartsPerCycle: Number(((first?.ratio ?? 0)).toFixed(4)),
		}),
	];
}

export async function buildCycleQualityPipeline(input: {
	organizationId: number;
	productionRunId: number;
	historyLimit?: number;
}): Promise<CycleQualityPipelineResult | null> {
	const db = getDb();
	const [targetRow] = (await db`
		SELECT pr.id, pr.actual_start_time, pr.actual_end_time, pr.quantity_produced,
			so.part_no, so.operation_number, so.operation_name, so.target_quantity,
			so.estimated_cycle_time_minutes, so.assigned_machine_id,
			m.name AS machine_name, o.slug AS organization_slug
		FROM production_runs pr
		JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
		JOIN organizations o ON o.id = pr.organization_id
		LEFT JOIN machines m ON m.id = so.assigned_machine_id AND m.organization_id = so.organization_id
		WHERE pr.organization_id = ${input.organizationId} AND pr.id = ${input.productionRunId}
		LIMIT 1
	`) as unknown as RunRow[];
	if (!targetRow) return null;
	const target = runFromRow(targetRow);
	const historyLimit = Math.max(1, Math.min(input.historyLimit ?? 10, 50));
	const priorRows = (await db`
		SELECT pr.id, pr.actual_start_time, pr.actual_end_time, pr.quantity_produced,
			so.part_no, so.operation_number, so.operation_name, so.target_quantity,
			so.estimated_cycle_time_minutes, so.assigned_machine_id,
			m.name AS machine_name, o.slug AS organization_slug
		FROM production_runs pr
		JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
		JOIN organizations o ON o.id = pr.organization_id
		LEFT JOIN machines m ON m.id = so.assigned_machine_id AND m.organization_id = so.organization_id
		WHERE pr.organization_id = ${input.organizationId}
			AND so.part_no = ${target.partNo}
			AND so.operation_number = ${target.operationNumber}
			AND pr.id <> ${target.productionRunId}
			AND pr.actual_start_time < ${target.startedAt}
			AND pr.actual_end_time IS NOT NULL
			AND pr.status = 'completed'
		ORDER BY pr.actual_start_time DESC, pr.id DESC
		LIMIT ${historyLimit}
	`) as unknown as RunRow[];
	const runs = [target, ...priorRows.map(runFromRow)];
	const runIds = runs.map((run) => run.productionRunId);
	const partRows = (await db`
		SELECT production_run_id, sample_time, part_count, cycle_time, classification
		FROM part_events
		WHERE organization_id = ${target.organizationSlug}
			AND production_run_id IN ${db(runIds)}
		ORDER BY production_run_id, sample_time, part_count
	`) as any[];
	const partEventsByRun = new Map<number, CyclePartEvent[]>();
	for (const row of partRows) {
		const events = partEventsByRun.get(Number(row.production_run_id)) ?? [];
		events.push({
			sampleTime: toIso(row.sample_time) ?? "",
			partCount: Number(row.part_count),
			cycleTimeSeconds: row.cycle_time == null ? null : Number(row.cycle_time),
			classification: row.classification,
		});
		partEventsByRun.set(Number(row.production_run_id), events);
	}
	const timeLogRows = (await db`
		SELECT id, production_run_id, duration_minutes, spindle_time_minutes, quantity_in_session
		FROM production_time_logs
		WHERE organization_id = ${input.organizationId}
			AND production_run_id IN ${db(runIds)}
	`) as any[];
	const timeLogsByRun = new Map<number, TimeLogEvidence[]>();
	for (const row of timeLogRows) {
		const logs = timeLogsByRun.get(Number(row.production_run_id)) ?? [];
		logs.push({
			id: Number(row.id),
			durationMinutes: Number(row.duration_minutes ?? 0),
			spindleTimeMinutes: Number(row.spindle_time_minutes ?? 0),
			quantityInSession: Number(row.quantity_in_session ?? 0),
		});
		timeLogsByRun.set(Number(row.production_run_id), logs);
	}
	const unlinkedPartRows = (await db`
		SELECT sample_time, machine_id, part_count, scheduled_operation_id, production_run_id
		FROM part_events
		WHERE organization_id = ${target.organizationSlug}
			AND part_no = ${target.partNo}
			AND operation_number = ${target.operationNumber}
			AND sample_time >= ${runs.map((run) => run.startedAt).sort()[0]}
			AND sample_time <= ${runs.map((run) => run.endedAt ?? new Date().toISOString()).sort().at(-1)}
			AND (production_run_id IS NULL OR scheduled_operation_id IS NULL)
	`) as any[];
	const unlinkedPartEvents = unlinkedPartRows.map((row) => ({
		sampleTime: toIso(row.sample_time) ?? "",
		machineId: String(row.machine_id),
		partCount: Number(row.part_count),
		scheduledOperationId: row.scheduled_operation_id == null ? null : Number(row.scheduled_operation_id),
		productionRunId: row.production_run_id == null ? null : Number(row.production_run_id),
	}));
	const machineKeys = [...new Set(runs.map((run) => run.machineName).filter((name): name is string => name != null))];
	const minStart = runs.map((run) => run.startedAt).sort()[0];
	const maxEnd = runs.map((run) => run.endedAt ?? new Date().toISOString()).sort().at(-1);
	const metricRows = machineKeys.length === 0 ? [] : ((await db`
		SELECT sample_time, metric_name, metric_value, status, machine_id
		FROM metrics
		WHERE organization_id = ${target.organizationSlug}
			AND machine_id IN ${db(machineKeys)}
			AND sample_time >= ${minStart}
			AND sample_time <= ${maxEnd}
			AND LOWER(REPLACE(REPLACE(metric_name, ' ', '_'), '-', '_')) IN (
				'spindle_state', 'cutting_time', 'execution_state', 'running_state',
				'machine_state', 'availability'
			)
		ORDER BY machine_id, sample_time, metric_name
	`) as any[]);
	const metricsByRun = new Map<number, CycleMetricSample[]>();
	for (const run of runs) {
		const runEnd = run.endedAt ?? new Date().toISOString();
		metricsByRun.set(
			run.productionRunId,
			metricRows
				.map((row) => ({ ...row, normalizedSampleTime: toIso(row.sample_time) ?? "" }))
				.filter((row) => row.machine_id === run.machineName && row.normalizedSampleTime >= run.startedAt && row.normalizedSampleTime <= runEnd)
				.map((row) => ({
					sampleTime: row.normalizedSampleTime,
					metricName: row.metric_name,
					metricValue: row.metric_value == null ? null : Number(row.metric_value),
					status: row.status,
				})),
		);
	}
	const machineIds = [...new Set(runs.map((run) => run.machineId).filter((id): id is number => id != null))];
	const downtimeRows = machineIds.length === 0 ? [] : ((await db`
		SELECT id, start_time, end_time, machine_id
		FROM downtime_events
		WHERE organization_id = ${input.organizationId}
			AND machine_id IN ${db(machineIds)}
			AND production_run_id IS NULL
			AND start_time < ${maxEnd}
			AND COALESCE(end_time, NOW()) > ${minStart}
	`) as any[]);
	const downtimeEvents = downtimeRows.map((row) => ({
		id: Number(row.id),
		startTime: toIso(row.start_time) ?? "",
		endTime: toIso(row.end_time),
		machineId: Number(row.machine_id),
	}));
	const overlapRows = machineIds.length === 0 ? [] : ((await db`
		SELECT pr.id, pr.actual_start_time, pr.actual_end_time, so.assigned_machine_id
		FROM production_runs pr
		JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
		WHERE pr.organization_id = ${input.organizationId}
			AND so.assigned_machine_id IN ${db(machineIds)}
			AND pr.actual_start_time < ${maxEnd}
			AND COALESCE(pr.actual_end_time, NOW()) > ${minStart}
	`) as any[]);
	const overlappingRuns = overlapRows.map((row) => ({
		productionRunId: Number(row.id),
		startTime: toIso(row.actual_start_time) ?? "",
		endTime: toIso(row.actual_end_time),
		machineId: Number(row.assigned_machine_id),
	}));
	const evidenceForRun = (run: CycleQualityRun) => ({
		timeLogs: timeLogsByRun.get(run.productionRunId) ?? [],
		unlinkedPartEvents: unlinkedPartEvents.filter((event) =>
			event.sampleTime >= run.startedAt &&
			event.sampleTime <= (run.endedAt ?? new Date().toISOString()) &&
			(run.machineName == null || event.machineId === run.machineName),
		),
	});
	const preliminaryEvaluated = runs.map((run) =>
		evaluateRun(
			run,
			partEventsByRun.get(run.productionRunId) ?? [],
			metricsByRun.get(run.productionRunId) ?? [],
			downtimeEvents,
			overlappingRuns,
			evidenceForRun(run).timeLogs,
			evidenceForRun(run).unlinkedPartEvents,
		),
	);
	const preliminaryHistory = preliminaryEvaluated.slice(1);
	const preliminaryBaseline = computeHistoricalBaselineFromEvidence(
		target.partNo,
		target.operationNumber,
		preliminaryHistory.map(historyEvidence),
	);
	const evaluated = runs.map((run) =>
		evaluateRun(
			run,
			partEventsByRun.get(run.productionRunId) ?? [],
			metricsByRun.get(run.productionRunId) ?? [],
			downtimeEvents,
			overlappingRuns,
			evidenceForRun(run).timeLogs,
			evidenceForRun(run).unlinkedPartEvents,
			preliminaryBaseline.historicalMedianCycleDurationSeconds,
		),
	);
	const targetResult = evaluated[0] as CycleQualityRunResult;
	const history = evaluated.slice(1);
	targetResult.runIssues.push(...possibleMultiPartCycleIssue(targetResult, history));
	return {
		target: targetResult,
		history,
		baseline: computeHistoricalBaselineFromEvidence(
			target.partNo,
			target.operationNumber,
			history.map(historyEvidence),
		),
	};
}
