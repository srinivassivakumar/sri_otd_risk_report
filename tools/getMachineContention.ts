import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export interface MachineContentionOperation {
	scheduledOperationId: number;
	workOrderRef: string;
	partNo: string;
	operationNumber: number;
	operationName: string;
	plannedStartDate: string;
	plannedFinishDate: string;
	status: string;
}

export interface MachineContentionContext {
	machineId: number;
	machineName: string | null;
	otherOpenOperations: MachineContentionOperation[];
	overlappingOperations: MachineContentionOperation[];
}

interface MachineContentionRow {
	id: number;
	work_order_ref: string;
	part_no: string;
	operation_number: number;
	operation_name: string;
	planned_start_date: string | Date;
	planned_finish_date: string | Date;
	status: string;
	machine_name: string | null;
}

function iso(value: string | Date): string {
	return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toContentionOperation(row: MachineContentionRow): MachineContentionOperation {
	return {
		scheduledOperationId: row.id,
		workOrderRef: row.work_order_ref,
		partNo: row.part_no,
		operationNumber: row.operation_number,
		operationName: row.operation_name,
		plannedStartDate: iso(row.planned_start_date),
		plannedFinishDate: iso(row.planned_finish_date),
		status: row.status,
	};
}

export function buildMachineContentionContext(input: {
	machineId: number;
	machineName: string | null;
	currentScheduledOperationId: number;
	currentPlannedStartDate: string;
	currentPlannedFinishDate: string;
	operations: MachineContentionOperation[];
}): MachineContentionContext {
	const currentStart = new Date(input.currentPlannedStartDate).getTime();
	const currentFinish = new Date(input.currentPlannedFinishDate).getTime();
	const otherOpenOperations = input.operations
		.filter((operation) => operation.scheduledOperationId !== input.currentScheduledOperationId)
		.filter((operation) => operation.status !== "completed" && operation.status !== "cancelled")
		.toSorted(
			(a, b) => new Date(a.plannedStartDate).getTime() - new Date(b.plannedStartDate).getTime(),
		);
	const overlappingOperations = otherOpenOperations.filter((operation) => {
		const start = new Date(operation.plannedStartDate).getTime();
		const finish = new Date(operation.plannedFinishDate).getTime();
		return start < currentFinish && finish > currentStart;
	});

	return {
		machineId: input.machineId,
		machineName: input.machineName,
		otherOpenOperations,
		overlappingOperations,
	};
}

export const getMachineContention = defineTool({
	name: "getMachineContention",
	description:
		"Finds other open operations assigned to the same machine, including those whose planned windows overlap the current operation.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
		machineId: v.number(),
		plannedStartDate: v.string(),
		plannedFinishDate: v.string(),
	}),
	output: v.object({
		machineId: v.number(),
		machineName: v.nullable(v.string()),
		otherOpenOperations: v.array(
			v.object({
				scheduledOperationId: v.number(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationNumber: v.number(),
				operationName: v.string(),
				plannedStartDate: v.string(),
				plannedFinishDate: v.string(),
				status: v.string(),
			}),
		),
		overlappingOperations: v.array(
			v.object({
				scheduledOperationId: v.number(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationNumber: v.number(),
				operationName: v.string(),
				plannedStartDate: v.string(),
				plannedFinishDate: v.string(),
				status: v.string(),
			}),
		),
	}),
	async run({ input }) {
		const rows = (await getDb()`
			SELECT
				so.id,
				so.work_order_ref,
				so.part_no,
				so.operation_number,
				so.operation_name,
				so.planned_start_date,
				so.planned_finish_date,
				so.status,
				m.name AS machine_name
			FROM scheduled_operations so
			LEFT JOIN machines m ON m.id = so.assigned_machine_id
				AND m.organization_id = so.organization_id
			WHERE so.organization_id = ${input.organizationId}
				AND so.assigned_machine_id = ${input.machineId}
				AND so.status NOT IN ('completed', 'cancelled')
			ORDER BY so.planned_start_date
		`) as unknown as MachineContentionRow[];

		return buildMachineContentionContext({
			machineId: input.machineId,
			machineName: rows[0]?.machine_name ?? null,
			currentScheduledOperationId: input.scheduledOperationId,
			currentPlannedStartDate: input.plannedStartDate,
			currentPlannedFinishDate: input.plannedFinishDate,
			operations: rows.map(toContentionOperation),
		});
	},
});
