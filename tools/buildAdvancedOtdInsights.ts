import { OTD_RISK_CALCULATION_VERSION, type OtdRiskSnapshot } from "../state/otdRiskHistory.js";
import type { HistoricalComparableRuns } from "./getHistoricalComparableRuns.js";
import type { MachineContentionContext } from "./getMachineContention.js";

export interface CounterfactualDelayContribution {
	scheduledOperationId: number;
	operationNumber: number;
	currentProjectedFinishDate: string;
	restoredToPlanFinishDate: string;
	recoverableDelayHours: number;
	relationshipConfidence: "low" | "moderate" | "high";
}

export interface FactoryRippleMap {
	drivingScheduledOperationId: number;
	downstreamScheduledOperationIds: number[];
	downstreamOperationNumbers: number[];
	sameMachineOperationIds: number[];
	affectedWorkOrderRefs: string[];
	totalExposedOperations: number;
	relationshipConfidence: "low" | "moderate" | "high";
}

export interface RiskAcceleration {
	previousSnapshotTime: string;
	currentSnapshotTime: string;
	previousLateHours: number;
	currentLateHours: number;
	changeHours: number;
	elapsedHours: number;
	changePerElapsedHour: number;
	direction: "worsening" | "improving" | "stable";
	confidence: "moderate";
}

export interface ProbabilisticFinishWindow {
	plannedFinishDate: string;
	optimisticFinishDate: string;
	mostLikelyFinishDate: string;
	pessimisticFinishDate: string;
	estimatedMissProbabilityPercent: number;
	method: "driver-cycle triangular approximation";
	confidence: "low" | "moderate";
	limitations: string[];
}

export interface ScheduleAssumptionChallenge {
	plannedCycleTimeMinutes: number;
	historicalMedianCycleTimeMinutes: number;
	historicalPercentile25Minutes: number | null;
	plannedCycleShorterThanMedianPercent: number;
	sampleSize: number;
	confidence: "moderate" | "high";
}

function round(value: number, digits = 2): number {
	const factor = 10 ** digits;
	return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function buildFactoryRippleMap(input: {
	drivingScheduledOperationId: number;
	currentWorkOrderRef: string;
	downstreamOperations: Array<{
		scheduledOperationId: number;
		operationNumber: number;
	}>;
	machineContention: MachineContentionContext | null;
	routingConfidence: "low" | "moderate" | "high";
}): FactoryRippleMap {
	const machineOperations = input.machineContention?.overlappingOperations ?? [];
	const downstreamScheduledOperationIds = [
		...new Set(input.downstreamOperations.map((operation) => operation.scheduledOperationId)),
	].toSorted((a, b) => a - b);
	const downstreamOperationNumbers = [
		...new Set(input.downstreamOperations.map((operation) => operation.operationNumber)),
	].toSorted((a, b) => a - b);
	const affectedWorkOrderRefs = [
		...new Set(
			machineOperations
				.map((operation) => operation.workOrderRef)
				.filter((workOrderRef) => workOrderRef !== input.currentWorkOrderRef),
		),
	].toSorted();
	return {
		drivingScheduledOperationId: input.drivingScheduledOperationId,
		downstreamScheduledOperationIds,
		downstreamOperationNumbers,
		sameMachineOperationIds: machineOperations.map((operation) => operation.scheduledOperationId),
		affectedWorkOrderRefs,
		totalExposedOperations: new Set([
			...downstreamScheduledOperationIds,
			...machineOperations.map((operation) => operation.scheduledOperationId),
		]).size,
		relationshipConfidence:
			input.routingConfidence === "high" && machineOperations.length === 0
				? "high"
				: input.routingConfidence === "low"
					? "low"
					: "moderate",
	};
}

export function buildRiskAcceleration(input: {
	workOrderRef: string;
	currentSnapshotTime: string;
	currentLateHours: number | null;
	history: OtdRiskSnapshot[];
}): RiskAcceleration | null {
	if (input.currentLateHours === null) return null;
	const currentMs = new Date(input.currentSnapshotTime).getTime();
	const previous = input.history
		.filter(
			(snapshot) =>
				snapshot.calculationVersion === OTD_RISK_CALCULATION_VERSION &&
				new Date(snapshot.capturedAt).getTime() < currentMs,
		)
		.toSorted((a, b) => new Date(b.capturedAt).getTime() - new Date(a.capturedAt).getTime())
		.find((snapshot) => snapshot.items.some((item) => item.workOrderRef === input.workOrderRef));
	const previousItem = previous?.items.find((item) => item.workOrderRef === input.workOrderRef);
	if (!previous || previousItem?.projectedLateHours === null || previousItem === undefined) {
		return null;
	}
	const elapsedHours = (currentMs - new Date(previous.capturedAt).getTime()) / 3_600_000;
	if (!Number.isFinite(elapsedHours) || elapsedHours < 0.25) return null;
	const changeHours = input.currentLateHours - previousItem.projectedLateHours;
	const changePerElapsedHour = changeHours / elapsedHours;
	return {
		previousSnapshotTime: previous.capturedAt,
		currentSnapshotTime: input.currentSnapshotTime,
		previousLateHours: previousItem.projectedLateHours,
		currentLateHours: input.currentLateHours,
		changeHours: round(changeHours),
		elapsedHours: round(elapsedHours),
		changePerElapsedHour: round(changePerElapsedHour),
		direction: changeHours > 0.25 ? "worsening" : changeHours < -0.25 ? "improving" : "stable",
		confidence: "moderate",
	};
}

function triangularCdf(value: number, low: number, mode: number, high: number): number {
	if (value <= low) return 0;
	if (value >= high) return 1;
	if (mode <= low || mode >= high) {
		return (value - low) / (high - low);
	}
	if (value <= mode) {
		return (value - low) ** 2 / ((high - low) * (mode - low));
	}
	return 1 - (high - value) ** 2 / ((high - low) * (high - mode));
}

export function buildProbabilisticFinishWindow(input: {
	plannedFinishDate: string | null;
	projectedFinishDate: string | null;
	remainingQuantity: number;
	selectedCycleTimeMinutes: number | null;
	historical: HistoricalComparableRuns | null;
	routingConfidence: "low" | "moderate" | "high";
}): ProbabilisticFinishWindow | null {
	const history = input.historical;
	if (
		!input.plannedFinishDate ||
		!input.projectedFinishDate ||
		input.selectedCycleTimeMinutes === null ||
		input.selectedCycleTimeMinutes <= 0 ||
		!history ||
		history.confidence === "none" ||
		history.historicalPercentile25Minutes === null ||
		history.historicalMedianCycleTimeMinutes === null ||
		history.historicalPercentile75Minutes === null ||
		input.remainingQuantity <= 0
	) {
		return null;
	}
	const projectedMs = new Date(input.projectedFinishDate).getTime();
	const plannedMs = new Date(input.plannedFinishDate).getTime();
	if (!Number.isFinite(projectedMs) || !Number.isFinite(plannedMs)) return null;
	const selectedCycleTimeMinutes = input.selectedCycleTimeMinutes;
	const finishForCycle = (cycleMinutes: number): number =>
		projectedMs + (cycleMinutes - selectedCycleTimeMinutes) * input.remainingQuantity * 60_000;
	const low = finishForCycle(history.historicalPercentile25Minutes);
	const mode = finishForCycle(history.historicalMedianCycleTimeMinutes);
	const high = finishForCycle(history.historicalPercentile75Minutes);
	const ordered = [low, mode, high].toSorted((a, b) => a - b);
	const optimistic = ordered[0] ?? projectedMs;
	const likely = ordered[1] ?? projectedMs;
	const pessimistic = ordered[2] ?? projectedMs;
	if (pessimistic <= optimistic) return null;
	const missProbability = 1 - triangularCdf(plannedMs, optimistic, likely, pessimistic);
	return {
		plannedFinishDate: new Date(plannedMs).toISOString(),
		optimisticFinishDate: new Date(optimistic).toISOString(),
		mostLikelyFinishDate: new Date(likely).toISOString(),
		pessimisticFinishDate: new Date(pessimistic).toISOString(),
		estimatedMissProbabilityPercent: round(Math.max(0, Math.min(1, missProbability)) * 100, 1),
		method: "driver-cycle triangular approximation",
		confidence:
			history.confidence === "high" && input.routingConfidence === "high" ? "moderate" : "low",
		limitations: [
			"Models variability in the driving operation's historical cycle distribution only.",
			"Does not invent probabilities for unmeasured downtime, material, quality, or maintenance events.",
			...(input.routingConfidence === "high"
				? []
				: ["Complete routing order is not directly confirmed."]),
		],
	};
}

export function buildScheduleAssumptionChallenge(input: {
	plannedCycleTimeMinutes: number | null;
	historical: HistoricalComparableRuns | null;
}): ScheduleAssumptionChallenge | null {
	const planned = input.plannedCycleTimeMinutes;
	const historical = input.historical;
	if (
		planned === null ||
		planned <= 0 ||
		!historical ||
		historical.historicalMedianCycleTimeMinutes === null ||
		historical.historicalMedianCycleTimeMinutes <= 0 ||
		(historical.confidence !== "moderate" && historical.confidence !== "high")
	) {
		return null;
	}
	const difference =
		((historical.historicalMedianCycleTimeMinutes - planned) /
			historical.historicalMedianCycleTimeMinutes) *
		100;
	if (difference < 20) return null;
	return {
		plannedCycleTimeMinutes: planned,
		historicalMedianCycleTimeMinutes: historical.historicalMedianCycleTimeMinutes,
		historicalPercentile25Minutes: historical.historicalPercentile25Minutes,
		plannedCycleShorterThanMedianPercent: round(difference, 1),
		sampleSize: historical.sampleSize,
		confidence: historical.confidence,
	};
}
