import type { SQL } from "bun";

type OperationSeed = {
	key: string;
	workOrderRef: string;
	partNo: string;
	name: string;
	number: number;
	targetQuantity: number;
	organizationId: number;
	status: "scheduled" | "released" | "completed" | "cancelled";
	hasActiveRun?: boolean;
};

type SeedOverrides = {
	baseDate?: string;
	operations?: OperationSeed[];
};

type SeededIds = Record<string, number>;

const defaultOperations: OperationSeed[] = [
	{
		key: "op1",
		workOrderRef: "WO-001",
		partNo: "PART-A",
		name: "Op 1",
		number: 1,
		targetQuantity: 100,
		organizationId: 1,
		status: "scheduled",
	},
	{
		key: "op2",
		workOrderRef: "WO-002",
		partNo: "PART-B",
		name: "Op 2",
		number: 2,
		targetQuantity: 200,
		organizationId: 1,
		status: "released",
	},
	{
		key: "op3",
		workOrderRef: "WO-003",
		partNo: "PART-C",
		name: "Op 3",
		number: 3,
		targetQuantity: 300,
		organizationId: 1,
		status: "completed",
	},
	{
		key: "op4",
		workOrderRef: "WO-004",
		partNo: "PART-D",
		name: "Op 4",
		number: 4,
		targetQuantity: 400,
		organizationId: 1,
		status: "cancelled",
	},
	{
		key: "op5",
		workOrderRef: "WO-005",
		partNo: "PART-E",
		name: "Op 5",
		number: 5,
		targetQuantity: 500,
		organizationId: 2,
		status: "scheduled",
	},
	{
		key: "op6",
		workOrderRef: "WO-006",
		partNo: "PART-F",
		name: "Op 6",
		number: 6,
		targetQuantity: 600,
		organizationId: 1,
		status: "scheduled",
		hasActiveRun: true,
	},
	{
		key: "op7",
		workOrderRef: "WO-007",
		partNo: "PART-G",
		name: "Op 7",
		number: 7,
		targetQuantity: 700,
		organizationId: 1,
		status: "cancelled",
		hasActiveRun: true,
	},
];

export async function seedFixtures(db: SQL, overrides: SeedOverrides = {}): Promise<SeededIds> {
	const baseDate = overrides.baseDate ?? "2026-07-06T00:00:00.000Z";
	const operations = overrides.operations ?? defaultOperations;
	const ids: SeededIds = {};

	for (const operation of operations) {
		const [row] = (await db`
			INSERT INTO public.scheduled_operations (
				work_order_ref,
				part_no,
				operation_name,
				operation_number,
				target_quantity,
				planned_start_date,
				planned_finish_date,
				estimated_cycle_time_minutes,
				estimated_setup_time_minutes,
				organization_id,
				status
			)
			VALUES (
				${operation.workOrderRef},
				${operation.partNo},
				${operation.name},
				${operation.number},
				${operation.targetQuantity},
				${baseDate},
				${baseDate},
				10,
				5,
				${operation.organizationId},
				${operation.status}
			)
			RETURNING id
		`) as { id: number }[];

		if (!row?.id) {
			throw new Error(`Fixture seeding failed: missing ID for ${operation.key}`);
		}

		ids[operation.key] = row.id;
	}

	for (const operation of operations.filter((item) => item.hasActiveRun)) {
		await db`
			INSERT INTO public.production_runs (
				scheduled_operation_id,
				actual_start_time,
				quantity_produced,
				status,
				operator_id,
				organization_id
			)
			VALUES (
				${ids[operation.key]},
				${baseDate},
				0,
				'active',
				${`operator-${operation.key}`},
				${operation.organizationId}
			)
		`;
	}

	return ids;
}
