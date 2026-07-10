import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { env } from "../env.js";
import { getDb } from "../db/client";
import { computeOperationRiskFeatures } from "./computeOperationRiskFeatures";
import { getOpenOperations } from "./getOpenOperations";
import { getRemainingCapacity } from "./getRemainingCapacity";
import { getUpstreamChainStatus } from "./getUpstreamChainStatus";
import { getUpcomingUnavailability } from "./getUpcomingUnavailability";
import { seedOtd19RiskDriverFixtures } from "./fixtures/seed-otd19";

process.env.DATABASE_URL =
	process.env.DATABASE_URL ??
	`postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE}`;

let ids: Awaited<ReturnType<typeof seedOtd19RiskDriverFixtures>>;

beforeAll(async () => {
	await getDb().unsafe(await Bun.file("tools/fixtures/schema.sql").text());
});

beforeEach(async () => {
	await getDb().unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shift_breaks RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.shifts RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.scheduled_operations RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.machines RESTART IDENTITY CASCADE");
	await getDb().unsafe("TRUNCATE TABLE public.organizations RESTART IDENTITY CASCADE");

	ids = await seedOtd19RiskDriverFixtures(getDb());
});

afterAll(async () => {
	await getDb()
		.unsafe("TRUNCATE TABLE public.part_events RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.production_runs RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.machine_unavailabilities RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.shift_breaks RESTART IDENTITY CASCADE")
		.catch(() => {});
	await getDb()
		.unsafe("TRUNCATE TABLE public.shifts RESTART IDENTITY CASCADE")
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

async function findOperation(workOrderRef: string) {
	const result = await getOpenOperations.run({ input: { organizationId: ids.organizationId } });
	const op = result.operations.find((op) => op.workOrderRef === workOrderRef);
	if (!op) {
		throw new Error(`Operation ${workOrderRef} not found`);
	}
	return op;
}

test("behind-pace operation is flagged due to actual rate below required rate", async () => {
	const op = await findOperation("WO-BEHIND-PACE");

	const result = await computeOperationRiskFeatures.run({
		input: {
			operationId: ids.behindPaceOperationId,
			targetQuantity: 100,
			plannedStartDate: op.plannedStartDate,
			plannedFinishDate: op.plannedFinishDate,
			estimatedCycleTimeMinutes: 10,
			status: "released",
			actualStartTime: new Date(Date.now() - 86400000).toISOString(),
			unitsProduced: 10,
			hasActiveRun: true,
			upstreamComplete: true,
		},
	});

	expect(result.riskLevel).not.toBe("none");
	expect(result.riskFactors.some((factor) => factor.includes("below required rate"))).toBe(true);
});

test("unavailability operation has insufficient remaining capacity due to machine downtime", async () => {
	const op = await findOperation("WO-UNAVAILABILITY");

	const remaining = await getRemainingCapacity.run({
		input: {
			organizationId: ids.organizationId,
			machineId: ids.machineUnavailabilityId,
			fromTime: new Date().toISOString(),
			toTime: op.plannedFinishDate,
		},
	});

	const remainingWorkHours = ((200 - 50) * 10) / 60;
	expect(remaining.remainingAvailableHours).toBeLessThan(remainingWorkHours);

	const upcoming = await getUpcomingUnavailability.run({
		input: {
			organizationId: ids.organizationId,
			machineId: ids.machineUnavailabilityId,
			windowEnd: op.plannedFinishDate,
		},
	});
	expect(upcoming.records.length).toBeGreaterThan(0);
});

test("upstream-blocked operation is flagged because earlier operation is incomplete", async () => {
	const op = await findOperation("WO-UPSTREAM-BLOCK");

	const upstreamStatus = await getUpstreamChainStatus.run({
		input: {
			organizationId: ids.organizationId,
			workOrderRef: "WO-UPSTREAM-BLOCK",
			operationNumber: 20,
		},
	});

	expect(upstreamStatus.isBlocked).toBe(true);
	expect(upstreamStatus.blockingOperation).toMatchObject({ operation_number: 10 });

	const result = await computeOperationRiskFeatures.run({
		input: {
			operationId: ids.upstreamOperation20Id,
			targetQuantity: 50,
			plannedStartDate: op.plannedStartDate,
			plannedFinishDate: op.plannedFinishDate,
			estimatedCycleTimeMinutes: 10,
			status: "released",
			actualStartTime: new Date(Date.now() - 86400000).toISOString(),
			unitsProduced: 13,
			hasActiveRun: true,
			upstreamComplete: false,
		},
	});

	expect(result.riskLevel).not.toBe("none");
	expect(result.riskFactors).toContain("Upstream operations are not all complete");
});

test("healthy control operation is not flagged", async () => {
	const op = await findOperation("WO-HEALTHY");

	const upstreamStatus = await getUpstreamChainStatus.run({
		input: {
			organizationId: ids.organizationId,
			workOrderRef: "WO-HEALTHY",
			operationNumber: 10,
		},
	});
	expect(upstreamStatus.isBlocked).toBe(false);

	const upcoming = await getUpcomingUnavailability.run({
		input: {
			organizationId: ids.organizationId,
			machineId: ids.machineHealthyId,
			windowEnd: op.plannedFinishDate,
		},
	});
	expect(upcoming.records).toHaveLength(0);

	const result = await computeOperationRiskFeatures.run({
		input: {
			operationId: ids.healthyOperationId,
			targetQuantity: 100,
			plannedStartDate: op.plannedStartDate,
			plannedFinishDate: op.plannedFinishDate,
			estimatedCycleTimeMinutes: 10,
			status: "released",
			actualStartTime: new Date(Date.now() - 86400000).toISOString(),
			unitsProduced: 17,
			hasActiveRun: true,
			upstreamComplete: true,
		},
	});

	expect(result.riskLevel).toBe("none");
	expect(result.riskScore).toBe(0);
});

test("seed helper is idempotent", async () => {
	await seedOtd19RiskDriverFixtures(getDb());

	const [org] = await getDb()`
		SELECT id FROM public.organizations WHERE slug = 'otd-19-risk-driver-demo'
	`;
	expect(org).toBeDefined();

	const [operationCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.scheduled_operations
		WHERE organization_id = ${org.id}
	`;
	expect(operationCount.count).toBe(5);

	const [runCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.production_runs
		WHERE organization_id = ${org.id}
	`;
	expect(runCount.count).toBe(4);

	const [unavailabilityCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.machine_unavailabilities
		WHERE organization_id = ${org.id}
	`;
	expect(unavailabilityCount.count).toBe(1);

	const [orgCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.organizations
		WHERE slug = 'otd-19-risk-driver-demo'
	`;
	expect(orgCount.count).toBe(1);
});
