import { defineTool } from "@flue/runtime";
import * as v from "valibot";

export const MAX_UNAPPROVED_CYCLE_MINUTES = 8 * 60;
export const MAX_UNAPPROVED_SETUP_MINUTES = 8 * 60;

export type PlanValueStatus = "valid" | "suspect" | "invalid" | "unit_uncertain";

export interface OperationPlanValueInput {
	scheduledOperationId: number;
	targetQuantity: number;
	plannedStartDate: string;
	plannedFinishDate: string;
	estimatedCycleTimeMinutes: number;
	estimatedSetupTimeMinutes: number;
	assignedMachineId: number | null;
}

export interface OperationPlanValidation {
	status: PlanValueStatus;
	projectionAllowedFromPlan: boolean;
	plannedWindowHours: number | null;
	impliedLoadHours: number | null;
	checks: Array<{
		code: string;
		status: "pass" | "warning" | "fail";
		message: string;
	}>;
	sourceRecords: string[];
	queryVersion: "operation-plan-values-v1";
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

export function validateOperationPlanValueInput(
	input: OperationPlanValueInput,
): OperationPlanValidation {
	const start = new Date(input.plannedStartDate);
	const finish = new Date(input.plannedFinishDate);
	const validDates = !Number.isNaN(start.getTime()) && !Number.isNaN(finish.getTime());
	const plannedWindowHours =
		validDates && finish > start ? round((finish.getTime() - start.getTime()) / 3_600_000) : null;
	const impliedLoadHours =
		input.targetQuantity > 0 &&
		input.estimatedCycleTimeMinutes > 0 &&
		input.estimatedSetupTimeMinutes >= 0
			? round(
					(input.estimatedSetupTimeMinutes +
						input.targetQuantity * input.estimatedCycleTimeMinutes) /
						60,
				)
			: null;
	const checks: OperationPlanValidation["checks"] = [
		{
			code: "target_quantity",
			status: input.targetQuantity > 0 ? "pass" : "fail",
			message:
				input.targetQuantity > 0
					? `Target quantity is ${input.targetQuantity}.`
					: "Target quantity must be greater than zero.",
		},
		{
			code: "estimated_cycle_time",
			status:
				input.estimatedCycleTimeMinutes <= 0
					? "fail"
					: input.estimatedCycleTimeMinutes >= MAX_UNAPPROVED_CYCLE_MINUTES
						? "warning"
						: "pass",
			message:
				input.estimatedCycleTimeMinutes <= 0
					? "Planned cycle time must be greater than zero."
					: input.estimatedCycleTimeMinutes >= MAX_UNAPPROVED_CYCLE_MINUTES
						? `Planned cycle time is ${input.estimatedCycleTimeMinutes} minutes per unit and requires factory confirmation.`
						: `Planned cycle time is ${input.estimatedCycleTimeMinutes} minutes per unit.`,
		},
		{
			code: "estimated_setup_time",
			status:
				input.estimatedSetupTimeMinutes < 0
					? "fail"
					: input.estimatedSetupTimeMinutes >= MAX_UNAPPROVED_SETUP_MINUTES
						? "warning"
						: "pass",
			message:
				input.estimatedSetupTimeMinutes < 0
					? "Planned setup time cannot be negative."
					: `Planned setup time is ${input.estimatedSetupTimeMinutes} minutes.`,
		},
		{
			code: "planned_window",
			status: plannedWindowHours === null ? "fail" : "pass",
			message:
				plannedWindowHours === null
					? "Planned finish must be later than planned start."
					: `Planned window is ${plannedWindowHours} hours.`,
		},
		{
			code: "assigned_machine",
			status: input.assignedMachineId === null ? "fail" : "pass",
			message:
				input.assignedMachineId === null
					? "No assigned machine is recorded."
					: `Assigned machine ID is ${input.assignedMachineId}.`,
		},
	];
	if (plannedWindowHours !== null && impliedLoadHours !== null) {
		checks.push({
			code: "load_window_consistency",
			status: impliedLoadHours > plannedWindowHours ? "warning" : "pass",
			message:
				impliedLoadHours > plannedWindowHours
					? `${input.targetQuantity} × ${input.estimatedCycleTimeMinutes} minutes plus setup implies ${impliedLoadHours} hours inside a ${plannedWindowHours}-hour window; the unit or planning definition is uncertain.`
					: `Implied planned load is ${impliedLoadHours} hours inside a ${plannedWindowHours}-hour window.`,
		});
	}
	const hasFailure = checks.some((check) => check.status === "fail");
	const unitUncertain =
		!hasFailure &&
		((plannedWindowHours !== null &&
			impliedLoadHours !== null &&
			impliedLoadHours > plannedWindowHours) ||
			input.estimatedCycleTimeMinutes >= MAX_UNAPPROVED_CYCLE_MINUTES);
	const hasWarning = checks.some((check) => check.status === "warning");
	const status: PlanValueStatus = hasFailure
		? "invalid"
		: unitUncertain
			? "unit_uncertain"
			: hasWarning
				? "suspect"
				: "valid";
	return {
		status,
		projectionAllowedFromPlan: status === "valid" || status === "suspect",
		plannedWindowHours,
		impliedLoadHours,
		checks,
		sourceRecords: [`scheduled_operations.id=${input.scheduledOperationId}`],
		queryVersion: "operation-plan-values-v1",
	};
}

export const validateOperationPlanValues = defineTool({
	name: "validateOperationPlanValues",
	description:
		"Validates raw target, cycle, setup, machine, and schedule-window values without silently changing units. Unsafe planned values are withheld from projections.",
	input: v.object({
		scheduledOperationId: v.number(),
		targetQuantity: v.number(),
		plannedStartDate: v.string(),
		plannedFinishDate: v.string(),
		estimatedCycleTimeMinutes: v.number(),
		estimatedSetupTimeMinutes: v.number(),
		assignedMachineId: v.nullable(v.number()),
	}),
	output: v.any(),
	async run({ input }) {
		return validateOperationPlanValueInput(input);
	},
});
