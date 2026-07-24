import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { type DbClient, getDb } from "../db/client.js";
import { assertRelationshipEvidence, type RelationshipEvidence } from "./relationshipEvidence.js";

const MAX_CYCLE_PAIRS = 50;
const MAX_VALID_ELAPSED_MINUTES = 8 * 60;

export interface ExecutionSchemaCapabilities {
	downtimeSource: boolean;
	directPartEventOperationLink: boolean;
	partEventClassificationReason: boolean;
	productionPauseReason: boolean;
	plannerLineage: boolean;
}

export interface CycleFlowEvidence {
	sampleSize: number;
	machineCycleMedianMinutes: number | null;
	elapsedPartToPartMedianMinutes: number | null;
	unexplainedGapMedianMinutes: number | null;
	unexplainedGapSharePercent: number | null;
	repeatedMicroLossCount: number;
	repeatedMicroLossMinutes: number;
	repeatedMicroLossMedianMinutes: number | null;
	interpretation:
		| "cycle_and_elapsed_aligned"
		| "loss_outside_reported_cycle"
		| "insufficient_evidence";
	confidence: "none" | "moderate" | "high";
	sourceRecords: string[];
}

export interface TelemetryProvenanceEvidence {
	totalSamples: number;
	directOperationLinkedSamples: number;
	directRunLinkedSamples: number;
	boundaryValidatedSamples: number;
	runOperationMismatchSamples: number;
	cachedIdentityMismatchSamples: number;
	outsideRunBoundarySamples: number;
	directLinkRatePercent: number | null;
	confidence: "none" | "low" | "moderate" | "high";
	issues: string[];
	sourceRecords: string[];
}

export interface PauseReasonEvidence {
	productionRunId: number;
	reason: string;
	runStatus: string;
}

export interface PlannerLineageEvidence {
	plannerRunId: number;
	status: string;
	feasible: boolean | null;
	warningCount: number;
	manualEditCount: number;
	plannedOperationId: number;
	isModified: boolean;
}

export interface FlowFragmentationEvidence {
	machineCount: number;
	peerOperationCount: number;
	interleavingOperationCount: number;
	machineNames: string[];
	peerScheduledOperationIds: number[];
}

export interface OperationExecutionEvidence {
	schemaCapabilities: ExecutionSchemaCapabilities;
	cycleFlow: CycleFlowEvidence;
	telemetryProvenance: TelemetryProvenanceEvidence;
	pauseReasons: PauseReasonEvidence[];
	plannerLineage: PlannerLineageEvidence | null;
	flowFragmentation: FlowFragmentationEvidence | null;
	relationshipEvidence: RelationshipEvidence[];
}

interface CyclePairRow {
	organization_id?: number | null;
	machine_id?: number | null;
	sample_time: string | Date;
	previous_sample_time: string | Date;
	cycle_time: number | string;
	part_count: number | string;
	previous_part_count: number | string;
	production_run_id: number | null;
}

interface ProvenanceRow {
	total_samples: number | string;
	direct_operation_linked_samples: number | string;
	direct_run_linked_samples: number | string;
	boundary_validated_samples: number | string;
	run_operation_mismatch_samples: number | string;
	cached_identity_mismatch_samples: number | string;
	outside_run_boundary_samples: number | string;
}

function round(value: number, digits = 2): number {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
}

function percentile(values: number[], proportion: number): number | null {
	if (values.length === 0) return null;
	const sorted = values.toSorted((a, b) => a - b);
	const position = (sorted.length - 1) * proportion;
	const lower = Math.floor(position);
	const upper = Math.ceil(position);
	const low = sorted[lower] ?? sorted[0] ?? 0;
	const high = sorted[upper] ?? sorted.at(-1) ?? low;
	return low + (high - low) * (position - lower);
}

export function summarizeCycleFlow(rows: CyclePairRow[]): CycleFlowEvidence {
	const samples = rows.flatMap((row) => {
		const current = new Date(row.sample_time).getTime();
		const previous = new Date(row.previous_sample_time).getTime();
		const elapsedMinutes = (current - previous) / 60_000;
		const machineCycleMinutes = Number(row.cycle_time) / 60;
		const sequentialCounter = Number(row.part_count) - Number(row.previous_part_count) === 1;
		if (
			!Number.isFinite(elapsedMinutes) ||
			!Number.isFinite(machineCycleMinutes) ||
			elapsedMinutes <= 0 ||
			elapsedMinutes > MAX_VALID_ELAPSED_MINUTES ||
			machineCycleMinutes <= 0 ||
			machineCycleMinutes > MAX_VALID_ELAPSED_MINUTES ||
			!sequentialCounter
		) {
			return [];
		}
		return [
			{
				elapsedMinutes,
				machineCycleMinutes,
				unexplainedGapMinutes: Math.max(0, elapsedMinutes - machineCycleMinutes),
			},
		];
	});
	const cycleMinutes = samples.map((sample) => sample.machineCycleMinutes);
	const elapsedMinutes = samples.map((sample) => sample.elapsedMinutes);
	const gaps = samples.map((sample) => sample.unexplainedGapMinutes);
	const totalElapsed = elapsedMinutes.reduce((sum, value) => sum + value, 0);
	const totalGap = gaps.reduce((sum, value) => sum + value, 0);
	const gapShare = totalElapsed > 0 ? round((totalGap / totalElapsed) * 100) : null;
	const gapMedian = percentile(gaps, 0.5);
	const microLosses = gaps.filter((gap) => gap >= 3 && gap <= 10);
	const enough = samples.length >= 3;
	const interpretation = !enough
		? "insufficient_evidence"
		: (gapShare ?? 0) >= 20 && (gapMedian ?? 0) >= 1
			? "loss_outside_reported_cycle"
			: "cycle_and_elapsed_aligned";
	return {
		sampleSize: samples.length,
		machineCycleMedianMinutes:
			cycleMinutes.length === 0 ? null : round(percentile(cycleMinutes, 0.5) ?? 0),
		elapsedPartToPartMedianMinutes:
			elapsedMinutes.length === 0 ? null : round(percentile(elapsedMinutes, 0.5) ?? 0),
		unexplainedGapMedianMinutes: gaps.length === 0 ? null : round(percentile(gaps, 0.5) ?? 0),
		unexplainedGapSharePercent: gapShare,
		repeatedMicroLossCount: microLosses.length,
		repeatedMicroLossMinutes: round(microLosses.reduce((sum, value) => sum + value, 0)),
		repeatedMicroLossMedianMinutes:
			microLosses.length === 0 ? null : round(percentile(microLosses, 0.5) ?? 0),
		interpretation,
		confidence: !enough ? "none" : samples.length >= 8 ? "high" : "moderate",
		sourceRecords: [
			...new Set(
				rows.flatMap((row) => {
					if (row.organization_id === null || row.organization_id === undefined) return [];
					if (row.machine_id === null || row.machine_id === undefined) return [];
					return [
						`part_events.key=organization_id=${row.organization_id}, machine_id=${row.machine_id}, sample_time=${new Date(row.sample_time).toISOString()}`,
						`part_events.key=organization_id=${row.organization_id}, machine_id=${row.machine_id}, sample_time=${new Date(row.previous_sample_time).toISOString()}`,
					];
				}),
			),
			"part_events.scheduled_operation_id",
			"part_events.production_run_id",
			"part_events.sample_time",
			"part_events.cycle_time",
			"part_events.part_count",
		],
	};
}

export function summarizeTelemetryProvenance(
	row: ProvenanceRow | undefined,
): TelemetryProvenanceEvidence {
	const totalSamples = Number(row?.total_samples ?? 0);
	const directOperationLinkedSamples = Number(row?.direct_operation_linked_samples ?? 0);
	const directRunLinkedSamples = Number(row?.direct_run_linked_samples ?? 0);
	const boundaryValidatedSamples = Number(row?.boundary_validated_samples ?? 0);
	const runOperationMismatchSamples = Number(row?.run_operation_mismatch_samples ?? 0);
	const cachedIdentityMismatchSamples = Number(row?.cached_identity_mismatch_samples ?? 0);
	const outsideRunBoundarySamples = Number(row?.outside_run_boundary_samples ?? 0);
	const directLinkRatePercent =
		totalSamples === 0 ? null : round((directRunLinkedSamples / totalSamples) * 100);
	const issues = [
		...(runOperationMismatchSamples > 0
			? [`${runOperationMismatchSamples} telemetry samples link to a run for another operation`]
			: []),
		...(cachedIdentityMismatchSamples > 0
			? [
					`${cachedIdentityMismatchSamples} telemetry samples disagree with scheduled-operation identity`,
				]
			: []),
		...(outsideRunBoundarySamples > 0
			? [
					`${outsideRunBoundarySamples} telemetry samples fall outside their linked production-run window`,
				]
			: []),
		...(totalSamples > 0 && directRunLinkedSamples < totalSamples
			? [
					`${totalSamples - directRunLinkedSamples} telemetry samples lack a direct production-run link`,
				]
			: []),
	];
	const confidence =
		totalSamples === 0
			? "none"
			: runOperationMismatchSamples > 0 ||
					cachedIdentityMismatchSamples > 0 ||
					outsideRunBoundarySamples > 0
				? "low"
				: directLinkRatePercent === 100
					? "high"
					: directLinkRatePercent !== null && directLinkRatePercent >= 80
						? "moderate"
						: "low";
	return {
		totalSamples,
		directOperationLinkedSamples,
		directRunLinkedSamples,
		boundaryValidatedSamples,
		runOperationMismatchSamples,
		cachedIdentityMismatchSamples,
		outsideRunBoundarySamples,
		directLinkRatePercent,
		confidence,
		issues,
		sourceRecords: [
			"part_events.(organization_id,machine_id,sample_time)",
			"part_events.scheduled_operation_id",
			"part_events.production_run_id",
			"production_runs.scheduled_operation_id",
		],
	};
}

async function getCapabilities(db: DbClient): Promise<ExecutionSchemaCapabilities> {
	const rows = await db`
		SELECT table_name, column_name
		FROM information_schema.columns
		WHERE table_schema = 'public'
			AND (
				(table_name = 'downtime_events' AND column_name = 'source')
				OR (table_name = 'part_events' AND column_name IN (
					'scheduled_operation_id', 'production_run_id', 'classification_reason'
				))
				OR (table_name = 'production_runs' AND column_name = 'pause_reason_id')
				OR table_name IN (
					'production_pause_reasons',
					'planner_runs',
					'planned_operations',
					'planner_run_edit_events'
				)
			)
	`;
	const keys = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
	const hasTable = (table: string): boolean => rows.some((row) => String(row.table_name) === table);
	return {
		downtimeSource: keys.has("downtime_events.source"),
		directPartEventOperationLink:
			keys.has("part_events.scheduled_operation_id") && keys.has("part_events.production_run_id"),
		partEventClassificationReason: keys.has("part_events.classification_reason"),
		productionPauseReason:
			keys.has("production_runs.pause_reason_id") && hasTable("production_pause_reasons"),
		plannerLineage:
			hasTable("planner_runs") &&
			hasTable("planned_operations") &&
			hasTable("planner_run_edit_events"),
	};
}

async function getPauseReasons(
	db: DbClient,
	capabilities: ExecutionSchemaCapabilities,
	organizationId: number,
	scheduledOperationId: number,
): Promise<PauseReasonEvidence[]> {
	if (!capabilities.productionPauseReason) return [];
	const rows = await db.unsafe(
		`SELECT pr.id AS production_run_id, ppr.reason, pr.status::text AS run_status
		 FROM production_runs pr
		 JOIN production_pause_reasons ppr ON ppr.id = pr.pause_reason_id
		 WHERE pr.organization_id = $1
		   AND pr.scheduled_operation_id = $2
		   AND pr.pause_reason_id IS NOT NULL
		 ORDER BY pr.updated_at DESC
		 LIMIT 5`,
		[organizationId, scheduledOperationId],
	);
	return rows.map((row) => ({
		productionRunId: Number(row.production_run_id),
		reason: String(row.reason),
		runStatus: String(row.run_status),
	}));
}

async function getPlannerLineage(
	db: DbClient,
	capabilities: ExecutionSchemaCapabilities,
	organizationId: number,
	workOrderRef: string,
	partNo: string,
	operationNumber: number,
): Promise<PlannerLineageEvidence | null> {
	if (!capabilities.plannerLineage) return null;
	const [row] = await db.unsafe(
		`SELECT
			pr.id AS planner_run_id,
			pr.status::text AS status,
			pr.feasible,
			CASE
				WHEN pr.warnings IS NULL THEN 0
				WHEN jsonb_typeof(pr.warnings) = 'array' THEN jsonb_array_length(pr.warnings)
				ELSE 1
			END AS warning_count,
			po.id AS planned_operation_id,
			po.is_modified,
			(
				SELECT COUNT(*)::int
				FROM planner_run_edit_events pre
				WHERE pre.planner_run_id = pr.id
					AND po.id = ANY(pre.affected_operation_ids)
			) AS manual_edit_count
		 FROM planned_operations po
		 JOIN planner_runs pr ON pr.id = po.planner_run_id
		 WHERE po.organization_id = $1
		   AND po.work_order_ref = $2
		   AND po.part_no = $3
		   AND po.operation_number = $4
		   AND pr.status IN ('published', 'completed')
		 ORDER BY COALESCE(pr.published_at, pr.updated_at) DESC
		 LIMIT 1`,
		[organizationId, workOrderRef, partNo, operationNumber],
	);
	if (!row) return null;
	return {
		plannerRunId: Number(row.planner_run_id),
		status: String(row.status),
		feasible: row.feasible === null ? null : Boolean(row.feasible),
		warningCount: Number(row.warning_count),
		manualEditCount: Number(row.manual_edit_count),
		plannedOperationId: Number(row.planned_operation_id),
		isModified: Boolean(row.is_modified),
	};
}

function buildRelationships(
	operationNumber: number,
	cycleFlow: CycleFlowEvidence,
	provenance: TelemetryProvenanceEvidence,
	pauseReasons: PauseReasonEvidence[],
	plannerLineage: PlannerLineageEvidence | null,
	fragmentation: FlowFragmentationEvidence | null,
): RelationshipEvidence[] {
	const relationships: RelationshipEvidence[] = [];
	if (
		cycleFlow.interpretation === "loss_outside_reported_cycle" &&
		cycleFlow.unexplainedGapSharePercent !== null &&
		cycleFlow.unexplainedGapMedianMinutes !== null
	) {
		relationships.push(
			assertRelationshipEvidence({
				claimType: "cycle_elapsed_gap",
				claim: `${cycleFlow.unexplainedGapSharePercent}% of measured part-to-part elapsed time is outside the machine-reported cycle.`,
				evidenceLevel: "proven",
				confidence: cycleFlow.confidence,
				supportsCausalConclusion: false,
				provenFacts: [
					`The median machine-reported cycle is ${cycleFlow.machineCycleMedianMinutes} minutes.`,
					`The median part-to-part elapsed time is ${cycleFlow.elapsedPartToPartMedianMinutes} minutes.`,
				],
				unsupportedConclusion:
					"The elapsed gap was caused by a particular operator, machine fault, material, tooling, or quality issue.",
				limitationReason:
					"The difference identifies when time was lost, but no linked causal event classifies why it was lost.",
				missingRelationships: ["elapsed gap to classified causal event"],
				calculation:
					"Aggregate unexplained gap share = sum(max(0, part-to-part elapsed time - machine cycle time)) / sum(part-to-part elapsed time) × 100.",
				inputsUsed: [
					{ label: "sequential cycle pairs", value: cycleFlow.sampleSize },
					{
						label: "median machine cycle minutes",
						value: cycleFlow.machineCycleMedianMinutes,
					},
					{
						label: "median part-to-part elapsed minutes",
						value: cycleFlow.elapsedPartToPartMedianMinutes,
					},
				],
				sourceRecords: cycleFlow.sourceRecords.map((recordType) => ({
					recordType,
					relationship: "direct telemetry linked to the scheduled operation",
				})),
				dataQualityIssues: [],
			}),
		);
	}
	if (cycleFlow.repeatedMicroLossCount >= 3 && cycleFlow.repeatedMicroLossMinutes >= 15) {
		relationships.push(
			assertRelationshipEvidence({
				claimType: "repeated_micro_loss",
				claim: `${cycleFlow.repeatedMicroLossCount} repeated gaps of 3–10 minutes removed ${cycleFlow.repeatedMicroLossMinutes} minutes between completed parts.`,
				evidenceLevel: "proven",
				confidence: cycleFlow.confidence,
				supportsCausalConclusion: false,
				provenFacts: [
					`The median repeated gap is ${cycleFlow.repeatedMicroLossMedianMinutes} minutes.`,
				],
				unsupportedConclusion: "A particular shop-floor condition caused the repeated gaps.",
				limitationReason:
					"The timing pattern is measured, but the gaps are not linked to classified causal events.",
				missingRelationships: ["each micro-loss interval to a classified causal event"],
				calculation:
					"Select sequential part-to-part unexplained gaps from 3 through 10 minutes; count them and sum their duration.",
				inputsUsed: [
					{ label: "gap count", value: cycleFlow.repeatedMicroLossCount },
					{ label: "total minutes", value: cycleFlow.repeatedMicroLossMinutes },
					{
						label: "median gap minutes",
						value: cycleFlow.repeatedMicroLossMedianMinutes,
					},
				],
				sourceRecords: cycleFlow.sourceRecords.map((recordType) => ({
					recordType,
					relationship: "sequential completed-part timing",
				})),
				dataQualityIssues: [],
			}),
		);
	}
	if (provenance.issues.length > 0) {
		relationships.push(
			assertRelationshipEvidence({
				claimType: "telemetry_provenance",
				claim: `Telemetry attribution for Operation ${operationNumber} needs verification.`,
				evidenceLevel: "recorded",
				confidence: provenance.confidence,
				supportsCausalConclusion: false,
				provenFacts: [
					`${provenance.directRunLinkedSamples} of ${provenance.totalSamples} samples have a direct production-run link.`,
				],
				missingRelationships: [],
				calculation:
					"Validate each part event against its production run, scheduled operation identity, and run time boundary.",
				inputsUsed: provenance.issues.map((issue, index) => ({
					label: `issue ${index + 1}`,
					value: issue,
				})),
				sourceRecords: provenance.sourceRecords.map((recordType) => ({
					recordType,
					relationship: "operation telemetry provenance check",
				})),
				dataQualityIssues: provenance.issues,
			}),
		);
	}
	for (const pause of pauseReasons) {
		relationships.push(
			assertRelationshipEvidence({
				claimType: "production_pause",
				claim: `Production run ${pause.productionRunId} records “${pause.reason}” as its pause reason.`,
				evidenceLevel: "recorded",
				confidence: "high",
				supportsCausalConclusion: pause.runStatus === "paused",
				provenFacts: [
					`The reason is directly stored on production run ${pause.productionRunId}.`,
					`The production-run status is ${pause.runStatus}.`,
				],
				missingRelationships: [],
				calculation:
					"Direct production_runs.pause_reason_id relationship; no duration is inferred.",
				inputsUsed: [
					{ label: "pause reason", value: pause.reason },
					{ label: "run status", value: pause.runStatus },
				],
				sourceRecords: [
					{
						recordType: "production_runs",
						recordId: pause.productionRunId,
						relationship: "pause_reason_id",
					},
					{
						recordType: "production_pause_reasons",
						relationship: "recorded reason lookup",
					},
				],
				dataQualityIssues: [],
			}),
		);
	}
	if (
		plannerLineage &&
		(plannerLineage.feasible === false ||
			plannerLineage.warningCount > 0 ||
			plannerLineage.manualEditCount > 0 ||
			plannerLineage.isModified)
	) {
		relationships.push(
			assertRelationshipEvidence({
				claimType: "planner_lineage",
				claim:
					plannerLineage.feasible === false
						? "The source planner run was marked infeasible."
						: "The published plan contains warnings or manual changes for this operation.",
				evidenceLevel: "recorded",
				confidence: "high",
				supportsCausalConclusion: false,
				provenFacts: [
					`Planner run ${plannerLineage.plannerRunId} status is ${plannerLineage.status}.`,
					`${plannerLineage.warningCount} warnings and ${plannerLineage.manualEditCount} manual edits are recorded.`,
				],
				missingRelationships: [],
				calculation:
					"Read the latest matching published planner operation and its edit-event history.",
				inputsUsed: [
					{ label: "planner feasible", value: plannerLineage.feasible },
					{ label: "warnings", value: plannerLineage.warningCount },
					{ label: "manual edits", value: plannerLineage.manualEditCount },
				],
				sourceRecords: [
					{
						recordType: "planner_runs",
						recordId: plannerLineage.plannerRunId,
						relationship: "source plan",
					},
					{
						recordType: "planned_operations",
						recordId: plannerLineage.plannedOperationId,
						relationship: "matching planned operation",
					},
				],
				dataQualityIssues: [],
			}),
		);
	}
	if (
		fragmentation &&
		(fragmentation.machineCount > 1 || fragmentation.interleavingOperationCount > 0)
	) {
		const fragmentationClaim =
			fragmentation.machineCount > 1 && fragmentation.interleavingOperationCount > 0
				? `Comparable open work is split across ${fragmentation.machineCount} machines and interrupted by ${fragmentation.interleavingOperationCount} other planned operations.`
				: fragmentation.machineCount > 1
					? `Comparable open work is split across ${fragmentation.machineCount} machines.`
					: `${fragmentation.interleavingOperationCount} other planned operations interrupt the same-part operation sequence on ${fragmentation.machineNames[0] ?? "the assigned machine"}.`;
		relationships.push(
			assertRelationshipEvidence({
				claimType: "flow_fragmentation",
				claim: fragmentationClaim,
				evidenceLevel: "recorded",
				confidence: "moderate",
				supportsCausalConclusion: false,
				provenFacts: [
					`${fragmentation.peerOperationCount} open operations share the same exact part and operation number.`,
				],
				unsupportedConclusion: "The split or interleaving caused the current OTD delay.",
				limitationReason:
					"Schedule fragmentation is recorded, but setup or transition loss is not directly measured.",
				missingRelationships: ["fragmentation to measured setup or transition loss"],
				calculation:
					"Count distinct assigned machines for the same exact part and operation, then count other planned work between their planned windows.",
				inputsUsed: [
					{ label: "machines", value: fragmentation.machineNames.join(", ") },
					{ label: "peer operations", value: fragmentation.peerOperationCount },
					{ label: "interleaving operations", value: fragmentation.interleavingOperationCount },
				],
				sourceRecords: fragmentation.peerScheduledOperationIds.map((id) => ({
					recordType: "scheduled_operations",
					recordId: id,
					relationship: "same exact part and operation",
				})),
				dataQualityIssues: [],
			}),
		);
	}
	return relationships;
}

export const getOperationExecutionEvidence = defineTool({
	name: "getOperationExecutionEvidence",
	description:
		"Builds schema-aware execution evidence: machine-cycle versus part-to-part elapsed time, telemetry boundary provenance, optional direct pause reasons, optional planner lineage, and non-causal flow-fragmentation signals.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
		workOrderRef: v.string(),
		partNo: v.string(),
		operationNumber: v.number(),
	}),
	output: v.any(),
	async run({ input }): Promise<OperationExecutionEvidence> {
		const db = getDb();
		const capabilities = await getCapabilities(db);
		const cycleRows = (await db`
			WITH ordered AS (
				SELECT
					pe.organization_id,
					pe.machine_id,
					pe.sample_time,
					pe.cycle_time,
					pe.part_count,
					pe.production_run_id,
					LAG(pe.sample_time) OVER (
						PARTITION BY pe.production_run_id ORDER BY pe.sample_time
					) AS previous_sample_time,
					LAG(pe.part_count) OVER (
						PARTITION BY pe.production_run_id ORDER BY pe.sample_time
					) AS previous_part_count
				FROM part_events pe
				WHERE pe.scheduled_operation_id = ${input.scheduledOperationId}
					AND pe.classification = 'STANDARD'
					AND pe.cycle_time IS NOT NULL
					AND pe.cycle_time > 0
			)
			SELECT *
			FROM ordered
			WHERE previous_sample_time IS NOT NULL
			ORDER BY sample_time DESC
			LIMIT ${MAX_CYCLE_PAIRS}
		`) as unknown as CyclePairRow[];
		const [provenanceRow] = (await db`
			SELECT
				COUNT(*)::int AS total_samples,
				COUNT(*) FILTER (
					WHERE pe.scheduled_operation_id = ${input.scheduledOperationId}
				)::int AS direct_operation_linked_samples,
				COUNT(*) FILTER (WHERE pe.production_run_id IS NOT NULL)::int AS direct_run_linked_samples,
				COUNT(*) FILTER (
					WHERE pr.id IS NOT NULL
						AND pr.scheduled_operation_id = ${input.scheduledOperationId}
						AND pe.sample_time >= pr.actual_start_time
						AND (pr.actual_end_time IS NULL OR pe.sample_time <= pr.actual_end_time)
				)::int AS boundary_validated_samples,
				COUNT(*) FILTER (
					WHERE pr.id IS NOT NULL
						AND pr.scheduled_operation_id <> ${input.scheduledOperationId}
				)::int AS run_operation_mismatch_samples,
				COUNT(*) FILTER (
					WHERE pe.work_order_ref IS DISTINCT FROM so.work_order_ref
						OR pe.part_no IS DISTINCT FROM so.part_no
						OR pe.operation_number IS DISTINCT FROM so.operation_number
				)::int AS cached_identity_mismatch_samples,
				COUNT(*) FILTER (
					WHERE pr.id IS NOT NULL
						AND (
							pe.sample_time < pr.actual_start_time
							OR (pr.actual_end_time IS NOT NULL AND pe.sample_time > pr.actual_end_time)
						)
				)::int AS outside_run_boundary_samples
			FROM part_events pe
			JOIN scheduled_operations so
				ON so.id = ${input.scheduledOperationId}
				AND so.organization_id = ${input.organizationId}
			LEFT JOIN production_runs pr ON pr.id = pe.production_run_id
			WHERE pe.scheduled_operation_id = ${input.scheduledOperationId}
		`) as unknown as ProvenanceRow[];
		const [fragmentationRow] = await db`
			WITH peers AS (
				SELECT id, assigned_machine_id, planned_start_date, planned_finish_date
				FROM scheduled_operations
				WHERE organization_id = ${input.organizationId}
					AND part_no = ${input.partNo}
					AND operation_number = ${input.operationNumber}
					AND status NOT IN ('completed', 'cancelled')
			),
			peer_bounds AS (
				SELECT MIN(planned_start_date) AS first_start, MAX(planned_finish_date) AS last_finish
				FROM peers
			)
			SELECT
				COUNT(DISTINCT peers.assigned_machine_id)::int AS machine_count,
				COUNT(DISTINCT peers.id)::int AS peer_operation_count,
				COALESCE(ARRAY_AGG(DISTINCT m.name) FILTER (WHERE m.name IS NOT NULL), '{}') AS machine_names,
				COALESCE(ARRAY_AGG(DISTINCT peers.id), '{}') AS peer_ids,
				(
					SELECT COUNT(*)::int
					FROM scheduled_operations other
					CROSS JOIN peer_bounds
					WHERE other.organization_id = ${input.organizationId}
						AND other.status NOT IN ('completed', 'cancelled')
						AND other.part_no <> ${input.partNo}
						AND other.assigned_machine_id IN (
							SELECT assigned_machine_id FROM peers WHERE assigned_machine_id IS NOT NULL
						)
						AND other.planned_start_date > peer_bounds.first_start
						AND other.planned_start_date < peer_bounds.last_finish
				) AS interleaving_operation_count
			FROM peers
			LEFT JOIN machines m ON m.id = peers.assigned_machine_id
		`;
		const cycleFlow = summarizeCycleFlow(cycleRows);
		const telemetryProvenance = summarizeTelemetryProvenance(provenanceRow);
		const pauseReasons = await getPauseReasons(
			db,
			capabilities,
			input.organizationId,
			input.scheduledOperationId,
		);
		const plannerLineage = await getPlannerLineage(
			db,
			capabilities,
			input.organizationId,
			input.workOrderRef,
			input.partNo,
			input.operationNumber,
		);
		const flowFragmentation: FlowFragmentationEvidence | null =
			Number(fragmentationRow?.peer_operation_count ?? 0) > 1
				? {
						machineCount: Number(fragmentationRow?.machine_count ?? 0),
						peerOperationCount: Number(fragmentationRow?.peer_operation_count ?? 0),
						interleavingOperationCount: Number(fragmentationRow?.interleaving_operation_count ?? 0),
						machineNames: (fragmentationRow?.machine_names ?? []) as string[],
						peerScheduledOperationIds: (fragmentationRow?.peer_ids ?? []).map(Number),
					}
				: null;
		const relationshipEvidence = buildRelationships(
			input.operationNumber,
			cycleFlow,
			telemetryProvenance,
			pauseReasons,
			plannerLineage,
			flowFragmentation,
		);
		return {
			schemaCapabilities: capabilities,
			cycleFlow,
			telemetryProvenance,
			pauseReasons,
			plannerLineage,
			flowFragmentation,
			relationshipEvidence,
		};
	},
});
