process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sri@localhost:5433/ultron_test";
process.env.PGDATABASE = "ultron_test";
process.env.PGPASSWORD = "";

import { test, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { getDb } from "../db/client";
import { getOpenOperations } from "./getOpenOperations";

beforeAll(async () => {
	await getDb().unsafe(`
    CREATE TABLE IF NOT EXISTS public.scheduled_operations (
      id SERIAL PRIMARY KEY,
      work_order_ref TEXT NOT NULL,
      part_no TEXT NOT NULL,
      operation_name TEXT NOT NULL,
      operation_number INTEGER NOT NULL,
      target_quantity INTEGER NOT NULL,
      planned_start_date TIMESTAMPTZ NOT NULL,
      planned_finish_date TIMESTAMPTZ NOT NULL,
      estimated_cycle_time_minutes INTEGER NOT NULL,
      estimated_setup_time_minutes INTEGER NOT NULL,
      assigned_machine_id INTEGER,
      organization_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      rework BOOLEAN NOT NULL DEFAULT false,
      erp_machine_no TEXT,
      nc_program_name TEXT,
      nc_program_key TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

	await getDb().unsafe(`
    CREATE TABLE IF NOT EXISTS public.production_runs (
      id SERIAL PRIMARY KEY,
      scheduled_operation_id INTEGER NOT NULL,
      actual_start_time TIMESTAMPTZ NOT NULL,
      actual_end_time TIMESTAMPTZ,
      quantity_produced INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      operator_id TEXT NOT NULL,
      organization_id INTEGER NOT NULL,
      total_downtime_minutes INTEGER NOT NULL DEFAULT 0,
      actual_downtime_minutes INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");

	const baseDate = "2026-07-06T00:00:00.000Z";

	const ops = (await getDb().unsafe(
		`
    INSERT INTO public.scheduled_operations
      (work_order_ref, part_no, operation_name, operation_number, target_quantity,
       planned_start_date, planned_finish_date, estimated_cycle_time_minutes,
       estimated_setup_time_minutes, organization_id, status)
    VALUES
      ('WO-001', 'PART-A', 'Op 1', 1, 100,
       $1, $2, 10, 5, 1, 'scheduled'),
      ('WO-002', 'PART-B', 'Op 2', 2, 200,
       $3, $4, 10, 5, 1, 'released'),
      ('WO-003', 'PART-C', 'Op 3', 3, 300,
       $5, $6, 10, 5, 1, 'completed'),
      ('WO-004', 'PART-D', 'Op 4', 4, 400,
       $7, $8, 10, 5, 1, 'cancelled'),
      ('WO-005', 'PART-E', 'Op 5', 5, 500,
       $9, $10, 10, 5, 2, 'scheduled'),
      ('WO-006', 'PART-F', 'Op 6', 6, 600,
       $11, $12, 10, 5, 1, 'scheduled'),
      ('WO-007', 'PART-G', 'Op 7', 7, 700,
       $13, $14, 10, 5, 1, 'cancelled')
    RETURNING id
  `,
		[
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
			baseDate,
		],
	)) as { id: number }[];

	const op6 = ops[5];
	const op7 = ops[6];
	if (!op6?.id || !op7?.id) {
		throw new Error("Fixture seeding failed: missing operation IDs");
	}

	await getDb().unsafe(
		`
    INSERT INTO public.production_runs
      (scheduled_operation_id, actual_start_time, quantity_produced, status,
       operator_id, organization_id)
    VALUES
      ($1, $2, 0, 'active', 'op-001', 1),
      ($3, $4, 0, 'active', 'op-002', 1)
  `,
		[op6.id, baseDate, op7.id, baseDate],
	);
});

afterAll(async () => {
	await getDb()
		.unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE")
		.catch(() => {});
});

async function getRefs(orgId: number): Promise<string[]> {
	const rows = await getOpenOperations.run({ input: { organizationId: orgId } });
	return (rows as { work_order_ref: string }[]).map((r) => r.work_order_ref);
}

test("includes scheduled operations", async () => {
	const refs = await getRefs(1);
	expect(refs).toContain("WO-001");
});

test("includes released operations", async () => {
	const refs = await getRefs(1);
	expect(refs).toContain("WO-002");
});

test("excludes completed operations", async () => {
	const refs = await getRefs(1);
	expect(refs).not.toContain("WO-003");
});

test("excludes cancelled operations", async () => {
	const refs = await getRefs(1);
	expect(refs).not.toContain("WO-004");
});

test("excludes operations from other organizations", async () => {
	const refs = await getRefs(1);
	expect(refs).not.toContain("WO-005");
});

test("includes operation with non-completed production run", async () => {
	const refs = await getRefs(1);
	expect(refs).toContain("WO-006");
});

test("excludes cancelled operation even with active production run", async () => {
	const refs = await getRefs(1);
	expect(refs).not.toContain("WO-007");
});

test("returned rows contain required fields", async () => {
	const rows = (await getOpenOperations.run({ input: { organizationId: 1 } })) as Record<
		string,
		unknown
	>[];

	expect(rows.length).toBeGreaterThan(0);

	for (const row of rows) {
		expect(row).toHaveProperty("id");
		expect(typeof row.id).toBe("number");
		expect(row).toHaveProperty("work_order_ref");
		expect(typeof row.work_order_ref).toBe("string");
		expect(row).toHaveProperty("part_no");
		expect(typeof row.part_no).toBe("string");
		expect(row).toHaveProperty("operation_name");
		expect(typeof row.operation_name).toBe("string");
		expect(row).toHaveProperty("operation_number");
		expect(typeof row.operation_number).toBe("number");
		expect(row).toHaveProperty("target_quantity");
		expect(typeof row.target_quantity).toBe("number");
		expect(row).toHaveProperty("planned_start_date");
		expect(row).toHaveProperty("planned_finish_date");
		expect(row).toHaveProperty("assigned_machine_id");
	}
});

test("returns exact count of 3 operations for org 1 from 7 seeded", async () => {
	const rows = await getOpenOperations.run({ input: { organizationId: 1 } });
	expect((rows as unknown[]).length).toBe(3);
});
