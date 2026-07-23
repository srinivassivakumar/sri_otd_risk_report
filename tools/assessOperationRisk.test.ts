import { expect, test } from "bun:test";
import { assessOperationRisk, assessOperationRisks } from "./assessOperationRisk.js";
import type { OperationRiskFeatures } from "./computeOperationRiskFeatures.js";

function features(overrides: Partial<OperationRiskFeatures> = {}): OperationRiskFeatures {
	return {
		scheduledOperationId: 1,
		notStarted: false,
		cycleTimeSource: "observed",
		requiredRate: 5,
		actualRate: 5,
		projectedFinishDate: "2026-07-10T12:00:00.000Z",
		hoursShort: 0,
		upstreamBlocked: false,
		upcomingUnavailabilityHours: 0,
		...overrides,
	};
}

test("omits on-track operations", () => {
	expect(assessOperationRisk({ features: features(), machineId: 10 })).toBeNull();
});

test("classifies watch and copies the exact projection", () => {
	const result = assessOperationRisk({
		features: features({ hoursShort: 2 }),
		machineId: 10,
	});

	expect(result).toEqual({
		scheduledOperationId: 1,
		machineId: 10,
		severity: "watch",
		explanation:
			"The operation is projected to finish 2 hours late based on its current pace. No other contributing risk factor is present.",
		projectedFinishDate: "2026-07-10T12:00:00.000Z",
	});
});

test("escalates shortfall plus unavailability and adds estimated confidence", () => {
	const result = assessOperationRisk({
		features: features({
			hoursShort: 1,
			upcomingUnavailabilityHours: 4,
			cycleTimeSource: "estimated",
		}),
		machineId: 10,
	});

	expect(result?.severity).toBe("at risk");
	expect(result?.explanation).toBe(
		"The operation has 4 hours of upcoming unavailability. It also has a 1-hour projected shortfall. Confidence is lower because the cycle time is estimated rather than observed.",
	);
});

test("reports both decisive flags without inventing a cause", () => {
	const result = assessOperationRisk({
		features: features({
			notStarted: true,
			upstreamBlocked: true,
			hoursShort: null,
			projectedFinishDate: null,
			cycleTimeSource: "estimated",
		}),
		machineId: 10,
	});

	expect(result?.explanation).toBe(
		"The operation is at risk because it has not started after its planned start. Its upstream chain is also blocked.",
	);
});

test("uses unavailability before shortfall as a decisive flag's secondary factor", () => {
	const result = assessOperationRisk({
		features: features({
			upstreamBlocked: true,
			hoursShort: 3,
			upcomingUnavailabilityHours: 4,
			cycleTimeSource: "estimated",
		}),
		machineId: 10,
	});

	expect(result?.explanation).toBe(
		"The operation is at risk because its upstream chain is blocked. It also has 4 hours of upcoming unavailability.",
	);
});

test("keeps a not-started explanation to one sentence without a material secondary factor", () => {
	const result = assessOperationRisk({
		features: features({
			notStarted: true,
			hoursShort: null,
			projectedFinishDate: null,
			cycleTimeSource: "estimated",
		}),
		machineId: 10,
	});

	expect(result?.explanation).toBe(
		"The operation is at risk because it has not started after its planned start.",
	);
});

test("ranks decisive flags before combined signals and pace-only risks", () => {
	const results = assessOperationRisks([
		{
			features: features({ scheduledOperationId: 1, hoursShort: 6 }),
			machineId: 1,
		},
		{
			features: features({
				scheduledOperationId: 2,
				hoursShort: 1,
				upcomingUnavailabilityHours: 4,
			}),
			machineId: 2,
		},
		{
			features: features({
				scheduledOperationId: 3,
				notStarted: true,
				hoursShort: null,
			}),
			machineId: 3,
		},
	]);

	expect(results.map((result) => result.scheduledOperationId)).toEqual([3, 2, 1]);
});
