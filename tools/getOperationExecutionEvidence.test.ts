import { describe, expect, test } from "bun:test";
import { summarizeProductionLinkage } from "./getOperationExecutionEvidence.js";

const baseRow = {
	organization_telemetry_key: "factory",
	machine_telemetry_key: "VMC-21",
	linked_run_count: 0,
	linked_actual_start_time: null,
	part_activity_samples: 0,
	attributed_target_samples: 0,
	unlinked_part_activity_samples: 0,
	other_operation_linked_samples: 0,
	min_part_count: null,
	max_part_count: null,
	first_part_activity_time: null,
	latest_part_activity_time: null,
};

describe("summarizeProductionLinkage", () => {
	test("keeps a linked production start distinct from telemetry gaps", () => {
		const evidence = summarizeProductionLinkage({
			...baseRow,
			linked_run_count: 1,
			linked_actual_start_time: "2026-07-27T01:00:00Z",
			part_activity_samples: 3,
			attributed_target_samples: 3,
			min_part_count: 10,
			max_part_count: 12,
		});

		expect(evidence.status).toBe("linked_production_start");
		expect(evidence.linkedActualStartTime).toBe("2026-07-27T01:00:00.000Z");
		expect(evidence.partCounterIncrease).toBe(2);
	});

	test("detects machine part activity that cannot be attributed", () => {
		const evidence = summarizeProductionLinkage({
			...baseRow,
			part_activity_samples: 9,
			unlinked_part_activity_samples: 9,
			min_part_count: 665,
			max_part_count: 673,
			first_part_activity_time: "2026-07-26T00:09:53.624Z",
			latest_part_activity_time: "2026-07-27T06:33:58.623Z",
		});

		expect(evidence.status).toBe("unlinked_part_activity");
		expect(evidence.unlinkedPartActivitySamples).toBe(9);
		expect(evidence.partCounterIncrease).toBe(8);
	});

	test("does not claim inactivity when no part events are observed", () => {
		const evidence = summarizeProductionLinkage(baseRow);

		expect(evidence.status).toBe("no_part_activity_observed");
		expect(evidence.partCounterIncrease).toBeNull();
	});

	test("reports an unavailable machine relationship separately", () => {
		const evidence = summarizeProductionLinkage({
			...baseRow,
			machine_telemetry_key: null,
		});

		expect(evidence.status).toBe("machine_not_assigned");
	});
});
