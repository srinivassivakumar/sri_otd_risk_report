import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import type { CounterfactualDelayContribution } from "./buildAdvancedOtdInsights.js";
import type { WorkOrderDelayBreakdown } from "./buildWorkOrderDelayBreakdown.js";

export interface WorkOrderImpactOperation {
	scheduledOperationId: number;
	operationNumber: number;
	plannedStartDate?: string;
	plannedFinishDate: string;
	projectedFinishDate: string | null;
	hoursShort: number | null;
	severity?: "watch" | "at risk";
	notStarted?: boolean;
}

export interface WorkOrderProjectedOperation {
	scheduledOperationId: number;
	operationNumber: number;
	projectedStartDate: string;
	projectedFinishDate: string;
	propagatedDelayHours: number;
}

export interface WorkOrderImpact {
	workOrderRef: string;
	drivingScheduledOperationId: number | null;
	drivingOperationImpactHours?: number | null;
	plannedWorkOrderFinishDate: string | null;
	projectedWorkOrderFinishDate: string | null;
	projectedWorkOrderLateHours: number | null;
	flaggedOperationCount: number;
	routingBasis?: "operation sequence" | "unavailable";
	relationshipStrength?: "inferred" | "none";
	projectedOperations?: WorkOrderProjectedOperation[];
	delayBreakdown?: WorkOrderDelayBreakdown | null;
	counterfactualContributions?: CounterfactualDelayContribution[];
}

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

export function buildWorkOrderImpact(
	workOrderRef: string,
	operations: WorkOrderImpactOperation[],
	now = new Date(),
): WorkOrderImpact {
	if (operations.length === 0) {
		return {
			workOrderRef,
			drivingScheduledOperationId: null,
			drivingOperationImpactHours: null,
			plannedWorkOrderFinishDate: null,
			projectedWorkOrderFinishDate: null,
			projectedWorkOrderLateHours: null,
			flaggedOperationCount: 0,
			routingBasis: "unavailable",
			relationshipStrength: "none",
			projectedOperations: [],
			delayBreakdown: null,
			counterfactualContributions: [],
		};
	}

	const ordered = operations.toSorted((a, b) => a.operationNumber - b.operationNumber);
	const plannedFinish = ordered
		.map((operation) => operation.plannedFinishDate)
		.toSorted((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];

	function project(removedDelayOperationId: number | null): {
		finishMs: number;
		operations: WorkOrderProjectedOperation[];
	} {
		let previousFinishMs = Number.NEGATIVE_INFINITY;
		const projectedOperations: WorkOrderProjectedOperation[] = [];
		for (const operation of ordered) {
			const plannedFinishMs = new Date(operation.plannedFinishDate).getTime();
			const plannedStartMs = operation.plannedStartDate
				? new Date(operation.plannedStartDate).getTime()
				: plannedFinishMs;
			const plannedDurationMs = Math.max(0, plannedFinishMs - plannedStartMs);
			let standaloneFinishMs =
				operation.projectedFinishDate !== null
					? new Date(operation.projectedFinishDate).getTime()
					: plannedFinishMs;
			if (operation.notStarted && now.getTime() > plannedStartMs) {
				standaloneFinishMs = Math.max(standaloneFinishMs, now.getTime() + plannedDurationMs);
			}
			if (operation.scheduledOperationId === removedDelayOperationId) {
				standaloneFinishMs = plannedFinishMs;
			}

			const projectedStartMs = Math.max(plannedStartMs, previousFinishMs);
			const finishFromSequenceMs = projectedStartMs + plannedDurationMs;
			const projectedFinishMs = Math.max(standaloneFinishMs, finishFromSequenceMs);
			projectedOperations.push({
				scheduledOperationId: operation.scheduledOperationId,
				operationNumber: operation.operationNumber,
				projectedStartDate: new Date(projectedStartMs).toISOString(),
				projectedFinishDate: new Date(projectedFinishMs).toISOString(),
				propagatedDelayHours: roundToTwoDecimals(
					Math.max(0, (projectedFinishMs - plannedFinishMs) / 3_600_000),
				),
			});
			previousFinishMs = projectedFinishMs;
		}
		return {
			finishMs: Math.max(
				...projectedOperations.map((operation) =>
					new Date(operation.projectedFinishDate).getTime(),
				),
			),
			operations: projectedOperations,
		};
	}

	const currentProjection = project(null);
	const contributionByOperation = ordered.map((operation) => {
		const counterfactual = project(operation.scheduledOperationId);
		return {
			scheduledOperationId: operation.scheduledOperationId,
			operationNumber: operation.operationNumber,
			impactHours: roundToTwoDecimals(
				Math.max(0, (currentProjection.finishMs - counterfactual.finishMs) / 3_600_000),
			),
			hoursShort: operation.hoursShort ?? 0,
			currentProjectedFinishDate: new Date(currentProjection.finishMs).toISOString(),
			restoredToPlanFinishDate: new Date(counterfactual.finishMs).toISOString(),
		};
	});
	const drivingOperation = contributionByOperation.toSorted((a, b) => {
		if (a.impactHours !== b.impactHours) return b.impactHours - a.impactHours;
		if (a.hoursShort !== b.hoursShort) return b.hoursShort - a.hoursShort;
		return a.operationNumber - b.operationNumber;
	})[0];
	const projectedFinish = Number.isFinite(currentProjection.finishMs)
		? new Date(currentProjection.finishMs).toISOString()
		: null;
	const projectedWorkOrderLateHours =
		plannedFinish && projectedFinish
			? roundToTwoDecimals(
					Math.max(
						0,
						(new Date(projectedFinish).getTime() - new Date(plannedFinish).getTime()) / 3_600_000,
					),
				)
			: null;

	return {
		workOrderRef,
		drivingScheduledOperationId: drivingOperation?.scheduledOperationId ?? null,
		drivingOperationImpactHours: drivingOperation?.impactHours ?? null,
		plannedWorkOrderFinishDate: plannedFinish ?? null,
		projectedWorkOrderFinishDate: projectedFinish,
		projectedWorkOrderLateHours,
		flaggedOperationCount: operations.filter((operation) => operation.severity !== undefined)
			.length,
		routingBasis: "operation sequence",
		relationshipStrength: "inferred",
		projectedOperations: currentProjection.operations,
		delayBreakdown: null,
		counterfactualContributions: contributionByOperation.map((operation) => ({
			scheduledOperationId: operation.scheduledOperationId,
			operationNumber: operation.operationNumber,
			currentProjectedFinishDate: operation.currentProjectedFinishDate,
			restoredToPlanFinishDate: operation.restoredToPlanFinishDate,
			recoverableDelayHours: operation.impactHours,
			relationshipConfidence: "low",
		})),
	};
}

interface OperationRow {
	id: number;
	operation_number: number;
	planned_start_date: string | Date;
	planned_finish_date: string | Date;
}

export const getWorkOrderImpact = defineTool({
	name: "getWorkOrderImpact",
	description:
		"Returns a basic work-order impact shell from scheduled operation plan data. Report orchestration adds risk projections from computed features.",
	input: v.object({
		organizationId: v.number(),
		workOrderRef: v.string(),
	}),
	output: v.object({
		workOrderRef: v.string(),
		drivingScheduledOperationId: v.nullable(v.number()),
		drivingOperationImpactHours: v.nullable(v.number()),
		plannedWorkOrderFinishDate: v.nullable(v.string()),
		projectedWorkOrderFinishDate: v.nullable(v.string()),
		projectedWorkOrderLateHours: v.nullable(v.number()),
		flaggedOperationCount: v.number(),
		routingBasis: v.union([v.literal("operation sequence"), v.literal("unavailable")]),
		relationshipStrength: v.union([v.literal("inferred"), v.literal("none")]),
		projectedOperations: v.array(
			v.object({
				scheduledOperationId: v.number(),
				operationNumber: v.number(),
				projectedStartDate: v.string(),
				projectedFinishDate: v.string(),
				propagatedDelayHours: v.number(),
			}),
		),
	}),
	async run({ input }) {
		const rows = (await getDb()`
			SELECT id, operation_number, planned_start_date, planned_finish_date
			FROM scheduled_operations
			WHERE organization_id = ${input.organizationId}
				AND work_order_ref = ${input.workOrderRef}
			ORDER BY operation_number
		`) as unknown as OperationRow[];

		const impact = buildWorkOrderImpact(
			input.workOrderRef,
			rows.map((row) => ({
				scheduledOperationId: row.id,
				operationNumber: row.operation_number,
				plannedStartDate:
					row.planned_start_date instanceof Date
						? row.planned_start_date.toISOString()
						: new Date(row.planned_start_date).toISOString(),
				plannedFinishDate:
					row.planned_finish_date instanceof Date
						? row.planned_finish_date.toISOString()
						: new Date(row.planned_finish_date).toISOString(),
				projectedFinishDate: null,
				hoursShort: null,
			})),
		);
		return {
			...impact,
			drivingOperationImpactHours: impact.drivingOperationImpactHours ?? null,
			routingBasis: impact.routingBasis ?? "unavailable",
			relationshipStrength: impact.relationshipStrength ?? "none",
			projectedOperations: impact.projectedOperations ?? [],
		};
	},
});
