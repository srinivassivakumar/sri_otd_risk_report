import { getDb } from "../db/client.js";
import { buildCycleQualityPipeline } from "../tools/cycleQualityPipeline.js";

type TargetRunRow = { id: number | string };

function numberArg(name: string): number | null {
	const prefix = `--${name}=`;
	const raw = process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
	if (!raw) return null;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed)) throw new Error(`Invalid --${name}: ${raw}`);
	return parsed;
}

function issueCounts(issues: { code: string }[]): Record<string, number> {
	return issues.reduce<Record<string, number>>((counts, issue) => {
		counts[issue.code] = (counts[issue.code] ?? 0) + 1;
		return counts;
	}, {});
}

const organizationId = numberArg("organization-id") ?? 3;
const productionRunId = numberArg("production-run-id");
const historyLimit = numberArg("history-limit") ?? 10;

const db = getDb();

const [targetRun] = (productionRunId == null
	? ((await db`
			SELECT
				pr.id,
				pr.actual_start_time,
				pr.actual_end_time,
				pr.quantity_produced,
				so.part_no,
				so.operation_number,
				so.operation_name,
				so.target_quantity,
				m.name AS machine_name,
				o.slug AS organization_slug
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			JOIN organizations o ON o.id = pr.organization_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE pr.organization_id = ${organizationId}
				AND pr.status = 'completed'
				AND pr.actual_end_time IS NOT NULL
			ORDER BY pr.actual_end_time DESC, pr.id DESC
			LIMIT 1
		`) as unknown as TargetRunRow[])
	: ((await db`
			SELECT
				pr.id,
				pr.actual_start_time,
				pr.actual_end_time,
				pr.quantity_produced,
				so.part_no,
				so.operation_number,
				so.operation_name,
				so.target_quantity,
				m.name AS machine_name,
				o.slug AS organization_slug
			FROM production_runs pr
			JOIN scheduled_operations so ON so.id = pr.scheduled_operation_id
			JOIN organizations o ON o.id = pr.organization_id
			LEFT JOIN machines m
				ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE pr.organization_id = ${organizationId}
				AND pr.id = ${productionRunId}
			LIMIT 1
		`) as unknown as { id: number | string }[]));

if (!targetRun) {
	console.log(JSON.stringify({ organizationId, productionRunId, error: "Production run not found" }));
	await db.end();
	process.exit(1);
}

const runId = Number(targetRun.id);
const pipeline = await buildCycleQualityPipeline({
	organizationId,
	productionRunId: runId,
	historyLimit,
});
if (!pipeline) {
	console.log(JSON.stringify({ organizationId, productionRunId: runId, error: "Production run not found" }));
	await db.end();
	process.exit(1);
}
const target = pipeline.target.run;
const boundaries = pipeline.target.boundaries;
const burden = { classification: pipeline.target.classification, runIssues: pipeline.target.runIssues };
const baseline = pipeline.baseline;

const acceptedBoundaryCount = boundaries.cycles.filter((cycle) => cycle.accepted).length;
const fallbackBoundaryCount = boundaries.cycles.filter((cycle) => cycle.fallbackSource != null).length;
const rejectedBoundaryCount = boundaries.cycles.length - acceptedBoundaryCount;
const previewCycles = boundaries.cycles.slice(0, 12).map((cycle) => ({
	cycleIndex: cycle.cycleIndex,
	partCount: cycle.partCount,
	searchBoundary: cycle.searchBoundary,
	searchBoundarySource: cycle.searchBoundarySource,
	cycleStart: cycle.cycleStart,
	cycleEnd: cycle.cycleEnd,
	durationSeconds: cycle.inferredCycleDurationSeconds,
	inferenceSource: cycle.inferenceSource,
	fallbackSource: cycle.fallbackSource,
	accepted: cycle.accepted,
	issueCodes: cycle.issues.map((issue) => issue.code),
}));

const output = {
	target: {
		organizationId,
		organizationSlug: target.organizationSlug,
		productionRunId: runId,
		partNo: target.partNo,
		operationNumber: target.operationNumber,
		operationName: target.operationName,
		targetQuantity: target.targetQuantity,
		quantityProduced: target.quantityProduced,
		machineName: target.machineName,
		startedAt: target.startedAt,
		endedAt: target.endedAt,
	},
	stage1IssueModel: {
		boundaryRunIssueCounts: issueCounts(boundaries.runIssues),
		burdenRunIssueCounts: issueCounts(burden.runIssues),
		baselineIssueCounts: issueCounts(baseline.issues),
		allIssueCounts: issueCounts([
			...boundaries.runIssues,
			...burden.runIssues,
			...baseline.issues,
		]),
	},
	stage2CycleBoundaries: {
		totalStandardPartEvents: boundaries.cycles.length,
		acceptedBoundaryCount,
		rejectedBoundaryCount,
		spindleInferredCount: boundaries.cycles.filter(
			(cycle) => cycle.inferenceSource === "spindle_state",
		).length,
		fallbackBoundaryCount,
		cycleIssueCounts: issueCounts(boundaries.cycles.flatMap((cycle) => cycle.issues)),
		previewCycles,
	},
	stage3CycleBurdenClassification: {
		summary: burden.classification.summary,
		acceptedStandardSample: burden.classification.acceptedStandardCycles.slice(0, 12),
		invalidCycleIssueCounts: issueCounts(
			burden.classification.invalidCycles.flatMap((cycle) => cycle.issues),
		),
		unclassifiedShortCycleCount:
			burden.classification.unclassifiedShortCycleBurden.events.length,
	},
	stage4HistoricalBaselineAndConfidence: {
		candidatePriorRunCount: pipeline.history.length,
		usableHistoryRunCount: baseline.usableHistoryRunCount,
		usableStandardCycleCount: baseline.usableStandardCycleCount,
		historicalMedianCycleDurationSeconds: baseline.historicalMedianCycleDurationSeconds,
		variation: baseline.variation,
		confidenceScore: baseline.confidenceScore,
		confidenceLabel: baseline.confidenceLabel,
		confidenceFactors: baseline.confidenceFactors,
		issueCounts: issueCounts(baseline.issues),
		runs: baseline.runs,
	},
};

console.log(JSON.stringify(output, null, 2));
await db.end();
