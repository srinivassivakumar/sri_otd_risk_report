import { expect, test } from "bun:test";
import { assessCycleValueQuality, type RawCycleSample } from "./cycleValueQuality.js";

function sample(partCount: number, cycleTimeSeconds: number): RawCycleSample {
	return {
		productionRunId: 9,
		partCount,
		sampleTime: `2026-07-24T08:${String(partCount).padStart(2, "0")}:00.000Z`,
		cycleTimeSeconds,
	};
}

test("uses the median and retains raw cycle values for audit", () => {
	const result = assessCycleValueQuality(
		[300, 305, 310, 315, 320].map((value, index) => sample(index + 1, value)),
		5,
	);
	expect(result.usable).toBe(true);
	expect(result.medianCycleTimeSeconds).toBe(310);
	expect(result.rawCycleTimeSeconds).toEqual([300, 305, 310, 315, 320]);
});

test("deduplicates cycles and excludes impossible and extreme values", () => {
	const values = [300, 305, 310, 315, 320, 20_000];
	const samples = values.map((value, index) => sample(index + 1, value));
	const first = samples[0];
	if (!first) throw new Error("test fixture is empty");
	samples.push({ ...first, cycleTimeSeconds: 999 });
	const result = assessCycleValueQuality(samples, 5);
	expect(result.rawSampleCount).toBe(6);
	expect(result.acceptedSampleCount).toBe(5);
	expect(result.excludedSampleCount).toBe(1);
	expect(result.medianCycleTimeSeconds).toBe(310);
});

test("flags a likely planned-versus-observed unit mismatch without discarding observations", () => {
	const result = assessCycleValueQuality([sample(1, 60)], 600);
	expect(result.status).toBe("unit_uncertain");
	expect(result.usable).toBe(true);
});
