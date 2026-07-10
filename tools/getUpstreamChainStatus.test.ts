import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client";
import { seedFixtures } from "./fixtures/seed";
import { getUpstreamChainStatus } from "./getUpstreamChainStatus";

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");

	await seedFixtures(getDb());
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

test("first operation in chain returns not blocked", async () => {
	const result = await getUpstreamChainStatus.run({
		input: { organizationId: 2, workOrderRef: "WO-CHAIN", operationNumber: 10 },
	});

	expect(result.isBlocked).toBe(false);
	expect(result.blockingOperation).toBeNull();
});

test("middle operation with all earlier upstream completed returns not blocked", async () => {
	await getDb().unsafe(`
		UPDATE public.scheduled_operations
		SET status = 'completed'
		WHERE organization_id = 2
			AND work_order_ref = 'WO-CHAIN'
			AND operation_number < 30
	`);

	const result = await getUpstreamChainStatus.run({
		input: { organizationId: 2, workOrderRef: "WO-CHAIN", operationNumber: 30 },
	});

	expect(result.isBlocked).toBe(false);
	expect(result.blockingOperation).toBeNull();
});

test("middle operation with an incomplete predecessor returns blocked", async () => {
	const result = await getUpstreamChainStatus.run({
		input: { organizationId: 2, workOrderRef: "WO-CHAIN", operationNumber: 30 },
	});

	expect(result.isBlocked).toBe(true);
	expect(result.blockingOperation).not.toBeNull();
	expect(result.blockingOperation?.operation_name).toBe("Milling-Setup1");
	expect(result.blockingOperation?.operation_number).toBe(10);
	expect(result.blockingOperation?.status).toBe("released");
});

test("returns the earliest blocking operation when multiple upstream are incomplete", async () => {
	const result = await getUpstreamChainStatus.run({
		input: { organizationId: 2, workOrderRef: "WO-CHAIN", operationNumber: 40 },
	});

	expect(result.isBlocked).toBe(true);
	expect(result.blockingOperation?.operation_name).toBe("Milling-Setup1");
	expect(result.blockingOperation?.operation_number).toBe(10);
	expect(result.blockingOperation?.status).toBe("released");
});
