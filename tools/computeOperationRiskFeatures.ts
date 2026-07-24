import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getOpenOperations } from "./getOpenOperations.js";
import { getOperationProgress } from "./getOperationProgress.js";
import type { CapacityCalendarEvidence } from "./getRemainingCapacity.js";
import { getRemainingCapacity } from "./getRemainingCapacity.js";
import { getUpcomingUnavailability } from "./getUpcomingUnavailability.js";
import { getUpstreamChainStatus } from "./getUpstreamChainStatus.js";

export interface OpenOperation {
	id: number;
	workOrderRef: string;
	operationNumber: number;
	targetQuantity: number;
	plannedStartDate: string;
	plannedFinishDate: string;
	estimatedCycleTimeMinutes: number;
	estimatedSetupTimeMinutes?: number;
	assignedMachineId: number | null;
}

interface OperationProgress {
	quantityProduced: number;
	actualDowntimeMinutes?: number;
	actualStartTime: string | null;
	avgCycleTimeSeconds: number | null;
	setupDurationMinutes?: number;
	productionDurationMinutes?: number;
	reworkDurationMinutes?: number;
	spindleTimeMinutes?: number;
	cuttingTimeMinutes?: number;
	activeRunIds?: number[];
	dataQualityIssues?: string[];
}

interface UnavailabilityRecord {
	startTime: string;
	endTime: string;
}

export interface OperationRiskFeatures {
	scheduledOperationId: number;
	targetQuantity?: number;
	quantityProduced?: number;
	remainingQuantity?: number;
	actualStartTime?: string | null;
	actualDowntimeMinutes?: number;
	setupDurationMinutes?: number;
	productionDurationMinutes?: number;
	reworkDurationMinutes?: number;
	spindleTimeMinutes?: number;
	cuttingTimeMinutes?: number;
	activeRunIds?: number[];
	dataQualityIssues?: string[];
	notStarted: boolean;
	cycleTimeSource: "observed" | "estimated";
	requiredRate: number | null;
	actualRate: number | null;
	requiredCycleTimeMinutes?: number | null;
	currentCycleTimeMinutes?: number | null;
	paceGapPercent?: number | null;
	remainingAvailableHours?: number;
	capacityCalendarEvidence?: CapacityCalendarEvidence;
	setupOverrunHours?: number | null;
	projectedFinishDate: string | null;
	hoursShort: number | null;
	upstreamBlocked: boolean;
	upcomingUnavailabilityHours: number;
}

export interface OperationRiskFeatureError {
	scheduledOperationId: number;
	error: string;
}

export interface OperationRiskFeatureBatch {
	organizationId: number;
	features: OperationRiskFeatures[];
	errors: OperationRiskFeatureError[];
}

export interface RiskFeatureDependencies {
	getOpenOperations(input: { organizationId: number }): Promise<{ operations: OpenOperation[] }>;
	getOperationProgress(input: {
		organizationId: number;
		scheduledOperationId: number;
	}): Promise<OperationProgress>;
	getRemainingCapacity(input: {
		organizationId: number;
		machineId: number;
		fromTime: string;
		toTime: string;
	}): Promise<{
		remainingAvailableHours: number;
		calendarEvidence?: CapacityCalendarEvidence;
	}>;
	getUpstreamChainStatus(input: {
		organizationId: number;
		workOrderRef: string;
		operationNumber: number;
	}): Promise<{ isBlocked: boolean }>;
	getUpcomingUnavailability(input: {
		organizationId: number;
		machineId: number;
		windowEnd: string;
	}): Promise<{ records: UnavailabilityRecord[] }>;
}

interface CalculationInput {
	scheduledOperationId: number;
	targetQuantity: number;
	plannedStartDate: string;
	plannedFinishDate: string;
	estimatedCycleTimeMinutes: number;
	estimatedSetupTimeMinutes?: number;
	quantityProduced: number;
	actualStartTime: string | null;
	avgCycleTimeSeconds: number | null;
	actualDowntimeMinutes?: number;
	setupDurationMinutes?: number;
	productionDurationMinutes?: number;
	reworkDurationMinutes?: number;
	spindleTimeMinutes?: number;
	cuttingTimeMinutes?: number;
	activeRunIds?: number[];
	dataQualityIssues?: string[];
	remainingAvailableHours: number;
	capacityCalendarEvidence?: CapacityCalendarEvidence;
	upstreamBlocked: boolean;
	unavailabilityRecords: UnavailabilityRecord[];
	now: Date;
}

function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

function sumUnavailabilityHours(
	records: UnavailabilityRecord[],
	windowStart: Date,
	windowEnd: Date,
): number {
	if (windowStart >= windowEnd) return 0;

	const totalMilliseconds = records.reduce((total, record) => {
		const recordStart = new Date(record.startTime);
		const recordEnd = new Date(record.endTime);
		const overlapStart = Math.max(windowStart.getTime(), recordStart.getTime());
		const overlapEnd = Math.min(windowEnd.getTime(), recordEnd.getTime());

		return total + Math.max(0, overlapEnd - overlapStart);
	}, 0);

	return roundToTwoDecimals(totalMilliseconds / 3_600_000);
}

export function calculateOperationRiskFeatures(input: CalculationInput): OperationRiskFeatures {
	const plannedStart = new Date(input.plannedStartDate);
	const plannedFinish = new Date(input.plannedFinishDate);
	const remainingQuantity = Math.max(0, input.targetQuantity - input.quantityProduced);
	const notStarted = input.actualStartTime === null && plannedStart < input.now;
	const observedCycleTimeSeconds = input.avgCycleTimeSeconds;
	const hasObservedCycleTime = observedCycleTimeSeconds !== null && observedCycleTimeSeconds > 0;
	const cycleTimeSource: OperationRiskFeatures["cycleTimeSource"] = hasObservedCycleTime
		? "observed"
		: "estimated";
	const cycleTimeSeconds = hasObservedCycleTime
		? observedCycleTimeSeconds
		: input.estimatedCycleTimeMinutes * 60;

	let requiredRate: number | null = null;
	let actualRate: number | null = null;
	let requiredCycleTimeMinutes: number | null = null;
	let currentCycleTimeMinutes: number | null = null;
	let paceGapPercent: number | null = null;
	let projectedFinishDate: string | null = null;
	let hoursShort: number | null = null;

	if (!notStarted) {
		if (remainingQuantity === 0) {
			requiredRate = 0;
		} else if (input.remainingAvailableHours > 0) {
			requiredRate = roundToTwoDecimals(remainingQuantity / input.remainingAvailableHours);
			requiredCycleTimeMinutes = requiredRate > 0 ? roundToTwoDecimals(60 / requiredRate) : null;
		}

		if (cycleTimeSeconds > 0) {
			const unroundedActualRate = 3600 / cycleTimeSeconds;
			const remainingProductionHours = remainingQuantity / unroundedActualRate;

			actualRate = roundToTwoDecimals(unroundedActualRate);
			currentCycleTimeMinutes = roundToTwoDecimals(cycleTimeSeconds / 60);
			if (requiredRate !== null && requiredRate > 0) {
				paceGapPercent = roundToTwoDecimals(
					Math.max(0, ((requiredRate - unroundedActualRate) / requiredRate) * 100),
				);
			}
			projectedFinishDate = new Date(
				input.now.getTime() + remainingProductionHours * 3_600_000,
			).toISOString();
			hoursShort = roundToTwoDecimals(
				Math.max(0, remainingProductionHours - input.remainingAvailableHours),
			);
		}
	}

	return {
		scheduledOperationId: input.scheduledOperationId,
		targetQuantity: input.targetQuantity,
		quantityProduced: input.quantityProduced,
		remainingQuantity,
		actualStartTime: input.actualStartTime,
		actualDowntimeMinutes: input.actualDowntimeMinutes ?? 0,
		setupDurationMinutes: input.setupDurationMinutes ?? 0,
		productionDurationMinutes: input.productionDurationMinutes ?? 0,
		reworkDurationMinutes: input.reworkDurationMinutes ?? 0,
		spindleTimeMinutes: input.spindleTimeMinutes ?? 0,
		cuttingTimeMinutes: input.cuttingTimeMinutes ?? 0,
		activeRunIds: input.activeRunIds ?? [],
		dataQualityIssues: input.dataQualityIssues ?? [],
		notStarted,
		cycleTimeSource,
		requiredRate,
		actualRate,
		requiredCycleTimeMinutes,
		currentCycleTimeMinutes,
		paceGapPercent,
		remainingAvailableHours: input.remainingAvailableHours,
		capacityCalendarEvidence: input.capacityCalendarEvidence,
		setupOverrunHours:
			input.estimatedSetupTimeMinutes !== undefined
				? roundToTwoDecimals(
						Math.max(0, ((input.setupDurationMinutes ?? 0) - input.estimatedSetupTimeMinutes) / 60),
					)
				: null,
		projectedFinishDate,
		hoursShort,
		upstreamBlocked: input.upstreamBlocked,
		upcomingUnavailabilityHours: sumUnavailabilityHours(
			input.unavailabilityRecords,
			input.now,
			plannedFinish,
		),
	};
}

const defaultDependencies: RiskFeatureDependencies = {
	getOpenOperations: async (input) => getOpenOperations.run({ input }),
	getOperationProgress: async (input) => getOperationProgress.run({ input }),
	getRemainingCapacity: async (input) => getRemainingCapacity.run({ input }),
	getUpstreamChainStatus: async (input) => getUpstreamChainStatus.run({ input }),
	getUpcomingUnavailability: async (input) => getUpcomingUnavailability.run({ input }),
};

const DEFAULT_BATCH_CONCURRENCY = 6;

async function mapWithConcurrency<T, R>(
	items: readonly T[],
	concurrency: number,
	mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
	if (items.length === 0) return [];

	const results = new Array<R>(items.length);
	let nextIndex = 0;
	const workerCount = Math.min(Math.max(1, concurrency), items.length);

	async function worker(): Promise<void> {
		while (nextIndex < items.length) {
			const index = nextIndex;
			nextIndex += 1;
			const item = items[index];
			if (item === undefined) continue;
			results[index] = await mapper(item, index);
		}
	}

	await Promise.all(Array.from({ length: workerCount }, () => worker()));
	return results;
}

export async function computeFeaturesForOpenOperation(
	organizationId: number,
	operation: OpenOperation,
	dependencies: RiskFeatureDependencies = defaultDependencies,
	now = new Date(),
): Promise<OperationRiskFeatures> {
	if (operation.assignedMachineId === null) {
		throw new Error(`Scheduled operation ${operation.id} has no assigned machine`);
	}

	const nowIso = now.toISOString();
	const [progress, capacity, upstream, unavailability] = await Promise.all([
		dependencies.getOperationProgress({
			organizationId,
			scheduledOperationId: operation.id,
		}),
		dependencies.getRemainingCapacity({
			organizationId,
			machineId: operation.assignedMachineId,
			fromTime: nowIso,
			toTime: operation.plannedFinishDate,
		}),
		dependencies.getUpstreamChainStatus({
			organizationId,
			workOrderRef: operation.workOrderRef,
			operationNumber: operation.operationNumber,
		}),
		dependencies.getUpcomingUnavailability({
			organizationId,
			machineId: operation.assignedMachineId,
			windowEnd: operation.plannedFinishDate,
		}),
	]);

	return calculateOperationRiskFeatures({
		scheduledOperationId: operation.id,
		targetQuantity: operation.targetQuantity,
		plannedStartDate: operation.plannedStartDate,
		plannedFinishDate: operation.plannedFinishDate,
		estimatedCycleTimeMinutes: operation.estimatedCycleTimeMinutes,
		estimatedSetupTimeMinutes: operation.estimatedSetupTimeMinutes,
		quantityProduced: progress.quantityProduced,
		actualStartTime: progress.actualStartTime,
		avgCycleTimeSeconds: progress.avgCycleTimeSeconds,
		actualDowntimeMinutes: progress.actualDowntimeMinutes,
		setupDurationMinutes: progress.setupDurationMinutes,
		productionDurationMinutes: progress.productionDurationMinutes,
		reworkDurationMinutes: progress.reworkDurationMinutes,
		spindleTimeMinutes: progress.spindleTimeMinutes,
		cuttingTimeMinutes: progress.cuttingTimeMinutes,
		activeRunIds: progress.activeRunIds,
		dataQualityIssues: progress.dataQualityIssues,
		remainingAvailableHours: capacity.remainingAvailableHours,
		capacityCalendarEvidence: capacity.calendarEvidence,
		upstreamBlocked: upstream.isBlocked,
		unavailabilityRecords: unavailability.records,
		now,
	});
}

export async function computeRiskFeaturesForOpenOperations(
	input: { organizationId: number; operations: OpenOperation[] },
	dependencies: RiskFeatureDependencies = defaultDependencies,
	now = new Date(),
	concurrency = DEFAULT_BATCH_CONCURRENCY,
): Promise<OperationRiskFeatureBatch> {
	const settled = await mapWithConcurrency(
		input.operations,
		concurrency,
		async (
			operation,
		): Promise<{ feature: OperationRiskFeatures } | { error: OperationRiskFeatureError }> => {
			try {
				return {
					feature: await computeFeaturesForOpenOperation(
						input.organizationId,
						operation,
						dependencies,
						now,
					),
				};
			} catch (error) {
				return {
					error: {
						scheduledOperationId: operation.id,
						error: error instanceof Error ? error.message : String(error),
					},
				};
			}
		},
	);

	const features: OperationRiskFeatures[] = [];
	const errors: OperationRiskFeatureError[] = [];
	for (const entry of settled) {
		if ("feature" in entry) features.push(entry.feature);
		else errors.push(entry.error);
	}

	return { organizationId: input.organizationId, features, errors };
}

export async function orchestrateOperationsRiskFeatures(
	input: { organizationId: number; scheduledOperationIds: number[] },
	dependencies: RiskFeatureDependencies = defaultDependencies,
	now = new Date(),
	concurrency = DEFAULT_BATCH_CONCURRENCY,
): Promise<OperationRiskFeatureBatch> {
	const { operations } = await dependencies.getOpenOperations({
		organizationId: input.organizationId,
	});
	const operationsById = new Map(operations.map((operation) => [operation.id, operation]));
	const selectedOperations: OpenOperation[] = [];
	const selectionErrors: OperationRiskFeatureError[] = [];

	for (const scheduledOperationId of input.scheduledOperationIds) {
		const operation = operationsById.get(scheduledOperationId);
		if (operation) selectedOperations.push(operation);
		else {
			selectionErrors.push({
				scheduledOperationId,
				error: `Scheduled operation ${scheduledOperationId} is not open for organization ${input.organizationId}`,
			});
		}
	}

	const computed = await computeRiskFeaturesForOpenOperations(
		{ organizationId: input.organizationId, operations: selectedOperations },
		dependencies,
		now,
		concurrency,
	);

	return {
		...computed,
		errors: [...selectionErrors, ...computed.errors],
	};
}

export async function orchestrateOperationRiskFeatures(
	input: { organizationId: number; scheduledOperationId: number },
	dependencies: RiskFeatureDependencies = defaultDependencies,
	now = new Date(),
): Promise<OperationRiskFeatures> {
	const result = await orchestrateOperationsRiskFeatures(
		{
			organizationId: input.organizationId,
			scheduledOperationIds: [input.scheduledOperationId],
		},
		dependencies,
		now,
		1,
	);
	const feature = result.features[0];
	if (feature) return feature;
	throw new Error(result.errors[0]?.error ?? "Operation risk feature computation failed");
}

export const computeOperationRiskFeatures = defineTool({
	name: "computeOperationRiskFeatures",
	description:
		"Collects deterministic delivery-risk features for one open scheduled operation without assigning a risk verdict or severity.",
	input: v.object({
		organizationId: v.number(),
		scheduledOperationId: v.number(),
	}),
	output: v.object({
		scheduledOperationId: v.number(),
		notStarted: v.boolean(),
		cycleTimeSource: v.union([v.literal("observed"), v.literal("estimated")]),
		requiredRate: v.nullable(v.number()),
		actualRate: v.nullable(v.number()),
		projectedFinishDate: v.nullable(v.string()),
		hoursShort: v.nullable(v.number()),
		upstreamBlocked: v.boolean(),
		upcomingUnavailabilityHours: v.number(),
	}),
	async run({ input }) {
		return orchestrateOperationRiskFeatures(input);
	},
});

export const computeOperationsRiskFeatures = defineTool({
	name: "computeOperationsRiskFeatures",
	description:
		"Collects deterministic delivery-risk features for multiple open scheduled operations in one organization. Loads open operations once, uses bounded concurrency, preserves successful result ordering, and returns per-operation errors in-band.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		scheduledOperationIds: v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
	}),
	output: v.object({
		organizationId: v.number(),
		features: v.array(
			v.object({
				scheduledOperationId: v.number(),
				notStarted: v.boolean(),
				cycleTimeSource: v.union([v.literal("observed"), v.literal("estimated")]),
				requiredRate: v.nullable(v.number()),
				actualRate: v.nullable(v.number()),
				projectedFinishDate: v.nullable(v.string()),
				hoursShort: v.nullable(v.number()),
				upstreamBlocked: v.boolean(),
				upcomingUnavailabilityHours: v.number(),
			}),
		),
		errors: v.array(
			v.object({
				scheduledOperationId: v.number(),
				error: v.string(),
			}),
		),
	}),
	async run({ input }) {
		return orchestrateOperationsRiskFeatures(input);
	},
});
