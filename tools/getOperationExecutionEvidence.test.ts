import { expect, test } from "bun:test";
import {
	summarizeCycleFlow,
	summarizeTelemetryProvenance,
} from "./getOperationExecutionEvidence.js";

test("separates machine cycle time from part-to-part elapsed loss", () => {
	const result = summarizeCycleFlow([
		{
			sample_time: "2026-07-24T08:10:00.000Z",
			previous_sample_time: "2026-07-24T08:00:00.000Z",
			cycle_time: 360,
			part_count: 2,
			previous_part_count: 1,
			production_run_id: 10,
		},
		{
			sample_time: "2026-07-24T08:20:00.000Z",
			previous_sample_time: "2026-07-24T08:10:00.000Z",
			cycle_time: 360,
			part_count: 3,
			previous_part_count: 2,
			production_run_id: 10,
		},
		{
			sample_time: "2026-07-24T08:30:00.000Z",
			previous_sample_time: "2026-07-24T08:20:00.000Z",
			cycle_time: 360,
			part_count: 4,
			previous_part_count: 3,
			production_run_id: 10,
		},
	]);
	expect(result).toMatchObject({
		sampleSize: 3,
		machineCycleMedianMinutes: 6,
		elapsedPartToPartMedianMinutes: 10,
		unexplainedGapMedianMinutes: 4,
		unexplainedGapSharePercent: 40,
		interpretation: "loss_outside_reported_cycle",
		confidence: "moderate",
	});
});

test("excludes counter gaps instead of treating missing parts as one cycle", () => {
	const result = summarizeCycleFlow([
		{
			sample_time: "2026-07-24T08:30:00.000Z",
			previous_sample_time: "2026-07-24T08:00:00.000Z",
			cycle_time: 360,
			part_count: 4,
			previous_part_count: 1,
			production_run_id: 10,
		},
	]);
	expect(result.sampleSize).toBe(0);
	expect(result.interpretation).toBe("insufficient_evidence");
});

test("detects repeated small gaps only when they form a material pattern", () => {
	const result = summarizeCycleFlow(
		[0, 1, 2, 3].map((index) => ({
			sample_time: new Date(Date.UTC(2026, 6, 24, 8, (index + 1) * 10)).toISOString(),
			previous_sample_time: new Date(Date.UTC(2026, 6, 24, 8, index * 10)).toISOString(),
			cycle_time: 300,
			part_count: index + 2,
			previous_part_count: index + 1,
			production_run_id: 10,
		})),
	);

	expect(result).toMatchObject({
		repeatedMicroLossCount: 4,
		repeatedMicroLossMinutes: 20,
		repeatedMicroLossMedianMinutes: 5,
	});
});

test("lowers telemetry confidence when cached identity or run boundaries disagree", () => {
	const result = summarizeTelemetryProvenance({
		total_samples: 10,
		direct_operation_linked_samples: 10,
		direct_run_linked_samples: 9,
		boundary_validated_samples: 7,
		run_operation_mismatch_samples: 1,
		cached_identity_mismatch_samples: 1,
		outside_run_boundary_samples: 1,
	});
	expect(result.confidence).toBe("low");
	expect(result.directLinkRatePercent).toBe(90);
	expect(result.issues).toHaveLength(4);
});
