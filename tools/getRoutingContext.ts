import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export interface RoutingOperation {
	scheduledOperationId: number;
	operationNumber: number;
	operationName: string;
	status: string;
	machineName: string | null;
	plannedStartDate?: string;
	plannedFinishDate?: string;
	projectedFinishDate?: string | null;
	actualStartTime?: string | null;
	quantityProduced?: number;
	confirmedPredecessorIds?: number[];
}

export interface RoutingRelationship {
	fromScheduledOperationId: number;
	toScheduledOperationId: number;
	basis: "confirmed predecessor" | "operation number";
	evidenceLevel: "proven" | "inferred";
	confidence: "high" | "moderate" | "low";
	mayRunInParallel: boolean;
	targetHasStarted: boolean;
	contradictions: string[];
	missingRelationships: string[];
}

export interface RoutingContext {
	upstreamOperations: RoutingOperation[];
	blockingUpstreamOperations: RoutingOperation[];
	downstreamOperations: RoutingOperation[];
	openDownstreamOperations: RoutingOperation[];
	isEarliestOpenStep: boolean;
	relationships: RoutingRelationship[];
	hasConfirmedDependencies: boolean;
	hasContradictoryScheduleEvidence: boolean;
	relationshipConfidence: "high" | "moderate" | "low";
}

interface RoutingRow {
	id: number;
	operation_number: number;
	operation_name: string;
	status: string;
	machine_name: string | null;
	planned_start_date: string | Date;
	planned_finish_date: string | Date;
	actual_start_time: string | Date | null;
	quantity_produced: number;
}

function iso(value: string | Date | null): string | null {
	return value === null ? null : new Date(value).toISOString();
}

function toRoutingOperation(row: RoutingRow): RoutingOperation {
	return {
		scheduledOperationId: row.id,
		operationNumber: row.operation_number,
		operationName: row.operation_name,
		status: row.status,
		machineName: row.machine_name,
		plannedStartDate: iso(row.planned_start_date) ?? undefined,
		plannedFinishDate: iso(row.planned_finish_date) ?? undefined,
		actualStartTime: iso(row.actual_start_time),
		quantityProduced: row.quantity_produced,
	};
}

export function buildRoutingContext(
	operations: RoutingOperation[],
	currentOperationNumber: number,
	asOf = new Date(),
): RoutingContext {
	const sorted = operations.toSorted((a, b) => a.operationNumber - b.operationNumber);
	const current = sorted.find((operation) => operation.operationNumber === currentOperationNumber);
	const upstreamOperations = sorted.filter(
		(operation) => operation.operationNumber < currentOperationNumber,
	);
	const downstreamOperations = sorted.filter(
		(operation) => operation.operationNumber > currentOperationNumber,
	);
	const currentHasStarted =
		current !== undefined &&
		((current.actualStartTime !== null && current.actualStartTime !== undefined) ||
			(current.quantityProduced ?? 0) > 0);
	const currentStartIsDue =
		current?.plannedStartDate === undefined ||
		new Date(current.plannedStartDate).getTime() <= asOf.getTime();
	const blockingUpstreamOperations = upstreamOperations.filter((operation) => {
		if (operation.status === "completed" || operation.status === "cancelled") return false;
		const confirmed =
			current?.confirmedPredecessorIds?.includes(operation.scheduledOperationId) ?? false;
		if (!currentHasStarted && !currentStartIsDue) return false;
		if (confirmed) return true;
		if (!operation.plannedFinishDate || !current?.plannedStartDate) return false;
		return (
			new Date(operation.plannedFinishDate).getTime() <=
			new Date(current.plannedStartDate).getTime()
		);
	});
	const openDownstreamOperations = downstreamOperations.filter(
		(operation) => operation.status !== "completed" && operation.status !== "cancelled",
	);
	const earliestOpen = sorted.find(
		(operation) => operation.status !== "completed" && operation.status !== "cancelled",
	);
	const relationships: RoutingRelationship[] = current
		? downstreamOperations.map((downstream) => {
				const confirmed =
					downstream.confirmedPredecessorIds?.includes(current.scheduledOperationId) ?? false;
				const targetHasStarted =
					(downstream.actualStartTime !== null && downstream.actualStartTime !== undefined) ||
					(downstream.quantityProduced ?? 0) > 0;
				const contradictions: string[] = [];
				if (
					current.plannedFinishDate &&
					downstream.plannedFinishDate &&
					new Date(downstream.plannedFinishDate) < new Date(current.plannedFinishDate)
				) {
					contradictions.push(
						`Operation ${downstream.operationNumber} has a planned finish earlier than Operation ${current.operationNumber}.`,
					);
				}
				if (
					current.plannedStartDate &&
					downstream.plannedStartDate &&
					new Date(downstream.plannedStartDate) < new Date(current.plannedStartDate)
				) {
					contradictions.push(
						`Operation ${downstream.operationNumber} has a planned start earlier than Operation ${current.operationNumber}.`,
					);
				}
				if (targetHasStarted) {
					contradictions.push(
						`Operation ${downstream.operationNumber} has already recorded production or an actual start.`,
					);
				}
				return {
					fromScheduledOperationId: current.scheduledOperationId,
					toScheduledOperationId: downstream.scheduledOperationId,
					basis: confirmed ? "confirmed predecessor" : "operation number",
					evidenceLevel: confirmed ? "proven" : "inferred",
					confidence: confirmed ? "high" : contradictions.length > 0 ? "low" : "moderate",
					mayRunInParallel: !confirmed && contradictions.length > 0,
					targetHasStarted,
					contradictions,
					missingRelationships: confirmed ? [] : ["confirmed predecessor relationship"],
				};
			})
		: [];
	const hasConfirmedDependencies = relationships.some(
		(relationship) => relationship.basis === "confirmed predecessor",
	);
	const hasContradictoryScheduleEvidence = relationships.some(
		(relationship) => relationship.contradictions.length > 0,
	);

	return {
		upstreamOperations,
		blockingUpstreamOperations,
		downstreamOperations,
		openDownstreamOperations,
		isEarliestOpenStep: earliestOpen?.operationNumber === currentOperationNumber,
		relationships,
		hasConfirmedDependencies,
		hasContradictoryScheduleEvidence,
		relationshipConfidence: hasConfirmedDependencies
			? "high"
			: hasContradictoryScheduleEvidence
				? "low"
				: "moderate",
	};
}

export const getRoutingContext = defineTool({
	name: "getRoutingContext",
	description:
		"Returns routing context, relationship strength, parallel-execution indicators, and scheduling contradictions for one work-order operation.",
	input: v.object({
		organizationId: v.number(),
		workOrderRef: v.string(),
		operationNumber: v.number(),
	}),
	output: v.any(),
	async run({ input }) {
		const rows = (await getDb()`
			SELECT
				so.id,
				so.operation_number,
				so.operation_name,
				so.status,
				so.planned_start_date,
				so.planned_finish_date,
				m.name AS machine_name,
				MIN(pr.actual_start_time) AS actual_start_time,
				COALESCE(SUM(pr.quantity_produced), 0)::int AS quantity_produced
			FROM scheduled_operations so
			LEFT JOIN machines m ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			LEFT JOIN production_runs pr ON pr.scheduled_operation_id = so.id
				AND pr.organization_id = so.organization_id
			WHERE so.organization_id = ${input.organizationId}
				AND so.work_order_ref = ${input.workOrderRef}
			GROUP BY so.id, m.name
			ORDER BY so.operation_number
		`) as unknown as RoutingRow[];

		return buildRoutingContext(rows.map(toRoutingOperation), input.operationNumber);
	},
});
