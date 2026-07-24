export type CycleValueQualityStatus = "valid" | "suspect" | "invalid" | "unit_uncertain";

export interface RawCycleSample {
	productionRunId: number | null;
	partCount: number;
	sampleTime: string;
	cycleTimeSeconds: number;
}

export interface CycleValueQuality {
	status: CycleValueQualityStatus;
	usable: boolean;
	medianCycleTimeSeconds: number | null;
	percentile25Seconds: number | null;
	percentile75Seconds: number | null;
	minimumSeconds: number | null;
	maximumSeconds: number | null;
	rawSampleCount: number;
	acceptedSampleCount: number;
	excludedSampleCount: number;
	rawCycleTimeSeconds: number[];
	latestSampleTime: string | null;
	telemetryAgeHours: number | null;
	telemetryFreshness: "fresh" | "stale" | "unavailable";
	counterGapCount: number;
	issues: string[];
	queryVersion: "observed-cycle-quality-v1";
}

const MINIMUM_DEFENSIBLE_CYCLE_SECONDS = 1;
const MAXIMUM_UNAPPROVED_CYCLE_SECONDS = 8 * 60 * 60;

function percentile(sorted: number[], proportion: number): number | null {
	if (sorted.length === 0) return null;
	const index = (sorted.length - 1) * proportion;
	const lower = Math.floor(index);
	const upper = Math.ceil(index);
	const lowerValue = sorted[lower] ?? sorted[0] ?? 0;
	const upperValue = sorted[upper] ?? sorted.at(-1) ?? lowerValue;
	return lowerValue + (upperValue - lowerValue) * (index - lower);
}

function round(value: number | null): number | null {
	return value === null ? null : Math.round(value * 1000) / 1000;
}

export function assessCycleValueQuality(
	samples: RawCycleSample[],
	plannedCycleTimeMinutes: number | null,
	asOfTime?: string,
): CycleValueQuality {
	const uniqueSamples = new Map<string, RawCycleSample>();
	for (const sample of samples.toSorted((a, b) => a.sampleTime.localeCompare(b.sampleTime))) {
		const key = `${sample.productionRunId ?? "unlinked"}:${sample.partCount}`;
		if (!uniqueSamples.has(key)) uniqueSamples.set(key, sample);
	}
	const raw = [...uniqueSamples.values()];
	const initiallyAccepted = raw.filter(
		(sample) =>
			Number.isFinite(sample.cycleTimeSeconds) &&
			sample.cycleTimeSeconds >= MINIMUM_DEFENSIBLE_CYCLE_SECONDS &&
			sample.cycleTimeSeconds <= MAXIMUM_UNAPPROVED_CYCLE_SECONDS,
	);
	const initialSorted = initiallyAccepted
		.map((sample) => sample.cycleTimeSeconds)
		.toSorted((a, b) => a - b);
	const initialMedian = percentile(initialSorted, 0.5);
	const accepted =
		initialMedian !== null && initialSorted.length >= 5
			? initiallyAccepted.filter((sample) => {
					const ratio = sample.cycleTimeSeconds / initialMedian;
					return ratio >= 0.1 && ratio <= 10;
				})
			: initiallyAccepted;
	const acceptedValues = accepted
		.map((sample) => sample.cycleTimeSeconds)
		.toSorted((a, b) => a - b);
	const median = percentile(acceptedValues, 0.5);
	const planSeconds =
		plannedCycleTimeMinutes !== null && plannedCycleTimeMinutes > 0
			? plannedCycleTimeMinutes * 60
			: null;
	const planRatio = median !== null && planSeconds !== null ? median / planSeconds : null;
	const unitUncertain = planRatio !== null && (planRatio < 0.1 || planRatio > 10);
	const counterGapCount = raw.slice(1).filter((sample, index) => {
		const previous = raw[index];
		return (
			previous?.productionRunId === sample.productionRunId &&
			sample.partCount - (previous?.partCount ?? sample.partCount) !== 1
		);
	}).length;
	const latestSampleTime = raw.at(-1)?.sampleTime ?? null;
	const telemetryAgeHours =
		latestSampleTime && asOfTime
			? Math.max(
					0,
					Math.round(
						((new Date(asOfTime).getTime() - new Date(latestSampleTime).getTime()) / 3_600_000) *
							100,
					) / 100,
				)
			: null;
	const telemetryFreshness =
		latestSampleTime === null
			? "unavailable"
			: telemetryAgeHours !== null && telemetryAgeHours > 24
				? "stale"
				: "fresh";
	const issues = [
		...(raw.some((sample) => sample.cycleTimeSeconds < MINIMUM_DEFENSIBLE_CYCLE_SECONDS)
			? ["cycle samples below one second were excluded"]
			: []),
		...(raw.some((sample) => sample.cycleTimeSeconds > MAXIMUM_UNAPPROVED_CYCLE_SECONDS)
			? ["cycle samples longer than one shift were excluded pending approval"]
			: []),
		...(accepted.length < initiallyAccepted.length
			? ["cycle samples more than ten times from the recent median were excluded"]
			: []),
		...(unitUncertain
			? [
					"observed and planned cycle values differ by more than ten times; planned unit or definition is uncertain",
				]
			: []),
		...(accepted.length === 0 ? ["no defensible observed cycle samples remain"] : []),
		...(counterGapCount > 0
			? [
					`${counterGapCount} adjacent cycle samples have a non-sequential part counter and may contain a counter gap`,
				]
			: []),
		...(telemetryFreshness === "stale"
			? [`newest cycle telemetry is ${telemetryAgeHours} hours old`]
			: []),
	];
	const status: CycleValueQualityStatus =
		accepted.length === 0
			? "invalid"
			: unitUncertain
				? "unit_uncertain"
				: issues.length > 0
					? "suspect"
					: "valid";
	return {
		status,
		usable: accepted.length > 0,
		medianCycleTimeSeconds: round(median),
		percentile25Seconds: round(percentile(acceptedValues, 0.25)),
		percentile75Seconds: round(percentile(acceptedValues, 0.75)),
		minimumSeconds: round(acceptedValues[0] ?? null),
		maximumSeconds: round(acceptedValues.at(-1) ?? null),
		rawSampleCount: raw.length,
		acceptedSampleCount: accepted.length,
		excludedSampleCount: raw.length - accepted.length,
		rawCycleTimeSeconds: raw.map((sample) => sample.cycleTimeSeconds),
		latestSampleTime,
		telemetryAgeHours,
		telemetryFreshness,
		counterGapCount,
		issues,
		queryVersion: "observed-cycle-quality-v1",
	};
}
