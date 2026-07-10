import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { getDb } from "../db/client";
import { seedFixtures } from "./fixtures/seed";
import { getOpenOperations } from "./getOpenOperations";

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

async function getRefs(orgId: number): Promise<string[]> {
	const result = await getOpenOperations.run({ input: { organizationId: orgId } });
	return result.operations.map((operation) => operation.workOrderRef);
}

test("applies open operation inclusion rules", async () => {
	const refs = await getRefs(1);

	const expectations = [
		["2263", true],
		["2248", true],
		["20046095", false],
		["20046100", false],
		["3001", false],
		["2250", true],
		["2251", false],
	] as const;

	for (const [ref, expectOpen] of expectations) {
		expect(refs.includes(ref)).toBe(expectOpen);
	}
});

test("returned operations contain required fields", async () => {
	const result = await getOpenOperations.run({ input: { organizationId: 1 } });

	expect(result.count).toBe(3);
	expect(result.operations.length).toBe(3);

	for (const operation of result.operations) {
		expect(operation).toHaveProperty("id");
		expect(typeof operation.id).toBe("number");
		expect(operation).toHaveProperty("workOrderRef");
		expect(typeof operation.workOrderRef).toBe("string");
		expect(operation).toHaveProperty("partNo");
		expect(typeof operation.partNo).toBe("string");
		expect(operation).toHaveProperty("operationName");
		expect(typeof operation.operationName).toBe("string");
		expect(operation).toHaveProperty("operationNumber");
		expect(typeof operation.operationNumber).toBe("number");
		expect(operation).toHaveProperty("targetQuantity");
		expect(typeof operation.targetQuantity).toBe("number");
		expect(operation).toHaveProperty("plannedStartDate");
		expect(typeof operation.plannedStartDate).toBe("string");
		expect(operation).toHaveProperty("plannedFinishDate");
		expect(typeof operation.plannedFinishDate).toBe("string");
		expect(operation).toHaveProperty("estimatedCycleTimeMinutes");
		expect(typeof operation.estimatedCycleTimeMinutes).toBe("number");
		expect(operation).toHaveProperty("assignedMachineId");
	}
});

test("scheduled operation has expected values", async () => {
	const result = await getOpenOperations.run({ input: { organizationId: 1 } });
	const operation = result.operations.find((item) => item.workOrderRef === "2263");

	expect(operation).toBeDefined();
	expect(operation?.partNo).toBe("759");
	expect(operation?.operationName).toBe("Milling");
	expect(operation?.estimatedCycleTimeMinutes).toBe(10);
});
