export interface OtdMetricDefinition {
	metricId: string;
	version: string;
	meaning: string;
	formula: string;
	unit: string;
	requiredInputs: string[];
	validWhen: string[];
	rounding: string;
	invalidResult: "unavailable";
	sourceDomains: string[];
}

export const OTD_METRIC_DEFINITIONS = {
	paceGapPercent: {
		metricId: "pace_gap_percent",
		version: "1.0",
		meaning:
			"How far the observed production rate is below the rate required to finish the remaining quantity by plan.",
		formula: "(required_rate - actual_rate) / required_rate * 100",
		unit: "percent",
		requiredInputs: ["remaining_quantity", "remaining_available_hours", "observed_cycle_time"],
		validWhen: [
			"remaining_quantity > 0",
			"remaining_available_hours > 0",
			"required_rate > 0",
			"actual_rate > 0",
		],
		rounding: "two decimal places",
		invalidResult: "unavailable",
		sourceDomains: [
			"scheduled_operations",
			"production_runs",
			"part_events",
			"machine capacity calendar",
		],
	},
	capacityShortfallHours: {
		metricId: "capacity_shortfall_hours",
		version: "1.0",
		meaning:
			"How many productive hours the remaining work exceeds usable machine capacity before the planned finish.",
		formula: "projected_remaining_production_hours - remaining_available_capacity_hours",
		unit: "hours",
		requiredInputs: [
			"remaining_quantity",
			"current_or_estimated_cycle_time",
			"remaining_available_capacity_hours",
		],
		validWhen: [
			"remaining_quantity >= 0",
			"current_or_estimated_cycle_time > 0",
			"remaining_available_capacity_hours >= 0",
		],
		rounding: "two decimal places; floor negative results at zero",
		invalidResult: "unavailable",
		sourceDomains: [
			"scheduled_operations",
			"production_runs",
			"part_events",
			"machine_unavailabilities",
			"factory calendar",
		],
	},
	historicalCycleGapPercent: {
		metricId: "historical_cycle_gap_percent",
		version: "1.0",
		meaning:
			"How much slower the current observed cycle is than the median of the approved historical comparison cohort.",
		formula:
			"(current_observed_cycle_time - historical_median_cycle_time) / historical_median_cycle_time * 100",
		unit: "percent",
		requiredInputs: [
			"current_observed_cycle_time",
			"historical_median_cycle_time",
			"valid_historical_sample_size",
		],
		validWhen: [
			"cycle_time_source = observed",
			"valid_historical_sample_size >= 3",
			"0.1 <= current_cycle_time / historical_median_cycle_time <= 10",
			"configured comparable-job filters passed",
		],
		rounding: "two decimal places",
		invalidResult: "unavailable",
		sourceDomains: ["scheduled_operations", "part_events", "machines"],
	},
	workOrderLatenessHours: {
		metricId: "projected_work_order_lateness_hours",
		version: "1.0",
		meaning:
			"How much later the projected terminal work-order finish is than the latest planned work-order finish.",
		formula: "max(0, projected_terminal_work_order_finish - planned_terminal_work_order_finish)",
		unit: "hours",
		requiredInputs: [
			"remaining operation sequence",
			"planned operation windows",
			"operation projected finishes",
		],
		validWhen: ["at least one remaining operation exists", "planned timestamps are valid"],
		rounding: "two decimal places",
		invalidResult: "unavailable",
		sourceDomains: ["scheduled_operations", "computed operation projections"],
	},
	workOrderDriverImpactHours: {
		metricId: "work_order_driver_impact_hours",
		version: "1.0",
		meaning:
			"How much the selected operation's own projected delay contributes to the terminal work-order finish in the inferred sequence.",
		formula:
			"current_projected_work_order_finish - counterfactual_finish_with_operation_restored_to_plan",
		unit: "hours",
		requiredInputs: [
			"current work-order projection",
			"counterfactual work-order projection",
			"operation sequence",
		],
		validWhen: ["work-order projection is available", "counterfactual projection is available"],
		rounding: "two decimal places; floor negative results at zero",
		invalidResult: "unavailable",
		sourceDomains: ["scheduled_operations", "computed work-order routing projection"],
	},
	machinePlannedOverlapCount: {
		metricId: "machine_planned_window_overlap_count",
		version: "1.0",
		meaning:
			"How many other open operations assigned to the same machine have planned windows overlapping the target operation.",
		formula:
			"count(other open operations where other_start < target_finish and other_finish > target_start)",
		unit: "operations",
		requiredInputs: [
			"assigned_machine_id",
			"operation status",
			"planned_start_date",
			"planned_finish_date",
		],
		validWhen: ["assigned machine exists", "planned timestamps are valid"],
		rounding: "whole number",
		invalidResult: "unavailable",
		sourceDomains: ["scheduled_operations", "machines"],
	},
} as const satisfies Record<string, OtdMetricDefinition>;

export type OtdMetricName = keyof typeof OTD_METRIC_DEFINITIONS;

export function metricFormula(name: OtdMetricName): string {
	return OTD_METRIC_DEFINITIONS[name].formula;
}
