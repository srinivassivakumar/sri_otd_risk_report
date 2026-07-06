import { test, expect, mock } from "bun:test";
import type { SQL } from "bun";

interface OpRow {
	id: number;
	work_order_ref: string;
	part_no: string;
	operation_name: string;
	operation_number: number;
	target_quantity: number;
	planned_start_date: string;
	planned_finish_date: string;
	assigned_machine_id: number | null;
	status: string;
}

interface PrRow {
	id: number;
	scheduled_operation_id: number;
	status: string;
}

const NOW = "2026-07-06 12:00:00+05:30";
const future = "2026-07-20 17:00:00+05:30";
const past = "2026-06-30 17:00:00+05:30";

function makeFixture(
	overrides: Partial<OpRow> & Pick<OpRow, "id" | "work_order_ref" | "part_no" | "status">,
): OpRow {
	return {
		operation_name: `Op ${overrides.id}`,
		operation_number: overrides.id,
		target_quantity: 100,
		planned_start_date: NOW,
		planned_finish_date: future,
		assigned_machine_id: 1,
		...overrides,
	};
}

const orgId = 42;

const scheduledOp = makeFixture({
	id: 1,
	work_order_ref: "WO-100",
	part_no: "PART-A",
	status: "scheduled",
});

const releasedOp = makeFixture({
	id: 2,
	work_order_ref: "WO-101",
	part_no: "PART-B",
	status: "released",
});

const cancelledOp = makeFixture({
	id: 3,
	work_order_ref: "WO-102",
	part_no: "PART-C",
	status: "cancelled",
});

const completedOp = makeFixture({
	id: 4,
	work_order_ref: "WO-103",
	part_no: "PART-D",
	status: "completed",
	planned_finish_date: past,
});

const activeRunOp = makeFixture({
	id: 5,
	work_order_ref: "WO-104",
	part_no: "PART-E",
	status: "completed",
});

const fixtureOps: OpRow[] = [scheduledOp, releasedOp, cancelledOp, completedOp, activeRunOp];

const fixturePRs: PrRow[] = [{ id: 10, scheduled_operation_id: 5, status: "active" }];

function createMockSql(fixtures: OpRow[]): SQL {
	return ((_strings: TemplateStringsArray, ...values: unknown[]) => {
		const queryOrgId = values.find((v) => typeof v === "number" && v === orgId);
		if (!queryOrgId) {
			return Promise.resolve([]);
		}

		const filtered = fixtures
			.filter((op) => op.status !== "cancelled" && op.status !== "completed")
			.filter((op) => {
				if (op.status === "scheduled" || op.status === "released") return true;
				const pr = fixturePRs.find((p) => p.scheduled_operation_id === op.id);
				return pr !== undefined;
			})
			.map((op) => {
				const pr = fixturePRs.find((p) => p.scheduled_operation_id === op.id);
				return { ...op, pr_id: pr?.id ?? null, pr_status: pr?.status ?? null };
			});

		return Promise.resolve(filtered);
	}) as unknown as SQL;
}

mock.module("../db/client.js", () => ({
	getDb: () => createMockSql(fixtureOps),
}));

const { getOpenOperations } = await import("../tools/getOpenOperations.js");

test("includes scheduled operations", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	const ids = result.operations.map((o) => o.id);
	expect(ids).toContain(scheduledOp.id);
});

test("includes released operations", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	const ids = result.operations.map((o) => o.id);
	expect(ids).toContain(releasedOp.id);
});

test("excludes cancelled operations", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	const ids = result.operations.map((o) => o.id);
	expect(ids).not.toContain(cancelledOp.id);
});

test("excludes completed operations even with active production run", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	const ids = result.operations.map((o) => o.id);
	expect(ids).not.toContain(completedOp.id);
	expect(ids).not.toContain(activeRunOp.id);
});

test("returns correct field shape", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	expect(result.count).toBe(2);

	for (const op of result.operations) {
		expect(op).toHaveProperty("id");
		expect(op).toHaveProperty("workOrderRef");
		expect(op).toHaveProperty("partNo");
		expect(op).toHaveProperty("operationName");
		expect(op).toHaveProperty("operationNumber");
		expect(op).toHaveProperty("targetQuantity");
		expect(op).toHaveProperty("plannedStartDate");
		expect(op).toHaveProperty("plannedFinishDate");
		expect(op).toHaveProperty("assignedMachineId");
	}
});

test("scheduled operation has correct values", async () => {
	const result = await getOpenOperations.run({
		input: { organizationId: orgId },
	});

	const op = result.operations.find((o) => o.id === scheduledOp.id);
	expect(op).toBeDefined();
	expect(op?.workOrderRef).toBe(scheduledOp.work_order_ref);
	expect(op?.partNo).toBe(scheduledOp.part_no);
});
