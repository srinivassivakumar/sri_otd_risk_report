import { defineTool } from "@flue/runtime";
import * as v from "valibot";

export type DurationRecordClass =
	| "normal"
	| "multi_shift"
	| "long_term_waiting"
	| "stale_unclosed"
	| "invalid";

export function classifyDurationRecordValue(input: {
	startTime: string;
	endTime: string | null;
	asOfTime: string;
}): {
	classification: DurationRecordClass;
	elapsedHours: number | null;
	countAsContinuousLoss: boolean;
} {
	const start = new Date(input.startTime);
	const end = new Date(input.endTime ?? input.asOfTime);
	if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
		return { classification: "invalid", elapsedHours: null, countAsContinuousLoss: false };
	}
	const elapsedHours = Math.round(((end.getTime() - start.getTime()) / 3_600_000) * 100) / 100;
	if (input.endTime === null && elapsedHours > 24) {
		return { classification: "stale_unclosed", elapsedHours, countAsContinuousLoss: false };
	}
	if (elapsedHours > 24) {
		return { classification: "long_term_waiting", elapsedHours, countAsContinuousLoss: false };
	}
	if (elapsedHours > 8) {
		return { classification: "multi_shift", elapsedHours, countAsContinuousLoss: false };
	}
	return { classification: "normal", elapsedHours, countAsContinuousLoss: true };
}

export const classifyDurationRecord = defineTool({
	name: "classifyDurationRecord",
	description:
		"Classifies an elapsed duration without treating multi-shift, long-running, stale, or invalid wall-clock records as continuous production loss.",
	input: v.object({
		startTime: v.string(),
		endTime: v.nullable(v.string()),
		asOfTime: v.string(),
	}),
	output: v.object({
		classification: v.union([
			v.literal("normal"),
			v.literal("multi_shift"),
			v.literal("long_term_waiting"),
			v.literal("stale_unclosed"),
			v.literal("invalid"),
		]),
		elapsedHours: v.nullable(v.number()),
		countAsContinuousLoss: v.boolean(),
	}),
	async run({ input }) {
		return classifyDurationRecordValue(input);
	},
});
