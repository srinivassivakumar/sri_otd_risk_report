export interface WorkOrderDelayContribution {
	scheduledOperationId: number;
	operationNumber: number;
	processingHours: number;
	waitingHours: number;
	confirmedUnavailabilityHours: number;
	contributionHours: number;
	relationshipConfidence: "high" | "moderate" | "low";
}

export interface WorkOrderDelayBreakdown {
	plannedFinishDate: string;
	calculationTime: string;
	projectedFinishDate: string;
	accumulatedLatenessHours: number;
	futureRoutingExposureHours: number;
	projectedLatenessHours: number;
	operationContributions: WorkOrderDelayContribution[];
	overlapAdjustmentHours: number;
	unattributedHours: number;
	reconciles: boolean;
}

export interface WorkOrderDelayBreakdownInput {
	plannedFinishDate: string;
	calculationTime: string;
	projectedFinishDate: string;
	operationContributions: Array<{
		scheduledOperationId: number;
		operationNumber: number;
		processingHours?: number | null;
		waitingHours?: number | null;
		confirmedUnavailabilityHours?: number | null;
		unavailabilityIncludedInProjectedFinish?: boolean;
		relationshipConfidence: "high" | "moderate" | "low";
	}>;
	operationsAreConfirmedSequential: boolean;
	overlapAdjustmentHours?: number;
	roundingToleranceHours?: number;
}

function round(value: number): number {
	return Math.round((value + Number.EPSILON) * 100) / 100;
}

function positive(value: number | null | undefined): number {
	return Number.isFinite(value) ? Math.max(0, Number(value)) : 0;
}

export function buildWorkOrderDelayBreakdown(
	input: WorkOrderDelayBreakdownInput,
): WorkOrderDelayBreakdown {
	const plannedFinishMs = new Date(input.plannedFinishDate).getTime();
	const calculationMs = new Date(input.calculationTime).getTime();
	const projectedFinishMs = new Date(input.projectedFinishDate).getTime();
	if (![plannedFinishMs, calculationMs, projectedFinishMs].every(Number.isFinite)) {
		throw new Error("Delay breakdown requires valid planned, calculation, and projected dates.");
	}

	const projectedLatenessHours = round(
		Math.max(0, (projectedFinishMs - plannedFinishMs) / 3_600_000),
	);
	const accumulatedLatenessHours = round(
		Math.max(0, (Math.min(calculationMs, projectedFinishMs) - plannedFinishMs) / 3_600_000),
	);
	const operationContributions = input.operationContributions.map((operation) => {
		const processingHours = positive(operation.processingHours);
		const waitingHours = positive(operation.waitingHours);
		const confirmedUnavailabilityHours = positive(operation.confirmedUnavailabilityHours);
		const separatelyCountedUnavailability = operation.unavailabilityIncludedInProjectedFinish
			? 0
			: confirmedUnavailabilityHours;
		return {
			scheduledOperationId: operation.scheduledOperationId,
			operationNumber: operation.operationNumber,
			processingHours: round(processingHours),
			waitingHours: round(waitingHours),
			confirmedUnavailabilityHours: round(confirmedUnavailabilityHours),
			contributionHours: round(processingHours + waitingHours + separatelyCountedUnavailability),
			relationshipConfidence: operation.relationshipConfidence,
		};
	});

	const futureCandidates = operationContributions.map((operation) => operation.contributionHours);
	const futureRoutingExposureHours = round(
		input.operationsAreConfirmedSequential
			? futureCandidates.reduce((sum, value) => sum + value, 0)
			: Math.max(0, ...futureCandidates),
	);
	const overlapAdjustmentHours = round(
		input.overlapAdjustmentHours === undefined
			? Math.max(0, accumulatedLatenessHours + futureRoutingExposureHours - projectedLatenessHours)
			: positive(input.overlapAdjustmentHours),
	);
	const attributedBeforeRemainder = round(
		accumulatedLatenessHours + futureRoutingExposureHours - overlapAdjustmentHours,
	);
	const unattributedHours = round(Math.max(0, projectedLatenessHours - attributedBeforeRemainder));
	const reconciledTotal = round(attributedBeforeRemainder + unattributedHours);
	const tolerance = positive(input.roundingToleranceHours ?? 0.02);

	return {
		plannedFinishDate: new Date(plannedFinishMs).toISOString(),
		calculationTime: new Date(calculationMs).toISOString(),
		projectedFinishDate: new Date(projectedFinishMs).toISOString(),
		accumulatedLatenessHours,
		futureRoutingExposureHours,
		projectedLatenessHours,
		operationContributions,
		overlapAdjustmentHours,
		unattributedHours,
		reconciles: Math.abs(reconciledTotal - projectedLatenessHours) <= tolerance,
	};
}
