import { expect, test } from "bun:test";
import { buildOperationRootCauseEvidence } from "./buildOperationRootCauseEvidence.js";
import type { DowntimeCauseSignal } from "./getDowntimeCauseSignals.js";

function signal(overrides: Partial<DowntimeCauseSignal> = {}): DowntimeCauseSignal {
	return {
		label: "STOPPED",
		lostHours: 0,
		observedOverlapHours: 0.7,
		eventCount: 1,
		source: "downtime_events",
		proofStrength: "indicator",
		evidenceLevel: "correlated",
		confidence: "low",
		attributionMethod: "ambiguous overlap",
		candidateRunCount: 2,
		missingRelationships: ["downtime event to production run"],
		sourceRecords: ["downtime_events.id=10"],
		...overrides,
	};
}

function evidence(signals: DowntimeCauseSignal[] = []) {
	return buildOperationRootCauseEvidence({
		scheduledOperationId: 1281,
		operationNumber: 40,
		machineName: "CNCT-04",
		estimatedSetupTimeMinutes: 45,
		actualSetupDurationMinutes: 0,
		reworkRecorded: false,
		downtimeSignals: signals,
	});
}

test("does not attribute ambiguous stoppage or invent a machine failure", () => {
	const result = evidence([signal()]);
	const downtime = result.find((item) => item.claimType === "downtime");
	expect(downtime).toMatchObject({
		evidenceLevel: "correlated",
		confidence: "low",
		missingRelationships: expect.arrayContaining(["downtime event to production run"]),
	});
	expect(downtime?.claim).not.toContain("lost");
	expect(downtime?.claim).not.toContain("machine failure");
	expect(
		result.find((item) => item.claimType === "machine_alarm")?.unsupportedConclusion,
	).toContain("machine failure");
});

test("distinguishes direct downtime attribution from unique time overlap", () => {
	const direct = evidence([
		signal({
			label: "recorded downtime",
			lostHours: 1.2,
			observedOverlapHours: 1.2,
			proofStrength: "recorded",
			evidenceLevel: "proven",
			confidence: "high",
			attributionMethod: "direct production-run link",
			candidateRunCount: 1,
			missingRelationships: [],
		}),
	]).find((item) => item.claimType === "downtime");
	expect(direct).toMatchObject({
		evidenceLevel: "proven",
		confidence: "high",
		missingRelationships: [],
	});
	expect(direct?.claim).toContain("1.2 downtime hours");

	const unique = evidence([
		signal({
			label: "unlinked downtime",
			lostHours: 0.8,
			observedOverlapHours: 0.8,
			evidenceLevel: "inferred",
			confidence: "moderate",
			attributionMethod: "unique machine/time overlap",
			candidateRunCount: 1,
		}),
	]).find((item) => item.claimType === "downtime");
	expect(unique).toMatchObject({
		evidenceLevel: "inferred",
		confidence: "moderate",
		missingRelationships: expect.arrayContaining(["downtime event to production run"]),
	});
	expect(unique?.unsupportedConclusion).toContain("proven root cause");
});

test("does not raise a setup cause limitation from planned setup alone", () => {
	const setup = evidence().find((item) => item.claimType === "setup");
	expect(setup).toBeUndefined();
});

test("does not translate NO LOAD into a material shortage", () => {
	const material = evidence([signal({ label: "NO LOAD" })]).find(
		(item) => item.claimType === "material",
	);
	expect(material?.claim).toContain("NO LOAD");
	expect(material?.unsupportedConclusion).toContain("material shortage");
	expect(material?.evidenceLevel).toBe("unavailable");
});

test("keeps rework, tooling and maintenance conclusions limited when matching signals exist", () => {
	const result = buildOperationRootCauseEvidence({
		scheduledOperationId: 1281,
		operationNumber: 40,
		machineName: "CNCT-04",
		estimatedSetupTimeMinutes: 45,
		actualSetupDurationMinutes: 0,
		reworkRecorded: true,
		downtimeSignals: [signal({ label: "WTG FOR TOOLS MAINTENANCE" })],
	});
	for (const claimType of ["quality", "tooling", "maintenance"]) {
		const item = result.find((evidence) => evidence.claimType === claimType);
		expect(item?.confidence).toBe("none");
		expect(item?.limitationReason).toContain("Confidence is low to declare");
		expect(item?.missingRelationships.length).toBeGreaterThan(0);
	}
});

test("does not emit irrelevant missing-cause boilerplate without a matching signal", () => {
	const result = buildOperationRootCauseEvidence({
		scheduledOperationId: 1281,
		operationNumber: 40,
		machineName: "CNCT-04",
		estimatedSetupTimeMinutes: null,
		actualSetupDurationMinutes: 0,
		reworkRecorded: false,
		downtimeSignals: [],
	});
	expect(result).toEqual([]);
});

test("only emits limitations for domains indicated by supplied evidence", () => {
	const result = buildOperationRootCauseEvidence({
		scheduledOperationId: 1281,
		operationNumber: 40,
		machineName: "CNCT-04",
		estimatedSetupTimeMinutes: null,
		actualSetupDurationMinutes: 0,
		reworkRecorded: false,
		downtimeSignals: [signal({ label: "NO LOAD" })],
	});
	expect(result.map((item) => item.claimType)).toEqual(["downtime", "material"]);
});
