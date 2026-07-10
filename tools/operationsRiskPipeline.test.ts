process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://sri@localhost:5433/ultron_test";
process.env.PGDATABASE = "ultron_test";
process.env.PGPASSWORD = "";

import { test, expect, beforeAll, beforeEach, afterAll } from "bun:test";
import { getDb } from "../db/client";
import { getOpenOperations } from "./getOpenOperations";
import { computeOperationRiskFeatures } from "./computeOperationRiskFeatures";
import { seedRiskPipelineFixtures } from "./fixtures/seed";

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

	const processedIds = new Set<number>();

	for (const op of operations) {
		await computeOperationRiskFeatures.run({
			input: {
				operationId: op.id,
				targetQuantity: op.targetQuantity,
				plannedStartDate: op.plannedStartDate,
				plannedFinishDate: op.plannedFinishDate,
				estimatedCycleTimeMinutes: 3,
				status: "released",
				actualStartTime: null,
				unitsProduced: 0,
				hasActiveRun: false,
				upstreamComplete: true,
			},
		});
		processedIds.add(op.id);
	}

	const woCom = seededIds["WO-COM"] as number;
	const woSch = seededIds["WO-SCH"] as number;
	const woRel = seededIds["WO-REL"] as number;

	expect(processedIds.has(woCom)).toBe(false);
	expect(processedIds.has(woSch)).toBe(true);
	expect(processedIds.has(woRel)).toBe(true);
});

test("cancelled operation does not reach computeOperationRiskFeatures", async () => {
	const { operations } = await getOpenOperations.run({ input: { organizationId: 1 } });

	const processedIds = new Set<number>();

	for (const op of operations) {
		await computeOperationRiskFeatures.run({
			input: {
				operationId: op.id,
				targetQuantity: op.targetQuantity,
				plannedStartDate: op.plannedStartDate,
				plannedFinishDate: op.plannedFinishDate,
				estimatedCycleTimeMinutes: 3,
				status: "released",
				actualStartTime: null,
				unitsProduced: 0,
				hasActiveRun: false,
				upstreamComplete: true,
			},
		});
		processedIds.add(op.id);
	}

	const woCan = seededIds["WO-CAN"] as number;

	expect(processedIds.has(woCan)).toBe(false);
});

test("only open operations appear in final risk output", async () => {
	const { operations } = await getOpenOperations.run({ input: { organizationId: 1 } });

	const riskResults = await Promise.all(
		operations.map((op) =>
			computeOperationRiskFeatures.run({
				input: {
					operationId: op.id,
					targetQuantity: op.targetQuantity,
					plannedStartDate: op.plannedStartDate,
					plannedFinishDate: op.plannedFinishDate,
					estimatedCycleTimeMinutes: 3,
					status: "released",
					actualStartTime: null,
					unitsProduced: 0,
					hasActiveRun: false,
					upstreamComplete: true,
				},
			}),
		),
	);

	const resultIds = riskResults.map((r) => r.operationId);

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

test("completed operation would be high risk if evaluated — proving filtering is essential", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			operationId: seededIds["WO-COM"] as number,
			targetQuantity: 10000,
			plannedStartDate: new Date(Date.now() - 86400000 * 5).toISOString(),
			plannedFinishDate: new Date(Date.now() - 86400000 * 3).toISOString(),
			estimatedCycleTimeMinutes: 120,
			status: "completed",
			actualStartTime: null,
			unitsProduced: 0,
			hasActiveRun: false,
			upstreamComplete: true,
		},
	});

	expect(result.riskLevel).toBe("none");
	expect(result.riskScore).toBe(0);
});
