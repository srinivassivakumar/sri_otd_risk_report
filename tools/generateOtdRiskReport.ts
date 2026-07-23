import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { assessOperationRisks, type RiskAssessment } from "./assessOperationRisk.js";
import {
	computeRiskFeaturesForOpenOperations,
	type OpenOperation,
	type OperationRiskFeatureBatch,
	type OperationRiskFeatures,
} from "./computeOperationRiskFeatures.js";
import {
	generateRiskHtml,
	type OtdRiskReportRow,
	type OtdRiskRunMetadata,
} from "./generateOtdRiskHtml.js";
import { getOpenOperations } from "./getOpenOperations.js";

export interface ReportOpenOperation extends OpenOperation {
	partNo: string;
	operationName: string;
	machineName: string | null;
}

export interface OtdRiskReportDependencies {
	getOpenOperations(input: { organizationId: number }): Promise<{
		operations: ReportOpenOperation[];
	}>;
	computeFeatures(
		input: { organizationId: number; operations: OpenOperation[] },
		now: Date,
	): Promise<OperationRiskFeatureBatch>;
	writeHtml(
		organizationId: number,
		rows: OtdRiskReportRow[],
		outputPath: string,
		metadata?: OtdRiskRunMetadata,
	): Promise<{ outputPath: string; operationsWritten: number; machinesWritten: number }>;
}

const defaultDependencies: OtdRiskReportDependencies = {
	getOpenOperations: async (input) => getOpenOperations.run({ input }),
	computeFeatures: async (input, now) =>
		computeRiskFeaturesForOpenOperations(input, undefined, now),
	writeHtml: generateRiskHtml,
};

export interface OtdRiskReportResult {
	organizationId: number;
	openOperations: number;
	flaggedOperations: number;
	atRisk: number;
	watch: number;
	failedOperations: number;
	errors: OperationRiskFeatureBatch["errors"];
	assessments: RiskAssessment[];
	outputPath: string;
	operationsWritten: number;
	machinesWritten: number;
	metadata?: OtdRiskRunMetadata;
}

export interface OtdRiskNarrativeEvidence {
	scheduledOperationId: number;
	severity: "watch" | "at risk";
	notStarted: boolean;
	upstreamBlocked: boolean;
	hoursShort: number | null;
	upcomingUnavailabilityHours: number;
	cycleTimeSource: OperationRiskFeatures["cycleTimeSource"];
}

export interface PreparedOtdRiskReport {
	organizationId: number;
	openOperations: number;
	flaggedOperations: number;
	atRisk: number;
	watch: number;
	failedOperations: number;
	errors: OperationRiskFeatureBatch["errors"];
	assessments: RiskAssessment[];
	rows: OtdRiskReportRow[];
	narrativeEvidence: OtdRiskNarrativeEvidence[];
}

export async function prepareOrganizationRiskReport(
	input: { organizationId: number },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now = new Date(),
): Promise<PreparedOtdRiskReport> {
	const { operations } = await dependencies.getOpenOperations({
		organizationId: input.organizationId,
	});
	const featureBatch = await dependencies.computeFeatures(
		{ organizationId: input.organizationId, operations },
		now,
	);
	const operationsById = new Map(operations.map((operation) => [operation.id, operation]));
	const featuresById = new Map(
		featureBatch.features.map((features) => [features.scheduledOperationId, features]),
	);

	const assessments = assessOperationRisks(
		featureBatch.features.flatMap((features) => {
			const operation = operationsById.get(features.scheduledOperationId);
			return operation?.assignedMachineId === null || operation === undefined
				? []
				: [{ features, machineId: operation.assignedMachineId }];
		}),
	);

	const rows = assessments.flatMap((assessment): OtdRiskReportRow[] => {
		const operation = operationsById.get(assessment.scheduledOperationId);
		if (!operation) return [];
		return [
			{
				...assessment,
				machineName: operation.machineName ?? `Machine ${assessment.machineId}`,
				workOrderRef: operation.workOrderRef,
				partNo: operation.partNo,
				operationName: operation.operationName,
				plannedFinishDate: operation.plannedFinishDate,
			},
		];
	});

	const narrativeEvidence = assessments.flatMap((assessment): OtdRiskNarrativeEvidence[] => {
		const features = featuresById.get(assessment.scheduledOperationId);
		if (!features) return [];
		return [
			{
				scheduledOperationId: assessment.scheduledOperationId,
				severity: assessment.severity,
				notStarted: features.notStarted,
				upstreamBlocked: features.upstreamBlocked,
				hoursShort: features.hoursShort,
				upcomingUnavailabilityHours: features.upcomingUnavailabilityHours,
				cycleTimeSource: features.cycleTimeSource,
			},
		];
	});

	return {
		organizationId: input.organizationId,
		openOperations: operations.length,
		flaggedOperations: assessments.length,
		atRisk: assessments.filter((assessment) => assessment.severity === "at risk").length,
		watch: assessments.filter((assessment) => assessment.severity === "watch").length,
		failedOperations: featureBatch.errors.length,
		errors: featureBatch.errors,
		assessments,
		rows,
		narrativeEvidence,
	};
}

export async function generateOrganizationRiskReport(
	input: { organizationId: number; outputPath?: string; metadata?: OtdRiskRunMetadata },
	dependencies: OtdRiskReportDependencies = defaultDependencies,
	now = new Date(),
): Promise<OtdRiskReportResult> {
	const prepared = await prepareOrganizationRiskReport(input, dependencies, now);

	const htmlResult = await dependencies.writeHtml(
		input.organizationId,
		prepared.rows,
		input.outputPath ?? `output/otd-risk-org-${input.organizationId}.html`,
		input.metadata,
	);

	return {
		organizationId: prepared.organizationId,
		openOperations: prepared.openOperations,
		flaggedOperations: prepared.flaggedOperations,
		atRisk: prepared.atRisk,
		watch: prepared.watch,
		failedOperations: prepared.failedOperations,
		errors: prepared.errors,
		assessments: prepared.assessments,
		...htmlResult,
		metadata: input.metadata,
	};
}

export const prepareOtdRiskReport = defineTool({
	name: "prepareOtdRiskReport",
	description:
		"Loads open operations once, computes risk features with bounded concurrency, classifies them deterministically, and returns flagged report rows plus exact narrative evidence without writing HTML.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
	}),
	output: v.object({
		organizationId: v.number(),
		openOperations: v.number(),
		flaggedOperations: v.number(),
		atRisk: v.number(),
		watch: v.number(),
		failedOperations: v.number(),
		errors: v.array(v.object({ scheduledOperationId: v.number(), error: v.string() })),
		rows: v.array(
			v.object({
				scheduledOperationId: v.number(),
				machineId: v.number(),
				machineName: v.string(),
				severity: v.union([v.literal("watch"), v.literal("at risk")]),
				explanation: v.string(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationName: v.string(),
				plannedFinishDate: v.string(),
				projectedFinishDate: v.nullable(v.string()),
			}),
		),
		narrativeEvidence: v.array(
			v.object({
				scheduledOperationId: v.number(),
				severity: v.union([v.literal("watch"), v.literal("at risk")]),
				notStarted: v.boolean(),
				upstreamBlocked: v.boolean(),
				hoursShort: v.nullable(v.number()),
				upcomingUnavailabilityHours: v.number(),
				cycleTimeSource: v.union([v.literal("observed"), v.literal("estimated")]),
			}),
		),
	}),
	async run({ input }) {
		const { assessments: _assessments, ...prepared } = await prepareOrganizationRiskReport(input);
		return prepared;
	},
});

export const generateOtdRiskReport = defineTool({
	name: "generateOtdRiskReport",
	description:
		"Generates a complete OTD risk report for one organization in a single call. It loads open operations once, computes all features with bounded concurrency, applies deterministic risk policy and narratives, and renders HTML without recomputing features.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		outputPath: v.optional(v.pipe(v.string(), v.minLength(1))),
		metadata: v.optional(
			v.object({
				executionMode: v.union([
					v.literal("llm"),
					v.literal("deterministic"),
					v.literal("fallback"),
				]),
				model: v.string(),
				toolsUsed: v.array(v.string()),
				skillsUsed: v.array(v.string()),
				narrativeSource: v.optional(
					v.union([v.literal("llm with validated fallback"), v.literal("deterministic")]),
				),
				llmNarratives: v.optional(v.number()),
				fallbackNarratives: v.optional(v.number()),
			}),
		),
	}),
	output: v.object({
		organizationId: v.number(),
		openOperations: v.number(),
		flaggedOperations: v.number(),
		atRisk: v.number(),
		watch: v.number(),
		failedOperations: v.number(),
		errors: v.array(
			v.object({
				scheduledOperationId: v.number(),
				error: v.string(),
			}),
		),
		outputPath: v.string(),
		operationsWritten: v.number(),
		machinesWritten: v.number(),
		metadata: v.optional(
			v.object({
				executionMode: v.union([
					v.literal("llm"),
					v.literal("deterministic"),
					v.literal("fallback"),
				]),
				model: v.string(),
				toolsUsed: v.array(v.string()),
				skillsUsed: v.array(v.string()),
				narrativeSource: v.optional(
					v.union([v.literal("llm with validated fallback"), v.literal("deterministic")]),
				),
				llmNarratives: v.optional(v.number()),
				fallbackNarratives: v.optional(v.number()),
			}),
		),
	}),
	async run({ input }) {
		const { assessments: _assessments, ...summary } = await generateOrganizationRiskReport(input);
		return summary;
	},
});
