process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sri@localhost:5433/ultron_test";
process.env.PGDATABASE = "ultron_test";
process.env.PGPASSWORD = "";

import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client";
import { seedFixtures } from "./fixtures/seed";
import { getOpenOperations } from "./getOpenOperations";

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await seedFixtures(getDb());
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

test("applies open operation inclusion rules", async () => {
	const refs = await getRefs(1);

	const expectations = [
		["WO-001", true],
		["WO-002", true],
		["WO-003", false],
		["WO-004", false],
		["WO-005", false],
		["WO-006", true],
		["WO-007", false],
	] as const;

	for (const [ref, expectOpen] of expectations) {
		expect(refs.includes(ref)).toBe(expectOpen);
	}
});

test("returned rows contain required fields", async () => {
	const rows = (await getOpenOperations.run({ input: { organizationId: 1 } })) as Record<
		string,
		unknown
	>[];

	expect(rows.length).toBeGreaterThan(0);

	const typedFields = [
		["id", "number"],
		["work_order_ref", "string"],
		["part_no", "string"],
		["operation_name", "string"],
		["operation_number", "number"],
		["target_quantity", "number"],
	] as const;
	const nullableFields = ["planned_start_date", "planned_finish_date", "assigned_machine_id"];

	for (const row of rows) {
		for (const [field, type] of typedFields) {
			expect(row).toHaveProperty(field);
			expect(typeof row[field]).toBe(type);
		}
		for (const field of nullableFields) {
			expect(row).toHaveProperty(field);
		}
	}
});

test("returns exact count of 3 operations for org 1 from 7 seeded", async () => {
	const rows = await getOpenOperations.run({ input: { organizationId: 1 } });
	expect((rows as unknown[]).length).toBe(3);
});
