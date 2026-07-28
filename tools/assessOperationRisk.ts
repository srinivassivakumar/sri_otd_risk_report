import type { OperationRiskFeatures } from "./computeOperationRiskFeatures.js";

export type RiskSeverity = "watch" | "at risk";

export interface RiskAssessment {
	scheduledOperationId: number;
	machineId: number;
	severity: RiskSeverity;
	explanation: string;
	projectedFinishDate: string | null;
}

export interface RiskAssessmentInput {
	features: OperationRiskFeatures;
	machineId: number;
}

function classify(features: OperationRiskFeatures): RiskSeverity | null {
	if (features.notStarted || features.upstreamBlocked) return "at risk";
	if (features.hoursShort === null || features.hoursShort === 0) return null;
	if (features.hoursShort <= 2) {
		return features.upcomingUnavailabilityHours > 0 ? "at risk" : "watch";
	}
	return "at risk";
}

function buildExplanation(features: OperationRiskFeatures): string {
	const sentences: string[] = [];
	const hasShortfall = (features.hoursShort ?? 0) > 0;
	const hasUnavailability = features.upcomingUnavailabilityHours > 0;

	if (features.notStarted) {
		sentences.push(
			"The operation is at risk because no production-run start is linked after its planned start.",
		);
		if (features.upstreamBlocked) {
			sentences.push("Its upstream chain is also blocked.");
		} else if (hasUnavailability) {
			sentences.push(
				`It also has ${features.upcomingUnavailabilityHours} hours of upcoming unavailability.`,
			);
		} else if (hasShortfall) {
			sentences.push(`Its current pace also projects a ${features.hoursShort}-hour shortfall.`);
		}
	} else if (features.upstreamBlocked) {
		sentences.push("The operation is at risk because its upstream chain is blocked.");
		if (hasUnavailability) {
			sentences.push(
				`It also has ${features.upcomingUnavailabilityHours} hours of upcoming unavailability.`,
			);
		} else if (hasShortfall) {
			sentences.push(`Its current pace also projects a ${features.hoursShort}-hour shortfall.`);
		}
	} else if (hasShortfall && hasUnavailability) {
		sentences.push(
			`The operation has ${features.upcomingUnavailabilityHours} hours of upcoming unavailability.`,
		);
		sentences.push(`It also has a ${features.hoursShort}-hour projected shortfall.`);
	} else {
		sentences.push(
			`The operation is projected to finish ${features.hoursShort} hours late based on its current pace.`,
		);
		sentences.push("No other contributing risk factor is present.");
	}

	const decisiveHasSecondary =
		(features.notStarted && (features.upstreamBlocked || hasUnavailability || hasShortfall)) ||
		(features.upstreamBlocked && (hasUnavailability || hasShortfall));
	const confidenceIsRelevant =
		features.cycleTimeSource === "estimated" && !features.notStarted && !decisiveHasSecondary;
	if (confidenceIsRelevant) {
		sentences.push("Confidence is lower because the cycle time is estimated rather than observed.");
	}

	return sentences.join(" ");
}

function rankingGroup(features: OperationRiskFeatures): number {
	if (features.notStarted || features.upstreamBlocked) return 0;
	if ((features.hoursShort ?? 0) > 0 && features.upcomingUnavailabilityHours > 0) return 1;
	return 2;
}

export function assessOperationRisk(input: RiskAssessmentInput): RiskAssessment | null {
	const severity = classify(input.features);
	if (!severity) return null;

	return {
		scheduledOperationId: input.features.scheduledOperationId,
		machineId: input.machineId,
		severity,
		explanation: buildExplanation(input.features),
		projectedFinishDate: input.features.projectedFinishDate,
	};
}

export function assessOperationRisks(inputs: RiskAssessmentInput[]): RiskAssessment[] {
	const assessed = inputs.flatMap((input, inputIndex) => {
		const assessment = assessOperationRisk(input);
		return assessment ? [{ assessment, features: input.features, inputIndex }] : [];
	});

	assessed.sort((a, b) => {
		if (a.assessment.severity !== b.assessment.severity) {
			return a.assessment.severity === "at risk" ? -1 : 1;
		}

		const groupOrder = rankingGroup(a.features) - rankingGroup(b.features);
		if (groupOrder !== 0) return groupOrder;

		if (a.features.hoursShort !== null && b.features.hoursShort !== null) {
			const shortfallOrder = b.features.hoursShort - a.features.hoursShort;
			if (shortfallOrder !== 0) return shortfallOrder;
		}

		return a.inputIndex - b.inputIndex;
	});

	return assessed.map(({ assessment }) => assessment);
}
