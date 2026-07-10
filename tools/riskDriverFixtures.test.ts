import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { env } from "../env.js";
import { getDb } from "../db/client";
import { computeOperationRiskFeatures } from "./computeOperationRiskFeatures";
import { seedRiskDriverFixtures } from "./fixtures/seedRiskDriverFixtures";

process.env.DATABASE_URL =
	process.env.DATABASE_URL ??
	`postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE}`;

let ids: Awaited<ReturnType<typeof seedRiskDriverFixtures>>;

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

	ids = await seedRiskDriverFixtures(getDb());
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

test("behind-pace operation produces a pace-shortfall risk signal", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			organizationId: ids.organizationId,
			scheduledOperationId: ids.behindPaceOperationId,
		},
	});

	expect(result.cycleTimeSource).toBe("observed");
	expect(result.actualRate).toBe(2);
	expect(result.hoursShort).toBeGreaterThan(2);
	expect(result.upstreamBlocked).toBe(false);
	expect(result.upcomingUnavailabilityHours).toBe(0);
});

test("unavailability operation produces shortfall and downtime risk signals", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			organizationId: ids.organizationId,
			scheduledOperationId: ids.unavailabilityOperationId,
		},
	});

	expect(result.hoursShort).toBeGreaterThan(0);
	expect(result.upcomingUnavailabilityHours).toBeGreaterThan(0);
	expect(result.upstreamBlocked).toBe(false);
});

test("upstream-blocked operation is flagged because earlier operation is incomplete", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			organizationId: ids.organizationId,
			scheduledOperationId: ids.upstreamOperation20Id,
		},
	});

	expect(result.upstreamBlocked).toBe(true);
});

test("healthy control operation is not flagged", async () => {
	const result = await computeOperationRiskFeatures.run({
		input: {
			organizationId: ids.organizationId,
			scheduledOperationId: ids.healthyOperationId,
		},
	});

	expect(result.notStarted).toBe(false);
	expect(result.hoursShort).toBe(0);
	expect(result.upstreamBlocked).toBe(false);
	expect(result.upcomingUnavailabilityHours).toBe(0);
});

test("seed helper is idempotent", async () => {
	await seedRiskDriverFixtures(getDb());

	const [org] = await getDb()`
		SELECT id FROM public.organizations WHERE slug = 'otd-19-risk-driver-demo'
	`;
	expect(org).toBeDefined();
	if (!org) throw new Error("Expected risk-driver fixture organization");

	const [operationCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.scheduled_operations
		WHERE organization_id = ${org.id}
	`;
	if (!operationCount) throw new Error("Expected scheduled operation count");
	expect(operationCount.count).toBe(5);

	const [runCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.production_runs
		WHERE organization_id = ${org.id}
	`;
	if (!runCount) throw new Error("Expected production run count");
	expect(runCount.count).toBe(4);

	const [unavailabilityCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.machine_unavailabilities
		WHERE organization_id = ${org.id}
	`;
	if (!unavailabilityCount) throw new Error("Expected unavailability count");
	expect(unavailabilityCount.count).toBe(1);

	const [partEventCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.part_events
		WHERE organization_id = 'otd-19-risk-driver-demo'
	`;
	if (!partEventCount) throw new Error("Expected part event count");
	expect(partEventCount.count).toBe(1);

	const [orgCount] = await getDb()`
		SELECT COUNT(*)::int AS count
		FROM public.organizations
		WHERE slug = 'otd-19-risk-driver-demo'
	`;
	if (!orgCount) throw new Error("Expected organization count");
	expect(orgCount.count).toBe(1);
});
