import { expect, test } from "bun:test";
import {
	calculateOperationRiskFeatures,
	orchestrateOperationRiskFeatures,
	orchestrateOperationsRiskFeatures,
	type RiskFeatureDependencies,
} from "./computeOperationRiskFeatures.js";

const now = new Date("2026-07-10T08:00:00.000Z");

const healthyCalculationInput = {
	scheduledOperationId: 17,
	targetQuantity: 100,
	plannedStartDate: "2026-07-10T06:00:00.000Z",
	plannedFinishDate: "2026-07-10T20:00:00.000Z",
	estimatedCycleTimeMinutes: 10,
	quantityProduced: 40,
	actualStartTime: "2026-07-10T06:30:00.000Z",
	avgCycleTimeSeconds: 300,
	remainingAvailableHours: 5,
	upstreamBlocked: false,
	unavailabilityRecords: [
		{
			startTime: "2026-07-10T10:00:00.000Z",
			endTime: "2026-07-10T12:00:00.000Z",
		},
	],
	now,
};

test("calculates a healthy operation from observed production data", () => {
	const result = calculateOperationRiskFeatures(healthyCalculationInput);

	expect(result).toMatchObject({
		scheduledOperationId: 17,
		targetQuantity: 100,
		quantityProduced: 40,
		remainingQuantity: 60,
		notStarted: false,
		cycleTimeSource: "observed",
		requiredRate: 12,
		actualRate: 12,
		requiredCycleTimeMinutes: 5,
		currentCycleTimeMinutes: 5,
		paceGapPercent: 0,
		projectedFinishDate: "2026-07-10T13:00:00.000Z",
		hoursShort: 0,
		upstreamBlocked: false,
		upcomingUnavailabilityHours: 2,
	});
});

test("reports a capacity shortfall without assigning a severity", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		remainingAvailableHours: 3,
		upstreamBlocked: true,
	});

	expect(result.requiredRate).toBe(20);
	expect(result.actualRate).toBe(12);
	expect(result.hoursShort).toBe(2);
	expect(result.upstreamBlocked).toBe(true);
	expect(result.cycleTimeSource).toBe("observed");
	expect(result).not.toHaveProperty("riskLevel");
	expect(result).not.toHaveProperty("riskScore");
	expect(result).not.toHaveProperty("riskFactors");
});

test("past planned start with no run preserves the OTD-08 null behavior", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		actualStartTime: null,
	});

	expect(result.notStarted).toBe(true);
	expect(result.cycleTimeSource).toBe("observed");
	expect(result.requiredRate).toBeNull();
	expect(result.actualRate).toBeNull();
	expect(result.projectedFinishDate).toBeNull();
	expect(result.hoursShort).toBeNull();
});

test("future planned start with no run is not marked as not started", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		plannedStartDate: "2026-07-11T08:00:00.000Z",
		actualStartTime: null,
		avgCycleTimeSeconds: null,
	});

	expect(result.notStarted).toBe(false);
	expect(result.cycleTimeSource).toBe("estimated");
	expect(result.requiredRate).toBe(12);
	expect(result.actualRate).toBe(6);
	expect(result.projectedFinishDate).toBe("2026-07-10T18:00:00.000Z");
	expect(result.hoursShort).toBe(5);
});

test("missing observed cycle time falls back to the scheduled estimate", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		avgCycleTimeSeconds: null,
	});

	expect(result.notStarted).toBe(false);
	expect(result.cycleTimeSource).toBe("estimated");
	expect(result.requiredRate).toBe(12);
	expect(result.actualRate).toBe(6);
	expect(result.projectedFinishDate).toBe("2026-07-10T18:00:00.000Z");
	expect(result.hoursShort).toBe(5);
});

test("uses qualified historical cycle evidence before the scheduled estimate", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		avgCycleTimeSeconds: null,
		historicalCycle: {
			cycleTimeMinutes: 6,
			sampleSize: 18,
			completedOperationSampleSize: 4,
			sourceRecords: ["part_events.scheduled_operation_id"],
		},
	});
	expect(result.projectionCycleSource).toBe("historical");
	expect(result.actualRate).toBe(10);
	expect(result.historicalFallback?.sampleSize).toBe(18);
	expect(result.provenance?.sourceRecords).toContain("part_events.scheduled_operation_id");
});

test("withholds projection when observed and historical cycles are absent and plan is unsafe", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		avgCycleTimeSeconds: null,
		planValidation: {
			status: "unit_uncertain",
			projectionAllowedFromPlan: false,
			plannedWindowHours: 14,
			impliedLoadHours: 1_000,
			checks: [],
			sourceRecords: ["scheduled_operations.id=17"],
			queryVersion: "operation-plan-values-v1",
		},
	});
	expect(result.projectionCycleSource).toBe("unavailable");
	expect(result.actualRate).toBeNull();
	expect(result.projectedFinishDate).toBeNull();
	expect(result.hoursShort).toBeNull();
	expect(result.projectionBlockedReason).toContain("no validated observed or historical cycle");
});

test("sums only unavailability overlapping now through the deadline", () => {
	const result = calculateOperationRiskFeatures({
		...healthyCalculationInput,
		unavailabilityRecords: [
			{
				startTime: "2026-07-10T06:00:00.000Z",
				endTime: "2026-07-10T09:00:00.000Z",
			},
			{
				startTime: "2026-07-10T19:00:00.000Z",
				endTime: "2026-07-10T22:00:00.000Z",
			},
			{
				startTime: "2026-07-11T08:00:00.000Z",
				endTime: "2026-07-11T10:00:00.000Z",
			},
		],
	});

	expect(result.upcomingUnavailabilityHours).toBe(2);
});

function createDependencies(
	overrides: Partial<RiskFeatureDependencies> = {},
): RiskFeatureDependencies {
	return {
		getOpenOperations: async () => ({
			operations: [
				{
					id: 17,
					workOrderRef: "WO-17",
					operationNumber: 20,
					targetQuantity: 100,
					plannedStartDate: "2026-07-10T06:00:00.000Z",
					plannedFinishDate: "2026-07-10T20:00:00.000Z",
					estimatedCycleTimeMinutes: 10,
					assignedMachineId: 42,
				},
			],
		}),
		getOperationProgress: async () => ({
			quantityProduced: 40,
			actualStartTime: "2026-07-10T06:30:00.000Z",
			avgCycleTimeSeconds: 300,
			actualDowntimeMinutes: 0,
			setupDurationMinutes: 0,
			productionDurationMinutes: 0,
			reworkDurationMinutes: 0,
			spindleTimeMinutes: 0,
			cuttingTimeMinutes: 0,
			activeRunIds: [],
			dataQualityIssues: [],
		}),
		getRemainingCapacity: async () => ({ remainingAvailableHours: 5 }),
		getUpstreamChainStatus: async () => ({ isBlocked: false }),
		getUpcomingUnavailability: async () => ({ records: [] }),
		...overrides,
	};
}

test("orchestrates OTD-03 through OTD-06 with operation context", async () => {
	const calls: Record<string, unknown> = {};
	const dependencies = createDependencies({
		getOperationProgress: async (input) => {
			calls.progress = input;
			return {
				quantityProduced: 40,
				actualStartTime: "2026-07-10T06:30:00.000Z",
				avgCycleTimeSeconds: 300,
				actualDowntimeMinutes: 0,
				setupDurationMinutes: 0,
				productionDurationMinutes: 0,
				reworkDurationMinutes: 0,
				spindleTimeMinutes: 0,
				cuttingTimeMinutes: 0,
				activeRunIds: [],
				dataQualityIssues: [],
			};
		},
		getRemainingCapacity: async (input) => {
			calls.capacity = input;
			return { remainingAvailableHours: 5 };
		},
		getUpstreamChainStatus: async (input) => {
			calls.upstream = input;
			return { isBlocked: false };
		},
		getUpcomingUnavailability: async (input) => {
			calls.unavailability = input;
			return { records: [] };
		},
	});

	const result = await orchestrateOperationRiskFeatures(
		{ organizationId: 7, scheduledOperationId: 17 },
		dependencies,
		now,
	);

	expect(calls).toEqual({
		progress: { organizationId: 7, scheduledOperationId: 17 },
		capacity: {
			organizationId: 7,
			machineId: 42,
			fromTime: "2026-07-10T08:00:00.000Z",
			toTime: "2026-07-10T20:00:00.000Z",
		},
		upstream: {
			organizationId: 7,
			workOrderRef: "WO-17",
			operationNumber: 20,
		},
		unavailability: {
			organizationId: 7,
			machineId: 42,
			windowEnd: "2026-07-10T20:00:00.000Z",
		},
	});
	expect(result.scheduledOperationId).toBe(17);
	expect(result.cycleTimeSource).toBe("observed");
});

test("rejects operations that are not in the open-operation result", async () => {
	const dependencies = createDependencies({
		getOpenOperations: async () => ({ operations: [] }),
	});

	expect(
		orchestrateOperationRiskFeatures(
			{ organizationId: 7, scheduledOperationId: 99 },
			dependencies,
			now,
		),
	).rejects.toThrow("Scheduled operation 99 is not open for organization 7");
});

test("rejects an open operation without an assigned machine", async () => {
	const dependencies = createDependencies({
		getOpenOperations: async () => ({
			operations: [
				{
					id: 17,
					workOrderRef: "WO-17",
					operationNumber: 20,
					targetQuantity: 100,
					plannedStartDate: "2026-07-10T06:00:00.000Z",
					plannedFinishDate: "2026-07-10T20:00:00.000Z",
					estimatedCycleTimeMinutes: 10,
					assignedMachineId: null,
				},
			],
		}),
	});

	expect(
		orchestrateOperationRiskFeatures(
			{ organizationId: 7, scheduledOperationId: 17 },
			dependencies,
			now,
		),
	).rejects.toThrow("Scheduled operation 17 has no assigned machine");
});

test("batch orchestration loads open operations once and returns partial errors", async () => {
	let openOperationCalls = 0;
	const dependencies = createDependencies({
		getOpenOperations: async () => {
			openOperationCalls += 1;
			return {
				operations: [
					{
						id: 17,
						workOrderRef: "WO-17",
						operationNumber: 20,
						targetQuantity: 100,
						plannedStartDate: "2026-07-10T06:00:00.000Z",
						plannedFinishDate: "2026-07-10T20:00:00.000Z",
						estimatedCycleTimeMinutes: 10,
						assignedMachineId: 42,
					},
					{
						id: 18,
						workOrderRef: "WO-18",
						operationNumber: 30,
						targetQuantity: 100,
						plannedStartDate: "2026-07-10T06:00:00.000Z",
						plannedFinishDate: "2026-07-10T20:00:00.000Z",
						estimatedCycleTimeMinutes: 10,
						assignedMachineId: null,
					},
				],
			};
		},
	});

	const result = await orchestrateOperationsRiskFeatures(
		{ organizationId: 7, scheduledOperationIds: [17, 99, 18] },
		dependencies,
		now,
		2,
	);

	expect(openOperationCalls).toBe(1);
	expect(result.features.map((feature) => feature.scheduledOperationId)).toEqual([17]);
	expect(result.errors).toEqual([
		{
			scheduledOperationId: 99,
			error: "Scheduled operation 99 is not open for organization 7",
		},
		{
			scheduledOperationId: 18,
			error: "Scheduled operation 18 has no assigned machine",
		},
	]);
});

test("batch orchestration respects its operation concurrency limit", async () => {
	let active = 0;
	let maximumActive = 0;
	const operations = Array.from({ length: 5 }, (_, index) => ({
		id: index + 1,
		workOrderRef: `WO-${index + 1}`,
		operationNumber: index + 1,
		targetQuantity: 100,
		plannedStartDate: "2026-07-10T06:00:00.000Z",
		plannedFinishDate: "2026-07-10T20:00:00.000Z",
		estimatedCycleTimeMinutes: 10,
		assignedMachineId: index + 1,
	}));
	const dependencies = createDependencies({
		getOpenOperations: async () => ({ operations }),
		getOperationProgress: async () => {
			active += 1;
			maximumActive = Math.max(maximumActive, active);
			await Bun.sleep(10);
			active -= 1;
			return {
				quantityProduced: 40,
				actualStartTime: "2026-07-10T06:30:00.000Z",
				avgCycleTimeSeconds: 300,
				actualDowntimeMinutes: 0,
				setupDurationMinutes: 0,
				productionDurationMinutes: 0,
				reworkDurationMinutes: 0,
				spindleTimeMinutes: 0,
				cuttingTimeMinutes: 0,
				activeRunIds: [],
				dataQualityIssues: [],
			};
		},
	});

	const result = await orchestrateOperationsRiskFeatures(
		{ organizationId: 7, scheduledOperationIds: operations.map((operation) => operation.id) },
		dependencies,
		now,
		2,
	);

	expect(result.features).toHaveLength(5);
	expect(maximumActive).toBeLessThanOrEqual(2);
});
