process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sri@localhost:5433/ultron_test";
process.env.PGDATABASE = "ultron_test";
process.env.PGPASSWORD = "";

import { test, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { getDb } from "../db/client";
import { computeOperationRiskFeatures } from "./computeOperationRiskFeatures";
import { seedRiskPipelineFixtures } from "./fixtures/seed";
import { getOpenOperations } from "./getOpenOperations";

let seededIds: Record<string, number> = {};

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");

	await getDb().unsafe(`
		INSERT INTO public.organizations (id, name, slug)
		VALUES (1, 'Test Org', 'test-org')
	`);

	seededIds = await seedRiskPipelineFixtures(getDb());
});

afterAll(async () => {
	await getDb()
		.unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE")
		.catch(() => {});
});

test("getOpenOperations returns scheduled and released operations", async () => {
	const result = await getOpenOperations.run({ input: { organizationId: 1 } });
	const refs = result.operations.map((op) => op.workOrderRef);

	expect(refs).toContain("WO-SCH");
	expect(refs).toContain("WO-REL");
});

test("getOpenOperations excludes completed operations", async () => {
	const result = await getOpenOperations.run({ input: { organizationId: 1 } });
	const refs = result.operations.map((op) => op.workOrderRef);

	expect(refs).not.toContain("WO-COM");
});

test("getOpenOperations excludes cancelled operations", async () => {
	const result = await getOpenOperations.run({ input: { organizationId: 1 } });
	const refs = result.operations.map((op) => op.workOrderRef);

	expect(refs).not.toContain("WO-CAN");
});

test("completed operation does not reach computeOperationRiskFeatures", async () => {
	const { operations } = await getOpenOperations.run({ input: { organizationId: 1 } });
	const processedIds = new Set(operations.map((operation) => operation.id));

	const woCom = seededIds["WO-COM"] as number;
	const woSch = seededIds["WO-SCH"] as number;
	const woRel = seededIds["WO-REL"] as number;

	expect(processedIds.has(woCom)).toBe(false);
	expect(processedIds.has(woSch)).toBe(true);
	expect(processedIds.has(woRel)).toBe(true);
});

test("cancelled operation does not reach computeOperationRiskFeatures", async () => {
	const { operations } = await getOpenOperations.run({ input: { organizationId: 1 } });
	const processedIds = new Set(operations.map((operation) => operation.id));

	const woCan = seededIds["WO-CAN"] as number;

	expect(processedIds.has(woCan)).toBe(false);
});

test("only open operations appear in final risk output", async () => {
	const { operations } = await getOpenOperations.run({ input: { organizationId: 1 } });
	const resultIds = operations.map((operation) => operation.id);

	const woSch = seededIds["WO-SCH"] as number;
	const woRel = seededIds["WO-REL"] as number;
	const woCom = seededIds["WO-COM"] as number;
	const woCan = seededIds["WO-CAN"] as number;

	expect(resultIds).toContain(woSch);
	expect(resultIds).toContain(woRel);
	expect(resultIds).not.toContain(woCom);
	expect(resultIds).not.toContain(woCan);
	expect(resultIds.length).toBe(2);
});

test("computeOperationRiskFeatures rejects a completed operation", async () => {
	expect(
		computeOperationRiskFeatures.run({
			input: {
				organizationId: 1,
				scheduledOperationId: seededIds["WO-COM"] as number,
			},
		}),
	).rejects.toThrow("is not open for organization 1");
});
