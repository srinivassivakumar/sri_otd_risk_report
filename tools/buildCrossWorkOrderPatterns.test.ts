import { expect, test } from "bun:test";
import { buildCrossWorkOrderPatterns } from "./buildCrossWorkOrderPatterns.js";

test("separates exact repeated processes from reused operation numbers", () => {
	const patterns = buildCrossWorkOrderPatterns([
		{
			workOrderRef: "WO-1",
			scheduledOperationId: 101,
			operationNumber: 40,
			operationName: "TURNING",
			machineName: "CNCT-04",
			partNo: "PART-A",
			isWorkOrderDriver: true,
		},
		{
			workOrderRef: "WO-2",
			scheduledOperationId: 102,
			operationNumber: 40,
			operationName: "TURNING",
			machineName: "CNCT-04",
			partNo: "PART-A",
			isWorkOrderDriver: true,
		},
		{
			workOrderRef: "WO-3",
			scheduledOperationId: 103,
			operationNumber: 40,
			operationName: "MILLING",
			machineName: "VMC-14",
			partNo: "PART-B",
			isWorkOrderDriver: true,
		},
	]);

	expect(patterns.get(101)).toMatchObject({
		exactProcessPeers: [
			expect.objectContaining({ workOrderRef: "WO-2", scheduledOperationId: 102 }),
		],
		sameOperationNumberPeers: [
			expect.objectContaining({ workOrderRef: "WO-3", scheduledOperationId: 103 }),
		],
	});
});
