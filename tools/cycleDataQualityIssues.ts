export type DataQualityIssueSeverity = "critical" | "high" | "medium" | "low";

export type DataQualityIssueScope = "cycle" | "run" | "downtime_event" | "history" | "operation";

export type ConfidenceImpact = "blocking" | "major" | "moderate" | "minor";

export type AnalysisEffect =
	| "exclude_affected_cycle"
	| "use_with_reduced_confidence"
	| "informational";

export type CycleStartFallbackSource =
	| "cutting_signal"
	| "execution_signal"
	| "availability_active"
	| "sample_time_minus_cycle_time";

export type BaselineSource = "historical" | "estimated_plan";

type IssueDefinition = {
	severity: DataQualityIssueSeverity;
	scope: DataQualityIssueScope;
	confidenceImpact: ConfidenceImpact;
	analysisEffect: AnalysisEffect;
	businessMeaning: string;
};

/**
 * The canonical registry for cycle data-quality issues.
 *
 * Severity describes the issue's impact on analysis, not blame or operational
 * seriousness. Producers supply only a code and evidence; the registry owns all
 * other metadata so separate tools cannot assign conflicting meanings.
 */
export const DATA_QUALITY_ISSUE_DEFINITIONS = {
	cycle_duration_nonpositive: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning:
			"The cycle duration is zero or negative, so the cycle cannot support pace analysis.",
	},
	cycle_time_null_or_nonpositive: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning:
			"The machine cycle time is missing, zero, or negative, so the cycle is not defensible.",
	},
	cycle_start_after_cycle_end: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning:
			"The inferred cycle start occurs after its completion time, so the cycle boundaries are invalid.",
	},
	missing_cycle_end: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning: "The cycle has no accepted completion time and cannot be measured.",
	},
	no_defensible_cycle_start: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning: "No reliable telemetry signal could establish when the cycle started.",
	},
	invalid_short_standard_cycle: {
		severity: "critical",
		scope: "cycle",
		confidenceImpact: "blocking",
		analysisEffect: "exclude_affected_cycle",
		businessMeaning:
			"A STANDARD cycle is too short to be defensible and is excluded from production pace.",
	},
	manual_output_without_cycle_evidence: {
		severity: "high",
		scope: "run",
		confidenceImpact: "major",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"A production session reports output but has no corresponding machine cycle evidence.",
	},
	no_linked_standard_cycles_for_positive_output: {
		severity: "high",
		scope: "run",
		confidenceImpact: "major",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"The run reports completed output but has no linked STANDARD production cycles.",
	},
	part_events_missing_run_link: {
		severity: "high",
		scope: "run",
		confidenceImpact: "major",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Machine part events are not linked to a production run, weakening direct run-level analysis.",
	},
	part_events_missing_scheduled_operation_link: {
		severity: "high",
		scope: "operation",
		confidenceImpact: "major",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Machine part events are not linked to a scheduled operation, weakening operation-level analysis.",
	},
	severe_quantity_cycle_mismatch: {
		severity: "high",
		scope: "run",
		confidenceImpact: "major",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Reported output differs materially from linked STANDARD machine cycle evidence.",
	},
	quantity_cycle_mismatch: {
		severity: "medium",
		scope: "run",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning: "Reported output does not match the linked STANDARD machine cycle evidence.",
	},
	downtime_missing_run_link: {
		severity: "medium",
		scope: "downtime_event",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning: "A downtime event overlaps one run but is not directly linked to that run.",
	},
	downtime_ambiguous_run_link: {
		severity: "medium",
		scope: "downtime_event",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"A downtime event overlaps multiple runs, so its run association is ambiguous.",
	},
	spindle_start_inferred_from_fallback: {
		severity: "medium",
		scope: "cycle",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"The cycle start was inferred from a weaker signal because spindle-state telemetry was unavailable.",
	},
	duration_equals_spindle_time_logging_artifact: {
		severity: "medium",
		scope: "run",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Logged duration exactly matches spindle time, which may indicate logging behavior rather than complete cutting evidence.",
	},
	suspicious_short_cycle: {
		severity: "medium",
		scope: "cycle",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"The cycle is materially shorter than its comparison baseline and requires contextual review.",
	},
	setup_warmup_candidate: {
		severity: "medium",
		scope: "cycle",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Short spindle activity near run startup may be setup or warmup rather than STANDARD production.",
	},
	inter_cycle_warmup_candidate: {
		severity: "medium",
		scope: "cycle",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"Short spindle activity between accepted cycles may be warmup rather than STANDARD production.",
	},
	possible_multi_part_cycle_needs_confirmation: {
		severity: "medium",
		scope: "operation",
		confidenceImpact: "moderate",
		analysisEffect: "use_with_reduced_confidence",
		businessMeaning:
			"A repeated non-1:1 output-to-cycle ratio may indicate multi-part production but requires explicit confirmation.",
	},
	limited_history: {
		severity: "low",
		scope: "history",
		confidenceImpact: "minor",
		analysisEffect: "informational",
		businessMeaning:
			"There are too few comparable prior runs to support a strong historical baseline.",
	},
	high_historical_variation: {
		severity: "low",
		scope: "history",
		confidenceImpact: "minor",
		analysisEffect: "informational",
		businessMeaning: "Comparable historical cycle durations vary enough to weaken the baseline.",
	},
	estimated_baseline_used: {
		severity: "low",
		scope: "history",
		confidenceImpact: "minor",
		analysisEffect: "informational",
		businessMeaning:
			"The analysis used an estimated baseline because defensible historical evidence was unavailable.",
	},
	fallback_to_planned_cycle_duration: {
		severity: "low",
		scope: "operation",
		confidenceImpact: "minor",
		analysisEffect: "informational",
		businessMeaning:
			"The analysis used planned cycle duration because stronger observed pace evidence was unavailable.",
	},
} as const satisfies Record<string, IssueDefinition>;

export type DataQualityIssueCode = keyof typeof DATA_QUALITY_ISSUE_DEFINITIONS;

export type AmbiguousDowntimeCandidate = {
	productionRunId: number;
	overlapMinutes: number;
};

export type WarmupContextSignal =
	| "before_first_standard_cycle"
	| "between_standard_cycles"
	| "no_manual_quantity_increase"
	| "part_count_did_not_advance"
	| "repeated_short_cluster"
	| "no_normal_production_pattern";

/** Facts required to audit each issue. */
export type EvidenceByIssueCode = {
	cycle_duration_nonpositive: {
		productionRunId: number;
		cycleEnd: string;
		previousAcceptedBoundary: string;
		cycleDurationSeconds: number;
	};
	cycle_time_null_or_nonpositive: {
		productionRunId: number;
		partEventSampleTime: string;
		partCount: number;
		machineCycleTimeSeconds: number | null;
	};
	cycle_start_after_cycle_end: {
		productionRunId: number;
		cycleStart: string;
		cycleEnd: string;
	};
	missing_cycle_end: {
		productionRunId: number;
		partCount: number;
		previousAcceptedBoundary: string;
	};
	no_defensible_cycle_start: {
		productionRunId: number;
		cycleEnd: string;
		previousAcceptedBoundary: string;
		fallbackSourcesChecked: CycleStartFallbackSource[];
	};
	invalid_short_standard_cycle: {
		productionRunId: number;
		cycleStart: string;
		cycleEnd: string;
		cycleDurationSeconds: number;
		baselineDurationSeconds: number;
		baselineSource: BaselineSource;
		ratioToBaseline: number;
	};
	manual_output_without_cycle_evidence: {
		productionRunId: number;
		timeLogId: number;
		quantityInSession: number;
		partEventCount: number;
	};
	no_linked_standard_cycles_for_positive_output: {
		productionRunId: number;
		quantityProduced: number;
		linkedStandardCycleCount: number;
	};
	part_events_missing_run_link: {
		partEventSampleTime: string;
		machineId: string;
		partCount: number;
		scheduledOperationId: number | null;
	};
	part_events_missing_scheduled_operation_link: {
		partEventSampleTime: string;
		machineId: string;
		partCount: number;
		productionRunId: number | null;
	};
	severe_quantity_cycle_mismatch: {
		productionRunId: number;
		quantityProduced: number;
		standardCycleCount: number;
		difference: number;
		mismatchRatio: number;
	};
	quantity_cycle_mismatch: {
		productionRunId: number;
		quantityProduced: number;
		standardCycleCount: number;
		difference: number;
	};
	downtime_missing_run_link: {
		downtimeEventId: number;
		machineId: number;
		inferredProductionRunId: number;
		overlapMinutes: number;
	};
	downtime_ambiguous_run_link: {
		downtimeEventId: number;
		machineId: number;
		candidates: AmbiguousDowntimeCandidate[];
	};
	spindle_start_inferred_from_fallback: {
		productionRunId: number;
		cycleEnd: string;
		previousAcceptedBoundary: string;
		inferredCycleStart: string;
		fallbackUsed: CycleStartFallbackSource;
	};
	duration_equals_spindle_time_logging_artifact: {
		productionRunId: number;
		timeLogId: number;
		durationMinutes: number;
		spindleTimeMinutes: number;
	};
	suspicious_short_cycle: {
		productionRunId: number;
		cycleStart: string;
		cycleEnd: string;
		cycleDurationSeconds: number;
		baselineDurationSeconds: number;
		baselineSource: BaselineSource;
		ratioToBaseline: number;
	};
	setup_warmup_candidate: {
		productionRunId: number;
		cycleStart: string;
		cycleEnd: string;
		spindleActiveSeconds: number;
		plannedCycleDurationSeconds: number;
		spindleToPlanRatio: number;
		contextSignals: WarmupContextSignal[];
	};
	inter_cycle_warmup_candidate: {
		productionRunId: number;
		cycleStart: string;
		cycleEnd: string;
		spindleActiveSeconds: number;
		plannedCycleDurationSeconds: number;
		spindleToPlanRatio: number;
		contextSignals: WarmupContextSignal[];
	};
	possible_multi_part_cycle_needs_confirmation: {
		partNo: string;
		operationNumber: number;
		comparableRunCount: number;
		quantityProduced: number;
		standardCycleCount: number;
		observedPartsPerCycle: number;
	};
	limited_history: {
		partNo: string;
		operationNumber: number;
		comparableRunCount: number;
		requiredRunCount: number;
	};
	high_historical_variation: {
		partNo: string;
		operationNumber: number;
		comparableRunCount: number;
		medianCycleDurationSeconds: number;
		spreadSeconds: number;
	};
	estimated_baseline_used: {
		partNo: string;
		operationNumber: number;
		baselineDurationSeconds: number;
		comparableRunCount: number;
	};
	fallback_to_planned_cycle_duration: {
		scheduledOperationId: number;
		plannedCycleDurationSeconds: number;
		defensibleCurrentCycleCount: number;
		comparableHistoricalRunCount: number;
	};
};

export type DataQualityIssueFor<C extends DataQualityIssueCode> = {
	code: C;
	severity: (typeof DATA_QUALITY_ISSUE_DEFINITIONS)[C]["severity"];
	scope: (typeof DATA_QUALITY_ISSUE_DEFINITIONS)[C]["scope"];
	confidenceImpact: (typeof DATA_QUALITY_ISSUE_DEFINITIONS)[C]["confidenceImpact"];
	analysisEffect: (typeof DATA_QUALITY_ISSUE_DEFINITIONS)[C]["analysisEffect"];
	businessMeaning: (typeof DATA_QUALITY_ISSUE_DEFINITIONS)[C]["businessMeaning"];
	evidence: EvidenceByIssueCode[C];
};

/** A discriminated union that preserves the evidence shape associated with each code. */
export type DataQualityIssue = {
	[C in DataQualityIssueCode]: DataQualityIssueFor<C>;
}[DataQualityIssueCode];

export const DATA_QUALITY_ISSUE_CODES = Object.keys(
	DATA_QUALITY_ISSUE_DEFINITIONS,
) as DataQualityIssueCode[];

/**
 * Creates an issue with canonical metadata. Callers cannot override severity,
 * scope, confidence impact, analysis effect, or business meaning.
 */
export function createDataQualityIssue<C extends DataQualityIssueCode>(
	code: C,
	evidence: EvidenceByIssueCode[C],
): DataQualityIssueFor<C> {
	return {
		code,
		...DATA_QUALITY_ISSUE_DEFINITIONS[code],
		evidence,
	} as DataQualityIssueFor<C>;
}
