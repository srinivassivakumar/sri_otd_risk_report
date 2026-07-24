import { expect, test } from "bun:test";
import { classifyDurationRecordValue } from "./classifyDurationRecord.js";

test("does not count a multi-shift wall-clock span as continuous loss", () => {
	const result = classifyDurationRecordValue({
		startTime: "2026-07-24T06:00:00.000Z",
		endTime: "2026-07-24T18:00:00.000Z",
		asOfTime: "2026-07-24T18:00:00.000Z",
	});
	expect(result).toEqual({
		classification: "multi_shift",
		elapsedHours: 12,
		countAsContinuousLoss: false,
	});
});

test("marks a long-open record as stale rather than productive time", () => {
	const result = classifyDurationRecordValue({
		startTime: "2026-07-22T06:00:00.000Z",
		endTime: null,
		asOfTime: "2026-07-24T18:00:00.000Z",
	});
	expect(result.classification).toBe("stale_unclosed");
	expect(result.countAsContinuousLoss).toBe(false);
});
