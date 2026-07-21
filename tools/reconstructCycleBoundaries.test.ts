import { expect, test } from "bun:test";
import {
	createQuantityMismatchIssues,
	reconstructCycleBoundariesFromEvidence,
	type CycleAvailabilitySample,
	type CycleMetricSample,
	type CyclePartEvent,
} from "./reconstructCycleBoundaries.js";

const runStart = "2026-07-06T08:00:00.000Z";

function part(
	partCount: number,
	sampleTime: string,
	cycleTimeSeconds: number | null = null,
): CyclePartEvent {
	return {
		partCount,
		sampleTime,
		cycleTimeSeconds,
		classification: "STANDARD",
	};
}

function metric(
	metricName: string,
	sampleTime: string,
	metricValue: number | null,
	status: string | null = null,
): CycleMetricSample {
	return { metricName, sampleTime, metricValue, status };
}

function availability(sampleTime: string, state: string): CycleAvailabilitySample {
	return { sampleTime, availability: state };
}

test("uses run start for the first cycle and the previous accepted end for the next cycle", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z"), part(2, "2026-07-06T08:40:00.000Z")],
		metrics: [
			metric("spindle_state", "2026-07-06T08:05:00.000Z", 1),
			metric("spindle_state", "2026-07-06T08:24:00.000Z", 1),
		],
		availability: [],
	});

	expect(cycles).toHaveLength(2);
	expect(cycles[0]).toMatchObject({
		productionRunId: 2407,
		cycleIndex: 1,
		searchBoundary: runStart,
		searchBoundarySource: "production_runs.actual_start_time",
		previousAcceptedBoundary: runStart,
		cycleStart: "2026-07-06T08:05:00.000Z",
		cycleEnd: "2026-07-06T08:20:00.000Z",
		acceptedCycleEnd: "2026-07-06T08:20:00.000Z",
		inferenceSource: "spindle_state",
		fallbackSource: null,
		confidenceImpact: null,
		accepted: true,
	});
	expect(cycles[1]).toMatchObject({
		cycleIndex: 2,
		searchBoundary: "2026-07-06T08:20:00.000Z",
		searchBoundarySource: "previous_accepted_standard_cycle_end",
		previousAcceptedBoundary: "2026-07-06T08:20:00.000Z",
		cycleStart: "2026-07-06T08:24:00.000Z",
		cycleEnd: "2026-07-06T08:40:00.000Z",
		acceptedCycleEnd: "2026-07-06T08:40:00.000Z",
		inferenceSource: "spindle_state",
		fallbackSource: null,
		confidenceImpact: null,
		accepted: true,
	});
});

test("prefers cutting activity over earlier lower-priority signals", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z", 900)],
		metrics: [
			metric("spindle_speed", "2026-07-06T08:02:00.000Z", 1),
			metric("cutting_time", "2026-07-06T08:04:00.000Z", 0),
			metric("cutting_time", "2026-07-06T08:05:00.000Z", 1),
		],
		availability: [availability("2026-07-06T08:01:00.000Z", "ACTIVE")],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:05:00.000Z",
		inferenceSource: "fallback",
		fallbackSource: "cutting_signal",
		confidenceImpact: "moderate",
		accepted: true,
	});
	expect(cycles[0]?.issues[0]?.code).toBe("spindle_start_inferred_from_fallback");
});

test("uses cutting counter movement", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z")],
		metrics: [
			metric("cutting_time", "2026-07-06T08:01:00.000Z", 10),
			metric("cutting_time", "2026-07-06T08:04:00.000Z", 11),
		],
		availability: [],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:04:00.000Z",
		fallbackSource: "cutting_signal",
		accepted: true,
	});
});

test("uses spindle speed signal when spindle and cutting evidence are unavailable", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z")],
		metrics: [metric("spindle_speed", "2026-07-06T08:06:00.000Z", 1)],
		availability: [],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:06:00.000Z",
		fallbackSource: "spindle_speed_signal",
		accepted: true,
	});
});

test("uses active availability when stronger telemetry is unavailable", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z")],
		metrics: [],
		availability: [availability("2026-07-06T08:07:00.000Z", "ACTIVE")],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:07:00.000Z",
		fallbackSource: "availability_active",
		accepted: true,
	});
});

test("uses sample time minus cycle time as the final fallback", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z", 900)],
		metrics: [],
		availability: [],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-06T08:05:00.000Z",
		fallbackSource: "sample_time_minus_cycle_time",
		accepted: true,
	});
});

test("uses the search boundary as the documented final fallback", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z")],
		metrics: [],
		availability: [],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: runStart,
		inferredCycleStart: runStart,
		acceptedCycleEnd: "2026-07-06T08:20:00.000Z",
		inferenceSource: "fallback",
		fallbackSource: "search_boundary",
		confidenceImpact: "moderate",
		accepted: true,
	});
	expect(cycles[0]?.issues[0]?.code).toBe("spindle_start_inferred_from_fallback");
});

test("does not advance the boundary after a rejected cycle", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2407,
		runStart,
		plannedCycleDurationSeconds: 12000,
		partEvents: [part(1, "2026-07-06T08:20:00.000Z"), part(2, "2026-07-06T08:40:00.000Z")],
		metrics: [metric("spindle_state", "2026-07-06T08:05:00.000Z", 1)],
		availability: [],
	});

	expect(cycles[0]?.accepted).toBe(false);
	expect(cycles[0]?.issues.some((issue) => issue.code === "invalid_short_standard_cycle")).toBe(
		true,
	);
	expect(cycles[1]).toMatchObject({
		previousAcceptedBoundary: runStart,
		searchBoundarySource: "production_runs.actual_start_time",
		cycleStart: "2026-07-06T08:05:00.000Z",
		accepted: true,
	});
});

test("ignores REWORK events when reconstructing and advancing STANDARD boundaries", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2564,
		runStart: "2026-07-20T01:40:24.436Z",
		partEvents: [
			{
				...part(1, "2026-07-20T01:46:23.000Z"),
				classification: "REWORK",
			},
			part(2, "2026-07-20T02:13:33.655Z"),
		],
		metrics: [
			metric("spindle_state", "2026-07-20T01:45:53.671Z", 0),
			metric("spindle_state", "2026-07-20T01:45:58.670Z", 1),
			metric("spindle_state", "2026-07-20T01:46:03.666Z", 1),
		],
		availability: [],
	});

	expect(cycles).toHaveLength(1);
	expect(cycles[0]).toMatchObject({
		productionRunId: 2564,
		cycleIndex: 1,
		partCount: 2,
		searchBoundary: "2026-07-20T01:40:24.436Z",
		cycleStart: "2026-07-20T01:45:58.670Z",
		cycleEnd: "2026-07-20T02:13:33.655Z",
		firstActiveSpindleValue: 1,
		nearestPriorSpindleSample: {
			sampleTime: "2026-07-20T01:45:53.671Z",
			metricValue: 0,
		},
		nearestFollowingSpindleSample: {
			sampleTime: "2026-07-20T01:46:03.666Z",
			metricValue: 1,
		},
		totalSpindleSamplesInWindow: 3,
		activeSpindleSamplesInWindow: 2,
	});
});

test("flags run 2394 as an invalid short STANDARD cycle", () => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: 2394,
		runStart: "2026-07-13T17:35:27.378Z",
		plannedCycleDurationSeconds: 12000,
		partEvents: [part(1, "2026-07-13T17:37:13.667Z", 6298)],
		metrics: [metric("spindle_state", "2026-07-13T17:35:28.706Z", 1)],
		availability: [],
	});

	expect(cycles[0]).toMatchObject({
		cycleStart: "2026-07-13T17:35:28.706Z",
		inferredCycleDurationSeconds: 104.96,
		acceptedCycleEnd: null,
		confidenceImpact: "blocking",
		accepted: false,
	});
	expect(cycles[0]?.issues).toEqual([
		expect.objectContaining({
			code: "invalid_short_standard_cycle",
			evidence: expect.objectContaining({
				baselineDurationSeconds: 12000,
				baselineSource: "estimated_plan",
			}),
		}),
	]);
});

test("reports the run 2502 quantity mismatch without rejecting its cycle", () => {
	const issues = createQuantityMismatchIssues(2502, 11, 8);

	expect(issues).toEqual([
		expect.objectContaining({
			code: "quantity_cycle_mismatch",
			confidenceImpact: "moderate",
			evidence: {
				productionRunId: 2502,
				quantityProduced: 11,
				standardCycleCount: 8,
				difference: 3,
			},
		}),
	]);
});

test.each([
	{
		productionRunId: 2502,
		runStart: "2026-07-16T17:49:59.272Z",
		cycleStart: "2026-07-16T17:56:23.731Z",
		cycleEnd: "2026-07-16T18:32:48.668Z",
	},
	{
		productionRunId: 2532,
		runStart: "2026-07-17T17:09:43.745Z",
		cycleStart: "2026-07-17T17:21:48.653Z",
		cycleEnd: "2026-07-17T17:36:13.648Z",
	},
	{
		productionRunId: 2538,
		runStart: "2026-07-18T01:20:14.224Z",
		cycleStart: "2026-07-18T04:52:43.687Z",
		cycleEnd: "2026-07-18T05:25:18.878Z",
	},
	{
		productionRunId: 2581,
		runStart: "2026-07-20T17:51:08.330Z",
		cycleStart: "2026-07-20T18:06:28.670Z",
		cycleEnd: "2026-07-20T21:10:28.653Z",
	},
])("reconstructs documented audit run $productionRunId", (auditCase) => {
	const cycles = reconstructCycleBoundariesFromEvidence({
		productionRunId: auditCase.productionRunId,
		runStart: auditCase.runStart,
		partEvents: [
			{
				...part(1, new Date(new Date(auditCase.cycleStart).getTime() + 1000).toISOString()),
				classification: "REWORK",
			},
			part(2, auditCase.cycleEnd),
		],
		metrics: [metric("spindle_state", auditCase.cycleStart, 1)],
		availability: [],
	});

	expect(cycles).toHaveLength(1);
	expect(cycles[0]).toMatchObject({
		productionRunId: auditCase.productionRunId,
		searchBoundary: auditCase.runStart,
		cycleStart: auditCase.cycleStart,
		cycleEnd: auditCase.cycleEnd,
		accepted: true,
	});
});
