import type { DowntimeCauseSignal, DowntimeQualityExclusion } from "./getDowntimeCauseSignals.js";
import { assertRelationshipEvidence, type RelationshipEvidence } from "./relationshipEvidence.js";

export interface OperationRootCauseInput {
	scheduledOperationId: number;
	operationNumber: number;
	machineName: string;
	estimatedSetupTimeMinutes: number | null;
	actualSetupDurationMinutes: number;
	reworkRecorded: boolean;
	downtimeSignals: DowntimeCauseSignal[];
	downtimeExclusion?: DowntimeQualityExclusion | null;
}

function unavailable(
	claimType: string,
	claim: string,
	unsupportedConclusion: string,
	limitationReason: string,
	missingRelationships: string[],
	provenFacts: string[] = [],
): RelationshipEvidence {
	const conclusion = unsupportedConclusion.replace(/[.!?]+$/, "");
	const reason = limitationReason.replace(/[.!?]+$/, "");
	return assertRelationshipEvidence({
		claimType,
		claim,
		evidenceLevel: "unavailable",
		confidence: "none",
		provenFacts,
		unsupportedConclusion,
		limitationReason: `Confidence is low to declare ${conclusion.charAt(0).toLowerCase()}${conclusion.slice(1)} because ${reason.charAt(0).toLowerCase()}${reason.slice(1)}.`,
		missingRelationships,
		inputsUsed: [],
		sourceRecords: [],
		dataQualityIssues: [limitationReason],
	});
}

export function buildOperationRootCauseEvidence(
	input: OperationRootCauseInput,
): RelationshipEvidence[] {
	const evidence: RelationshipEvidence[] = [];
	const operationLabel = `Operation ${input.operationNumber}`;
	const directlyAttributedDowntime = input.downtimeSignals.filter(
		(signal) =>
			signal.evidenceLevel === "proven" &&
			signal.captureSource === "manual" &&
			signal.label !== "unclassified downtime",
	);
	const directlyLinkedAutomaticDowntime = input.downtimeSignals.filter(
		(signal) =>
			signal.evidenceLevel === "proven" &&
			(signal.captureSource === "auto" || signal.captureSource === "unknown"),
	);
	const inferredDowntime = input.downtimeSignals.filter(
		(signal) => signal.evidenceLevel === "inferred",
	);
	const correlatedDowntime = input.downtimeSignals.filter(
		(signal) => signal.evidenceLevel === "correlated",
	);
	if (input.downtimeExclusion) {
		evidence.push(
			assertRelationshipEvidence({
				claimType: "downtime_data_quality",
				claim: `${input.downtimeExclusion.eventCount} downtime records were excluded from continuous-loss calculations.`,
				evidenceLevel: "recorded",
				confidence: "high",
				supportsCausalConclusion: false,
				provenFacts: [`Truth tier 5: ${input.downtimeExclusion.reason}.`],
				missingRelationships: [],
				calculation:
					"Exclude downtime records whose elapsed interval is invalid or exceeds the approved eight-hour continuous-loss boundary.",
				inputsUsed: [
					{ label: "excluded events", value: input.downtimeExclusion.eventCount },
					{ label: "truth tier", value: input.downtimeExclusion.truthTier },
				],
				sourceRecords: input.downtimeExclusion.eventIds.map((id) => ({
					recordType: "downtime_events",
					recordId: id,
					relationship: "excluded by duration-quality boundary",
				})),
				dataQualityIssues: [input.downtimeExclusion.reason],
			}),
		);
	}

	if (directlyAttributedDowntime.length > 0) {
		const lostHours = directlyAttributedDowntime.reduce((sum, signal) => sum + signal.lostHours, 0);
		evidence.push(
			assertRelationshipEvidence({
				claimType: "downtime",
				claim: `${lostHours} downtime hours are directly linked to ${operationLabel}.`,
				evidenceLevel: "proven",
				confidence: "high",
				supportsCausalConclusion: true,
				provenFacts: directlyAttributedDowntime.map(
					(signal) =>
						`${signal.label}: ${signal.lostHours} hours through ${signal.truthLabel} (truth tier ${signal.truthTier}).`,
				),
				missingRelationships: [],
				calculation: "Sum clipped, directly linked downtime-event overlap durations.",
				inputsUsed: directlyAttributedDowntime.map((signal) => ({
					label: `${signal.label}; ${signal.truthLabel}; truth tier ${signal.truthTier}`,
					value: signal.lostHours,
				})),
				sourceRecords: directlyAttributedDowntime.flatMap((signal) =>
					signal.sourceRecords.map((record) => ({
						recordType: "downtime_events",
						recordId: record.split("=")[1],
						relationship: "directly linked through production_run_id",
					})),
				),
				dataQualityIssues: [],
			}),
		);
	} else if (directlyLinkedAutomaticDowntime.length > 0) {
		const stoppedHours = directlyLinkedAutomaticDowntime.reduce(
			(sum, signal) => sum + signal.lostHours,
			0,
		);
		evidence.push(
			assertRelationshipEvidence({
				claimType: "automatic_stoppage",
				claim: `${stoppedHours} stopped hours are directly linked to ${operationLabel}.`,
				evidenceLevel: "recorded",
				confidence: "high",
				supportsCausalConclusion: false,
				provenFacts: directlyLinkedAutomaticDowntime.map(
					(signal) =>
						`${signal.label}: ${signal.lostHours} hours through ${signal.truthLabel} (truth tier ${signal.truthTier}).`,
				),
				unsupportedConclusion: `The recorded stopped state proves the physical cause of ${operationLabel}'s delay.`,
				limitationReason:
					"Automatic machine-state detection establishes that production stopped, but it does not classify the physical reason.",
				missingRelationships: ["automatic stopped state to classified causal event"],
				calculation: "Sum clipped, directly linked automatic downtime overlap durations.",
				inputsUsed: directlyLinkedAutomaticDowntime.map((signal) => ({
					label: `${signal.label}; truth tier ${signal.truthTier}`,
					value: signal.lostHours,
				})),
				sourceRecords: directlyLinkedAutomaticDowntime.flatMap((signal) =>
					signal.sourceRecords.map((record) => ({
						recordType: "downtime_events",
						recordId: record.split("=")[1],
						relationship: "direct production-run link; automatic or unknown capture source",
					})),
				),
				dataQualityIssues: [],
			}),
		);
	} else if (inferredDowntime.length > 0) {
		const overlapHours = inferredDowntime.reduce((sum, signal) => sum + signal.lostHours, 0);
		evidence.push(
			assertRelationshipEvidence({
				claimType: "downtime",
				claim: `${overlapHours} downtime hours uniquely overlap ${operationLabel}.`,
				evidenceLevel: "inferred",
				confidence: "moderate",
				provenFacts: [`Downtime occurred on ${input.machineName} during the run window.`],
				unsupportedConclusion: `Downtime was a proven root cause of ${operationLabel}'s delay.`,
				limitationReason:
					"Confidence is low to declare downtime as the root cause because the event has no direct production-run link; attribution is based on a unique machine/time overlap.",
				missingRelationships: ["downtime event to production run"],
				calculation: "Sum clipped downtime overlap only where exactly one production run matched.",
				inputsUsed: inferredDowntime.map((signal) => ({
					label: `${signal.label}; ${signal.truthLabel}; truth tier ${signal.truthTier}`,
					value: signal.lostHours,
				})),
				sourceRecords: inferredDowntime.flatMap((signal) =>
					signal.sourceRecords.map((record) => ({
						recordType: "downtime_events",
						recordId: record.split("=")[1],
						relationship: "unique machine/time overlap",
					})),
				),
				dataQualityIssues: ["downtime event has no production_run_id"],
			}),
		);
	} else if (correlatedDowntime.length > 0) {
		evidence.push(
			assertRelationshipEvidence({
				claimType: "downtime",
				claim: `Downtime occurred on ${input.machineName} during the relevant period.`,
				evidenceLevel: "correlated",
				confidence: "low",
				provenFacts: correlatedDowntime.map(
					(signal) =>
						`${signal.label} overlapped the period for ${signal.observedOverlapHours} hours.`,
				),
				unsupportedConclusion: `The downtime belongs to or caused the delay of ${operationLabel}.`,
				limitationReason:
					"Confidence is low to declare this downtime belongs to or caused the operation delay because downtime records are not linked to production runs and multiple runs overlap on the machine.",
				missingRelationships: [
					"downtime event to production run",
					"production run to one unambiguous scheduled operation",
				],
				inputsUsed: correlatedDowntime.map((signal) => ({
					label: `${signal.label}; ${signal.truthLabel}; truth tier ${signal.truthTier}; candidate runs`,
					value: signal.candidateRunCount,
				})),
				sourceRecords: correlatedDowntime.flatMap((signal) =>
					signal.sourceRecords.map((record) => ({
						recordType: "downtime_events",
						recordId: record.split("=")[1],
						relationship: "ambiguous machine/time overlap",
					})),
				),
				dataQualityIssues: ["multiple production runs overlap each downtime event"],
			}),
		);
	}

	if (input.actualSetupDurationMinutes > 0 && input.estimatedSetupTimeMinutes !== null) {
		const overrunMinutes = input.actualSetupDurationMinutes - input.estimatedSetupTimeMinutes;
		evidence.push(
			assertRelationshipEvidence({
				claimType: "setup",
				claim:
					overrunMinutes > 0
						? `Recorded setup exceeded plan by ${overrunMinutes} minutes.`
						: "Recorded setup did not exceed its planned duration.",
				evidenceLevel: "proven",
				confidence: "high",
				supportsCausalConclusion: overrunMinutes > 0,
				provenFacts: [
					`Actual setup duration is ${input.actualSetupDurationMinutes} minutes.`,
					`Planned setup duration is ${input.estimatedSetupTimeMinutes} minutes.`,
				],
				missingRelationships: [],
				calculation: "actual setup duration - planned setup duration",
				inputsUsed: [
					{ label: "actual setup minutes", value: input.actualSetupDurationMinutes },
					{ label: "planned setup minutes", value: input.estimatedSetupTimeMinutes },
				],
				sourceRecords: [
					{
						recordType: "production_time_logs",
						relationship: "setup session linked through production_run_id",
					},
				],
				dataQualityIssues: [],
			}),
		);
	} else if (input.actualSetupDurationMinutes > 0) {
		evidence.push(
			unavailable(
				"setup",
				`${operationLabel} has ${input.estimatedSetupTimeMinutes ?? "no"} minutes of planned setup.`,
				"Setup overrun caused the delay.",
				"No completed actual setup session or duration is recorded.",
				["setup time log to production run", "production run to scheduled operation"],
				input.estimatedSetupTimeMinutes === null
					? []
					: [`Planned setup is ${input.estimatedSetupTimeMinutes} minutes.`],
			),
		);
	}

	const noLoad = input.downtimeSignals.some((signal) => /\bNO LOAD\b/i.test(signal.label));
	if (noLoad) {
		evidence.push(
			unavailable(
				"material",
				"A NO LOAD event was recorded on the machine.",
				"A material shortage caused the operation delay.",
				"The database does not identify a missing material, affected operation, required quantity, or resolution time.",
				["material hold or shortage to scheduled operation"],
				["A downtime reason contains NO LOAD."],
			),
		);
	}

	if (input.reworkRecorded) {
		evidence.push(
			unavailable(
				"quality",
				"Rework-related production data is recorded.",
				"A quality defect caused the delay.",
				"No linked inspection, defect, rejection, scrap, or quality-hold record exists.",
				["quality event to production run or scheduled operation"],
				["The operation or part is marked as rework."],
			),
		);
	}

	const toolingWait = input.downtimeSignals.some((signal) => /WTG FOR TOOLS/i.test(signal.label));
	if (toolingWait) {
		evidence.push(
			unavailable(
				"tooling",
				"A tooling-wait reason was recorded during machine downtime.",
				"Tooling failure or a tool change caused the delay.",
				"The event does not identify a tool, tool failure, tool-life condition, or directly affected operation.",
				["tooling event to production run or scheduled operation"],
				["A downtime reason contains WTG FOR TOOLS."],
			),
		);
	}

	const stoppedSignal = input.downtimeSignals.find((signal) =>
		/\b(STOPPED|FEED_HOLD|OPTIONAL_STOP|PROGRAM_STOPPED|INTERRUPTED)\b/i.test(signal.label),
	);
	if (stoppedSignal) {
		evidence.push(
			unavailable(
				"machine_alarm",
				"The machine entered a recorded stopped state.",
				"A machine alarm or specific machine failure caused the delay.",
				"No alarm code, failure detail, or alarm-to-production-run relationship is recorded.",
				["machine alarm to production run", "alarm code and failure detail"],
				[`${stoppedSignal.label} was recorded.`],
			),
			unavailable(
				"machine_stoppage_root_cause",
				`${input.machineName} had ${stoppedSignal.observedOverlapHours} hours of recorded stopped-state overlap.`,
				"A stopped machine state identifies the shop-floor root cause.",
				"Machine-state or downtime telemetry records that the machine stopped but does not identify whether tooling, material, maintenance, quality, setup, or operator availability explains the stop.",
				["machine stopped state to a classified causal event and production run"],
				[
					`${stoppedSignal.label} was recorded for ${stoppedSignal.observedOverlapHours} hours of overlap.`,
				],
			),
		);
	}

	const maintenanceSignal = input.downtimeSignals.find((signal) =>
		/\b(MAINTENANCE|REPAIR|SERVICE|BREAKDOWN)\b/i.test(signal.label),
	);
	if (maintenanceSignal) {
		evidence.push(
			unavailable(
				"maintenance",
				`A machine event labelled ${maintenanceSignal.label} was recorded.`,
				"Maintenance caused the operation delay.",
				"No maintenance work order, repair record, or maintenance-to-operation link exists.",
				["maintenance work order to downtime event and scheduled operation"],
				[`Downtime or state evidence contains ${maintenanceSignal.label}.`],
			),
		);
	}

	return evidence;
}
