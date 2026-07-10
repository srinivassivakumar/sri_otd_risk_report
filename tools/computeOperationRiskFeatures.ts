import { defineTool } from "@flue/runtime";
import * as v from "valibot";

export const computeOperationRiskFeatures = defineTool({
	name: "computeOperationRiskFeatures",
	description:
		"Computes OTD risk features for a single operation. Detects whether the operation hasn't started yet past its planned start date, calculates rates and projected finish, and flags risk factors. Pure computation — no database access.",
	input: v.object({
		operationId: v.number(),
		targetQuantity: v.number(),
		plannedStartDate: v.string(),
		plannedFinishDate: v.string(),
		estimatedCycleTimeMinutes: v.number(),
		status: v.string(),
		actualStartTime: v.nullable(v.string()),
		unitsProduced: v.number(),
		hasActiveRun: v.boolean(),
		upstreamComplete: v.boolean(),
	}),
	output: v.object({
		operationId: v.number(),
		notStarted: v.boolean(),
		riskLevel: v.union([
			v.literal("high"),
			v.literal("medium"),
			v.literal("low"),
			v.literal("none"),
		]),
		riskScore: v.number(),
		riskFactors: v.array(v.string()),
		remainingUnits: v.number(),
		remainingWorkMinutes: v.nullable(v.number()),
		timeUntilDeadlineMinutes: v.number(),
		requiredRate: v.nullable(v.number()),
		actualRate: v.nullable(v.number()),
		projectedFinishDate: v.nullable(v.string()),
	}),
	run({ input }) {
		const now = new Date();
		const plannedStart = new Date(input.plannedStartDate);
		const deadline = new Date(input.plannedFinishDate);
		const timeUntilDeadlineMinutes = Math.max(0, (deadline.getTime() - now.getTime()) / 60000);

		const remainingUnits = Math.max(0, input.targetQuantity - input.unitsProduced);

		const notStarted = input.actualStartTime === null && plannedStart < now;

		const riskFactors: string[] = [];

		if (input.status === "completed" || input.status === "cancelled") {
			return {
				operationId: input.operationId,
				notStarted: false as const,
				riskLevel: "none" as const,
				riskScore: 0,
				riskFactors: [] as string[],
				remainingUnits: 0,
				remainingWorkMinutes: 0,
				timeUntilDeadlineMinutes: 0,
				requiredRate: null as null,
				actualRate: null as null,
				projectedFinishDate: null as null,
			};
		}

		if (notStarted) {
			riskFactors.push(
				"Operation has not started production yet and is past its planned start date",
			);
		}

		if (!input.upstreamComplete) {
			riskFactors.push("Upstream operations are not all complete");
		}

		if (timeUntilDeadlineMinutes <= 0) {
			riskFactors.push("Already past planned finish date");
		}

		let actualRate: number | null = null;
		let requiredRate: number | null = null;
		let projectedFinishDate: string | null = null;
		let remainingWorkMinutes: number | null = null;

		if (notStarted) {
			requiredRate = null;
			actualRate = null;
			projectedFinishDate = null;
			remainingWorkMinutes = null;
		} else if (input.hasActiveRun && input.unitsProduced > 0 && input.actualStartTime) {
			const actualStart = new Date(input.actualStartTime);
			const elapsedMs = now.getTime() - actualStart.getTime();
			const elapsedMinutes = Math.max(1, elapsedMs / 60000);

			actualRate = input.unitsProduced / elapsedMinutes;

			const workLeft = remainingUnits * input.estimatedCycleTimeMinutes;
			remainingWorkMinutes = Math.round(workLeft);

			if (actualRate > 0) {
				const remainingMinutes = remainingUnits / actualRate;
				projectedFinishDate = new Date(now.getTime() + remainingMinutes * 60000).toISOString();

				if (new Date(projectedFinishDate) > deadline) {
					riskFactors.push(`Projected finish is after planned deadline`);
				}
			}

			const deadlineElapsed = Math.max(0, (deadline.getTime() - actualStart.getTime()) / 60000);
			requiredRate = deadlineElapsed > 0 ? remainingUnits / deadlineElapsed : null;

			if (actualRate && requiredRate && actualRate < requiredRate) {
				riskFactors.push(
					`Actual rate (${(actualRate * 60).toFixed(1)}/hr) is below required rate (${(requiredRate * 60).toFixed(1)}/hr)`,
				);
			}
		} else {
			remainingWorkMinutes = Math.round(remainingUnits * input.estimatedCycleTimeMinutes);

			const deadlineElapsed = Math.max(0, timeUntilDeadlineMinutes);
			requiredRate = deadlineElapsed > 0 ? remainingUnits / deadlineElapsed : null;

			actualRate = null;
			projectedFinishDate = null;
		}

		let riskScore = 0;

		if (timeUntilDeadlineMinutes <= 0) {
			riskScore += 50;
		}

		if (notStarted) {
			riskScore += 40;
		}

		if (!input.upstreamComplete) {
			riskScore += 20;
		}

		if (input.status === "scheduled" && !input.hasActiveRun) {
			if (timeUntilDeadlineMinutes < (remainingWorkMinutes ?? 0) * 2) {
				riskScore += 20;
			}
		}

		if (actualRate && requiredRate && actualRate < requiredRate) {
			const ratio = actualRate / requiredRate;
			riskScore += Math.round((1 - ratio) * 30);
		}

		riskScore = Math.min(100, riskScore);

		let riskLevel: "high" | "medium" | "low" | "none";

		if (riskScore >= 60) {
			riskLevel = "high";
		} else if (riskScore >= 30) {
			riskLevel = "medium";
		} else if (riskScore > 0) {
			riskLevel = "low";
		} else {
			riskLevel = "none";
		}

		if (riskFactors.length === 0) {
			riskFactors.push("No significant risk factors identified");
		}

		return {
			operationId: input.operationId,
			notStarted,
			riskLevel,
			riskScore,
			riskFactors,
			remainingUnits,
			remainingWorkMinutes,
			timeUntilDeadlineMinutes: Math.round(timeUntilDeadlineMinutes),
			requiredRate,
			actualRate,
			projectedFinishDate,
		};
	},
});
