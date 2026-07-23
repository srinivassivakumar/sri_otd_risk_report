import { expect, test } from "bun:test";
import type { OperationRiskFeatures } from "./computeOperationRiskFeatures.js";
import type { OtdRiskReportRow } from "./generateOtdRiskHtml.js";
import {
	generateOrganizationRiskReport,
	type OtdRiskReportDependencies,
	type ReportOpenOperation,
} from "./generateOtdRiskReport.js";

function operation(overrides: Partial<ReportOpenOperation> = {}): ReportOpenOperation {
	return {
		id: 1,
		workOrderRef: "WO-1",
		partNo: "PART-1",
		operationName: "Milling",
		operationNumber: 10,
		targetQuantity: 100,
		plannedStartDate: "2026-07-10T06:00:00.000Z",
		plannedFinishDate: "2026-07-10T20:00:00.000Z",
		estimatedCycleTimeMinutes: 10,
		assignedMachineId: 7,
		machineName: "VMC-07",
		...overrides,
	};
}

function features(overrides: Partial<OperationRiskFeatures> = {}): OperationRiskFeatures {
	return {
		scheduledOperationId: 1,
		notStarted: false,
		cycleTimeSource: "observed",
		requiredRate: 6,
		actualRate: 4,
		projectedFinishDate: "2026-07-11T01:00:00.000Z",
		hoursShort: 3,
		upstreamBlocked: false,
		upcomingUnavailabilityHours: 0,
		...overrides,
	};
}

test("organization report loads context once and carries projections into HTML", async () => {
	let openCalls = 0;
	let computeCalls = 0;
	let writtenRows: OtdRiskReportRow[] = [];
	let writtenModel: string | undefined;
	const dependencies: OtdRiskReportDependencies = {
		getOpenOperations: async () => {
			openCalls += 1;
			return {
				operations: [operation(), operation({ id: 2, assignedMachineId: null })],
			};
		},
		computeFeatures: async ({ organizationId, operations }) => {
			computeCalls += 1;
			expect(organizationId).toBe(3);
			expect(operations).toHaveLength(2);
			return {
				organizationId,
				features: [features()],
				errors: [
					{
						scheduledOperationId: 2,
						error: "Scheduled operation 2 has no assigned machine",
					},
				],
			};
		},
		writeHtml: async (_organizationId, rows, outputPath, metadata) => {
			writtenRows = rows;
			writtenModel = metadata?.model;
			return { outputPath, operationsWritten: rows.length, machinesWritten: 1 };
		},
	};

	const result = await generateOrganizationRiskReport(
		{
			organizationId: 3,
			metadata: {
				executionMode: "llm",
				model: "openrouter/deepseek/deepseek-v4-pro",
				toolsUsed: ["generateOtdRiskReport"],
				skillsUsed: ["otd-risk-assessment", "otd-risk-narrative"],
			},
		},
		dependencies,
		new Date("2026-07-10T08:00:00.000Z"),
	);

	expect(openCalls).toBe(1);
	expect(computeCalls).toBe(1);
	expect(writtenModel).toBe("openrouter/deepseek/deepseek-v4-pro");
	expect(writtenRows).toEqual([
		expect.objectContaining({
			scheduledOperationId: 1,
			machineName: "VMC-07",
			projectedFinishDate: "2026-07-11T01:00:00.000Z",
		}),
	]);
	expect(result).toMatchObject({
		organizationId: 3,
		openOperations: 2,
		flaggedOperations: 1,
		atRisk: 1,
		watch: 0,
		failedOperations: 1,
		outputPath: "output/otd-risk-org-3.html",
		operationsWritten: 1,
		machinesWritten: 1,
	});
});

test("organization report writes an empty report when all operations are on track", async () => {
	let writtenRows: OtdRiskReportRow[] | undefined;
	const dependencies: OtdRiskReportDependencies = {
		getOpenOperations: async () => ({ operations: [operation()] }),
		computeFeatures: async ({ organizationId }) => ({
			organizationId,
			features: [features({ hoursShort: 0 })],
			errors: [],
		}),
		writeHtml: async (_organizationId, rows, outputPath) => {
			writtenRows = rows;
			return { outputPath, operationsWritten: 0, machinesWritten: 0 };
		},
	};

	const result = await generateOrganizationRiskReport(
		{ organizationId: 3, outputPath: "output/custom.html" },
		dependencies,
	);

	expect(writtenRows).toEqual([]);
	expect(result.flaggedOperations).toBe(0);
	expect(result.outputPath).toBe("output/custom.html");
});
