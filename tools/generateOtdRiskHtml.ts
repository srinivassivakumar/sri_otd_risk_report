import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { commitOtdRiskSnapshot } from "../state/otdRiskHistory.js";
import type { OtdRiskDiagnosis } from "./otdRiskDiagnosis.js";
import type { DataSourceVerification } from "./verifyDataSource.js";

export interface OtdRiskReportRow {
	scheduledOperationId: number;
	machineId: number;
	machineName: string;
	operationNumber?: number;
	severity: "watch" | "at risk";
	explanation: string;
	workOrderRef: string;
	partNo: string;
	operationName: string;
	plannedFinishDate: string;
	projectedFinishDate: string | null;
	evidencePanels?: EvidencePanel[];
}

export interface EvidencePanel {
	label: string;
	entityType?:
		| "work_order"
		| "operation"
		| "machine"
		| "part"
		| "customer"
		| "routing_step"
		| "metric"
		| "cause_or_signal";
	why: string;
	calculation: string;
	inputsUsed: string[];
	sourceRecords: string[];
	whatItDoes?: string;
	whyItMatters?: string;
	currentState?: string;
	evidenceLevel?: "proven" | "recorded" | "inferred" | "correlated" | "unavailable";
	confidence?: "high" | "moderate" | "low" | "none";
	provenFacts?: string[];
	inferredFacts?: string[];
	unsupportedConclusion?: string;
	limitationReason?: string;
	missingRelationships?: string[];
	dataQualityIssues?: string[];
	warning?: string;
}

export interface OtdWorkOrderReport {
	workOrderRef: string;
	partNo: string;
	severity: "watch" | "at risk";
	riskScore: number;
	confidence: "low" | "moderate" | "high";
	riskDiagnosis?: OtdRiskDiagnosis;
	drivingScheduledOperationId: number;
	projectedWorkOrderFinishDate: string | null;
	projectedWorkOrderLateHours: number | null;
	whyNow: string;
	explanation: string;
	evidencePanels: EvidencePanel[];
	explanationSource: "llm" | "deterministic fallback";
}

export interface OtdRiskRunMetadata {
	executionMode: "llm" | "deterministic" | "fallback";
	model: string;
	toolsUsed: string[];
	evidenceComponentsUsed?: string[];
	modelRuntime?: string;
	skillsUsed: string[];
	narrativeSource?: "llm with validated fallback" | "deterministic";
	llmNarratives?: number;
	fallbackNarratives?: number;
	dataSource?: DataSourceVerification;
}

const defaultRunMetadata: OtdRiskRunMetadata = {
	executionMode: "deterministic",
	model: "Not used (deterministic mode)",
	toolsUsed: ["generateOtdRiskReport"],
	skillsUsed: [],
	narrativeSource: "deterministic",
	llmNarratives: 0,
	fallbackNarratives: 0,
};

export type EnrichedAssessment = OtdRiskReportRow;

export function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function monthNames(): string[] {
	return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
}

function formatDate(iso: string | null): string {
	if (!iso) return "—";
	const d = new Date(iso);
	const months = monthNames();
	return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function formatSnapshotTime(iso: string, timezone: string): string {
	return new Intl.DateTimeFormat("en-GB", {
		timeZone: timezone,
		day: "2-digit",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		timeZoneName: "short",
	}).format(new Date(iso));
}

function severityWeight(severity: "watch" | "at risk"): number {
	return severity === "at risk" ? 1 : 0;
}

function machineSeverityWeight(ops: OtdRiskReportRow[]): number {
	return ops.reduce((max, op) => Math.max(max, severityWeight(op.severity)), 0);
}

function severityLabel(severity: "watch" | "at risk"): string {
	return severity === "at risk" ? "At risk" : "Watch";
}

type EvidenceSection = [title: string, value: string];

function firstSentence(value: string): string {
	return (
		value
			.trim()
			.split(/(?<=[.!?])\s+/u)[0]
			?.trim() ?? ""
	);
}

function conciseItems(values: string[], maximum: number): string {
	return values.slice(0, maximum).join("; ");
}

function formatSourceRecord(record: string): string {
	const idMatch = record.match(/^([a-zA-Z0-9_]+)\.id=(.+)$/);
	if (idMatch) return `Table: ${idMatch[1]} | Row ID: ${idMatch[2]}`;
	const lookupMatch = record.match(/^([a-zA-Z0-9_]+)\s+for\s+([a-zA-Z0-9_]+)=(.+)$/);
	if (lookupMatch) {
		return `Table: ${lookupMatch[1]} | Lookup column: ${lookupMatch[2]} | Lookup value: ${lookupMatch[3]}`;
	}
	const fieldMatch = record.match(/^([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+)=(.+)$/);
	if (fieldMatch) {
		return `Table: ${fieldMatch[1]} | Lookup column: ${fieldMatch[2]} | Lookup value: ${fieldMatch[3]}`;
	}
	const relationshipMatch = record.match(/^([a-zA-Z0-9_]+)(?:\.id=([^:]+))?:\s*(.+)$/);
	if (relationshipMatch) {
		return `Table: ${relationshipMatch[1]}${
			relationshipMatch[2] ? ` | Row ID: ${relationshipMatch[2]}` : ""
		} | Link: ${relationshipMatch[3]}`;
	}
	const fieldRelationshipMatch = record.match(/^([a-zA-Z0-9_]+)\.([a-zA-Z0-9_]+):\s*(.+)$/);
	if (fieldRelationshipMatch) {
		return `Table: ${fieldRelationshipMatch[1]} | Field: ${fieldRelationshipMatch[2]} | Link: ${fieldRelationshipMatch[3]}`;
	}
	const fieldsMatch = record.match(/^([a-zA-Z0-9_]+)\.\((.+)\)$/);
	if (fieldsMatch) return `Table: ${fieldsMatch[1]} | Fields: ${fieldsMatch[2]}`;
	return record;
}

function formatSourceRecords(records: string[]): string {
	const databaseRecords = [...new Set(records)].filter((record) => !/^computed\b/i.test(record));
	return databaseRecords.slice(0, 8).map(formatSourceRecord).join("\n");
}

function evidenceBasis(panel: EvidencePanel): string {
	const facts = [panel.provenFacts?.[0], panel.inferredFacts?.[0]].filter(
		(value): value is string => Boolean(value),
	);
	return facts.length > 0 ? facts.map(firstSentence).join(" ") : firstSentence(panel.calculation);
}

function renderEvidencePanel(panel: EvidencePanel, visibleLabel = escapeHtml(panel.label)): string {
	const sourceRecords = formatSourceRecords(panel.sourceRecords);
	const sections: EvidenceSection[] =
		panel.entityType === "metric" || panel.entityType === undefined
			? [
					["Why", firstSentence(panel.why)],
					["Calculation", panel.calculation],
					["Key inputs", conciseItems(panel.inputsUsed, 4)],
					["Exact database location", sourceRecords],
				]
			: panel.entityType === "routing_step"
				? [
						["Relationship", firstSentence(panel.whatItDoes ?? panel.why)],
						["Operational effect", firstSentence(panel.whyItMatters ?? panel.why)],
						["Evidence used", evidenceBasis(panel)],
						["Exact database location", sourceRecords],
					]
				: panel.entityType === "cause_or_signal" && !panel.whatItDoes
					? [
							["Signal detected", firstSentence(panel.currentState ?? panel.why)],
							["Why it may matter", firstSentence(panel.whyItMatters ?? panel.why)],
							["Evidence used", evidenceBasis(panel)],
							["Exact database location", sourceRecords],
						]
					: [
							["What it does", firstSentence(panel.whatItDoes ?? panel.why)],
							["Why this matters", firstSentence(panel.whyItMatters ?? panel.why)],
							[
								"Current state",
								firstSentence(
									panel.currentState ?? "No additional current-state evidence is available.",
								),
							],
							["Exact database location", sourceRecords],
						];
	const evidenceLevelLabel =
		panel.evidenceLevel === "proven" && panel.entityType === "metric"
			? "Calculated"
			: panel.evidenceLevel === "unavailable"
				? "Not available"
				: panel.evidenceLevel
					? `${panel.evidenceLevel.charAt(0).toUpperCase()}${panel.evidenceLevel.slice(1)}`
					: null;
	const badges = evidenceLevelLabel
		? `<span class="evidence-badges"><span class="evidence-badge evidence-badge-${escapeHtml(panel.evidenceLevel ?? "unclassified")}">${escapeHtml(evidenceLevelLabel)}</span></span>`
		: "";
	const content = `${badges}${sections
		.map(
			([title, value]) =>
				`<span class="evidence-section"><span class="evidence-title">${escapeHtml(title ?? "")}</span>${escapeHtml(value ?? "")}</span>`,
		)
		.join("")}`;
	const ariaLabel = escapeHtml(`Show evidence for ${panel.label}`);
	return `<span class="evidence-trigger"><button type="button" class="evidence-button" aria-expanded="false" aria-label="${ariaLabel}">${visibleLabel}</button><span class="evidence-popover" role="tooltip">${content}</span></span>`;
}

function evidenceLabelKey(label: string): string {
	return label.trim().toLowerCase();
}

function isGenericEvidenceLabel(label: string): boolean {
	return ["main concern", "claim-specific confidence"].includes(evidenceLabelKey(label));
}

function isInlineEvidencePanel(panel: EvidencePanel): boolean {
	return (
		panel.entityType === "work_order" ||
		panel.entityType === "operation" ||
		panel.entityType === "machine" ||
		panel.entityType === "part" ||
		panel.entityType === "customer" ||
		panel.entityType === "routing_step" ||
		panel.entityType === "metric"
	);
}

function renderEvidenceOnce(
	panel: EvidencePanel,
	visibleLabel: string,
	usedLabels: Set<string>,
): string {
	const key = evidenceLabelKey(panel.label);
	if (isGenericEvidenceLabel(panel.label) || usedLabels.has(key)) return visibleLabel;
	usedLabels.add(key);
	return renderEvidencePanel(panel, visibleLabel);
}

function renderExplanation(op: OtdRiskReportRow, usedLabels = new Set<string>()): string {
	if (!op.evidencePanels || op.evidencePanels.length === 0) return escapeHtml(op.explanation);
	const html = escapeHtml(op.explanation);
	const matches = op.evidencePanels
		.filter(
			(panel) =>
				isInlineEvidencePanel(panel) &&
				!isGenericEvidenceLabel(panel.label) &&
				!usedLabels.has(evidenceLabelKey(panel.label)),
		)
		.toSorted((a, b) => b.label.length - a.label.length)
		.flatMap((panel) => {
			const escapedLabel = escapeHtml(panel.label);
			const index = html.toLowerCase().indexOf(escapedLabel.toLowerCase());
			return index < 0 ? [] : [{ panel, index, length: escapedLabel.length }];
		})
		.toSorted((a, b) => a.index - b.index);
	const accepted: typeof matches = [];
	for (const match of matches) {
		if (
			accepted.some(
				(existing) =>
					match.index < existing.index + existing.length &&
					match.index + match.length > existing.index,
			)
		)
			continue;
		accepted.push(match);
	}
	if (accepted.length === 0) return html;
	let cursor = 0;
	let rendered = "";
	for (const match of accepted.toSorted((a, b) => a.index - b.index)) {
		rendered += html.slice(cursor, match.index);
		rendered += renderEvidenceOnce(
			match.panel,
			html.slice(match.index, match.index + match.length),
			usedLabels,
		);
		cursor = match.index + match.length;
	}
	return rendered + html.slice(cursor);
}

function findPanel(
	panels: EvidencePanel[],
	entityType: EvidencePanel["entityType"],
	label: string,
): EvidencePanel | undefined {
	return panels.find(
		(panel) => panel.entityType === entityType && panel.label.toLowerCase() === label.toLowerCase(),
	);
}

function renderEntityLabel(
	panels: EvidencePanel[],
	entityType: EvidencePanel["entityType"],
	label: string,
	usedLabels?: Set<string>,
): string {
	const panel = findPanel(panels, entityType, label);
	if (!panel) return escapeHtml(label);
	return usedLabels
		? renderEvidenceOnce(panel, escapeHtml(label), usedLabels)
		: renderEvidencePanel(panel, escapeHtml(label));
}

export function renderOperationRow(op: OtdRiskReportRow): string {
	return `
        <tr class="row-${escapeHtml(op.severity.replaceAll(" ", "-"))}" data-severity="${escapeHtml(op.severity)}">
          <td class="severity-cell">
            <span class="severity-badge severity-${escapeHtml(op.severity.replaceAll(" ", "-"))}">${escapeHtml(severityLabel(op.severity))}</span>
          </td>
          <td class="wo-ref">${escapeHtml(op.workOrderRef)}</td>
          <td class="part-no">${escapeHtml(op.partNo)}</td>
          <td class="op-name">${escapeHtml(op.operationName)}</td>
          <td class="planned-finish">${escapeHtml(formatDate(op.plannedFinishDate))}</td>
          <td class="projected-finish">${escapeHtml(formatDate(op.projectedFinishDate))}</td>
          <td class="explanation">${renderExplanation(op)}</td>
        </tr>`;
}

export function renderMachineSection(machineName: string, ops: OtdRiskReportRow[]): string {
	const sorted = ops.toSorted((a, b) => severityWeight(b.severity) - severityWeight(a.severity));
	const rows = sorted.map(renderOperationRow).join("");

	return `
    <section class="machine-section">
      <div class="machine-header">
        <div>
          <h2 class="machine-name">${escapeHtml(machineName)}</h2>
          <p class="operation-count">${ops.length} flagged operation${ops.length === 1 ? "" : "s"}</p>
        </div>
        <span class="machine-count">${ops.length}</span>
      </div>
      <table class="ops-table">
        <thead>
          <tr>
            <th class="severity-column">Severity</th>
            <th>Work Order</th>
            <th>Part No</th>
            <th>Operation</th>
            <th>Planned Finish</th>
            <th>Projected Finish</th>
            <th>Narrative</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
}

export function renderWorkOrderSection(
	workOrder: OtdWorkOrderReport,
	operations: OtdRiskReportRow[],
): string {
	const sorted = operations.toSorted((a, b) => {
		if (a.scheduledOperationId === workOrder.drivingScheduledOperationId) return -1;
		if (b.scheduledOperationId === workOrder.drivingScheduledOperationId) return 1;
		if (a.severity !== b.severity) return a.severity === "at risk" ? -1 : 1;
		return (a.operationNumber ?? 0) - (b.operationNumber ?? 0);
	});
	const workOrderLabel = `Work order ${workOrder.workOrderRef}`;
	const projectedLate =
		workOrder.projectedWorkOrderLateHours === null
			? "Not available"
			: `About ${Number(workOrder.projectedWorkOrderLateHours.toFixed(1))} hours`;
	const lateEvidenceLabel =
		workOrder.projectedWorkOrderLateHours === null
			? projectedLate
			: `about ${Number(workOrder.projectedWorkOrderLateHours.toFixed(1))} hours late`;
	const latePanel = findPanel(workOrder.evidencePanels, "metric", lateEvidenceLabel);
	const severityText = severityLabel(workOrder.severity);
	const severityPanel = findPanel(workOrder.evidencePanels, "cause_or_signal", severityText);
	const usedEvidenceLabels = new Set<string>();
	const renderedWorkOrderLabel = renderEntityLabel(
		workOrder.evidencePanels,
		"work_order",
		workOrderLabel,
		usedEvidenceLabels,
	);
	const severityBadgeHtml = `<span class="severity-badge severity-${escapeHtml(
		workOrder.severity.replaceAll(" ", "-"),
	)}">${escapeHtml(severityText)}</span>`;
	const renderedSeverity = severityPanel
		? renderEvidenceOnce(severityPanel, severityBadgeHtml, usedEvidenceLabels)
		: severityBadgeHtml;
	const renderedProjectedLate = latePanel
		? renderEvidenceOnce(latePanel, escapeHtml(projectedLate), usedEvidenceLabels)
		: escapeHtml(projectedLate);
	const summary = renderExplanation(
		{
			...sorted[0],
			scheduledOperationId: workOrder.drivingScheduledOperationId,
			machineId: sorted[0]?.machineId ?? 0,
			machineName: sorted[0]?.machineName ?? "Unassigned",
			severity: workOrder.severity,
			explanation: workOrder.explanation,
			workOrderRef: workOrder.workOrderRef,
			partNo: workOrder.partNo,
			operationName: "Work-order summary",
			plannedFinishDate: sorted[0]?.plannedFinishDate ?? "",
			projectedFinishDate: workOrder.projectedWorkOrderFinishDate,
			evidencePanels: workOrder.evidencePanels,
		},
		usedEvidenceLabels,
	);
	return `
    <section class="work-order-section" data-work-order="${escapeHtml(workOrder.workOrderRef)}">
      <div class="work-order-header">
        <div>
          <div class="work-order-title-line">
            <h2 class="work-order-name">${renderedWorkOrderLabel}</h2>
            ${renderedSeverity}
          </div>
        </div>
        <div class="work-order-metrics">
          <span><strong>${renderedProjectedLate}</strong> projected late</span>
        </div>
      </div>
      <div class="work-order-summary">
        <p>${summary}</p>
      </div>
    </section>`;
}

export function renderHtml(
	orgId: number,
	machines: Map<number, { name: string; ops: OtdRiskReportRow[] }>,
	metadata: OtdRiskRunMetadata = defaultRunMetadata,
	workOrders: OtdWorkOrderReport[] = [],
): string {
	const allOperations = Array.from(machines.values()).flatMap((machine) => machine.ops);
	const operationsByWorkOrder = new Map<string, OtdRiskReportRow[]>();
	for (const operation of allOperations) {
		const existing = operationsByWorkOrder.get(operation.workOrderRef);
		if (existing) existing.push(operation);
		else operationsByWorkOrder.set(operation.workOrderRef, [operation]);
	}
	const sections =
		workOrders.length > 0
			? workOrders
					.map((workOrder) =>
						renderWorkOrderSection(
							workOrder,
							operationsByWorkOrder.get(workOrder.workOrderRef) ?? [],
						),
					)
					.join("")
			: Array.from(machines.entries())
					.map(([, g]) => ({ name: g.name, ops: g.ops }))
					.filter((g) => g.ops.length > 0)
					.toSorted((a, b) => machineSeverityWeight(b.ops) - machineSeverityWeight(a.ops))
					.map((g) => renderMachineSection(g.name, g.ops))
					.join("");

	const totalOps = Array.from(machines.values()).reduce((sum, g) => sum + g.ops.length, 0);
	const tools = metadata.toolsUsed.length > 0 ? metadata.toolsUsed.join(", ") : "None";
	const evidenceComponents =
		metadata.evidenceComponentsUsed && metadata.evidenceComponentsUsed.length > 0
			? metadata.evidenceComponentsUsed.join(", ")
			: "None";
	const skills = metadata.skillsUsed.length > 0 ? metadata.skillsUsed.join(", ") : "None";
	const narrativeSummary =
		metadata.narrativeSource === "llm with validated fallback"
			? `${metadata.llmNarratives ?? 0} LLM-authored, ${metadata.fallbackNarratives ?? 0} fallback`
			: "Deterministic";
	const dataSource = metadata.dataSource;

	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OTD Risk Report — Org ${orgId}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1a1a2e; background: #f4f6f8; padding: 1.5rem; }
    .page { max-width: 1400px; margin: 0 auto; }
    .report-actions { display: flex; justify-content: flex-end; margin: 0 auto 1rem; max-width: 1400px; }
    .print-report { background: #155eef; border: 1px solid #155eef; border-radius: 8px; color: #fff; cursor: pointer; font: inherit; font-weight: 700; padding: 0.65rem 1rem; }
    .print-report:hover { background: #004eeb; }
    header { margin-bottom: 1.5rem; padding-bottom: 1rem; border-bottom: 1px solid #d8dde6; }
    h1 { font-size: 1.5rem; line-height: 1.2; color: #0f172a; }
    .subtitle { color: #5b6472; margin-top: 0.4rem; line-height: 1.4; }
	.run-metadata { background: #fff; border: 1px solid #d8dde6; border-radius: 8px; margin-bottom: 1rem; padding: 1rem 1.25rem; }
	.run-metadata h2 { color: #0f172a; font-size: 1rem; margin-bottom: 0.75rem; }
	.metadata-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; }
	.metadata-item { min-width: 0; }
	.metadata-label { color: #667085; display: block; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.04em; margin-bottom: 0.2rem; text-transform: uppercase; }
	.metadata-value { color: #1d2939; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.82rem; overflow-wrap: anywhere; }
    .machine-section { background: #fff; border: 1px solid #d8dde6; border-radius: 8px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); margin-bottom: 1rem; overflow: visible; }
    .work-order-section { background: #fff; border: 1px solid #d8dde6; border-radius: 10px; box-shadow: 0 1px 2px rgba(15,23,42,0.05); margin-bottom: 1.25rem; overflow: visible; }
    .work-order-header { align-items: flex-start; border-bottom: 1px solid #e4e7ec; display: flex; gap: 1rem; justify-content: space-between; padding: 1rem 1.25rem; }
    .work-order-title-line { align-items: center; display: flex; flex-wrap: wrap; gap: 0.65rem; }
    .work-order-name { color: #0f172a; font-size: 1.1rem; }
    .work-order-metrics { align-items: flex-end; color: #475467; display: flex; flex-direction: column; font-size: 0.78rem; gap: 0.2rem; text-align: right; }
    .work-order-summary { background: #f8fafc; border-bottom: 1px solid #e4e7ec; padding: 1rem 1.25rem; }
    .work-order-summary p { font-size: 0.95rem; line-height: 1.65; }
    .machine-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 1rem 1.25rem 0.75rem; border-bottom: 1px solid #edf1f5; }
    .machine-name { font-size: 1.1rem; line-height: 1.2; color: #0f172a; }
    .operation-count { font-size: 0.875rem; color: #667085; margin-top: 0.25rem; }
    .machine-count { flex: 0 0 auto; min-width: 2.25rem; height: 2.25rem; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: #0f172a; color: #fff; font-size: 0.95rem; font-weight: 700; padding: 0 0.75rem; }
    .ops-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 0.875rem; }
    .ops-table th { text-align: left; padding: 0.65rem 0.75rem; background: #f8fafc; border-bottom: 1px solid #d8dde6; font-weight: 600; color: #475467; vertical-align: top; }
    .ops-table td { padding: 0.65rem 0.75rem; border-bottom: 1px solid #edf1f5; vertical-align: top; overflow-wrap: anywhere; }
    .ops-table tr:last-child td { border-bottom: none; }
    .severity-column { width: 7.5rem; }
    .severity-cell { width: 7.5rem; }
    .wo-ref { width: 10rem; }
    .part-no { width: 9rem; }
    .op-name { width: 13rem; }
    .planned-finish, .projected-finish { width: 8.5rem; white-space: nowrap; }
    .explanation { width: auto; }
    .evidence-trigger { color: #344054; display: inline-block; position: relative; }
    .evidence-button { appearance: none; background: transparent; border: 0; border-bottom: 1px dotted #475467; color: inherit; cursor: help; font: inherit; margin: 0; padding: 0; text-align: inherit; }
    .evidence-button:focus-visible { border-radius: 2px; outline: 2px solid #1570ef; outline-offset: 2px; }
    .evidence-popover { background: #101828; border-radius: 6px; box-shadow: 0 12px 32px rgba(15,23,42,0.22); color: #fff; display: none; font-size: 0.78rem; left: 0; line-height: 1.45; max-height: calc(100vh - 1rem); max-width: min(28rem, calc(100vw - 1rem)); min-width: min(18rem, calc(100vw - 1rem)); overflow-y: auto; overscroll-behavior: contain; padding: 0.75rem; position: fixed; top: 0; white-space: normal; width: max-content; z-index: 10000; }
    .evidence-trigger:hover .evidence-popover, .evidence-trigger:focus-within .evidence-popover, .evidence-trigger.is-open .evidence-popover { display: block; }
    .evidence-section { display: block; margin-bottom: 0.55rem; white-space: pre-line; }
    .evidence-section:last-child { margin-bottom: 0; }
    .evidence-title { color: #fed7aa; display: block; font-weight: 700; margin-bottom: 0.15rem; }
    .evidence-badges { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.7rem; }
    .evidence-badge { background: #344054; border: 1px solid #667085; border-radius: 999px; color: #fff; display: inline-flex; font-size: 0.68rem; font-weight: 750; letter-spacing: 0.02em; padding: 0.18rem 0.45rem; text-transform: uppercase; }
    .evidence-badge-proven { background: #05603a; border-color: #12b76a; }
    .evidence-badge-recorded { background: #175cd3; border-color: #53b1fd; }
    .evidence-badge-inferred { background: #854a0e; border-color: #f79009; }
    .evidence-badge-correlated { background: #7a2e0e; border-color: #f97066; }
    .evidence-badge-unavailable { background: #475467; border-color: #98a2b3; }
    .confidence-high { border-color: #6ce9a6; }
    .confidence-moderate { border-color: #fec84b; }
    .confidence-low, .confidence-none { border-color: #fda29b; }
    .severity-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 5.5rem; padding: 0.25rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; letter-spacing: 0; text-transform: uppercase; }
    .severity-at-risk { background: #fee4e2; color: #b42318; }
    .severity-watch { background: #fef0c7; color: #b54708; }
    .row-at-risk { background: #fff8f7; }
    .row-at-risk td:first-child { border-left: 3px solid #d92d20; }
    .row-watch { background: #fffcf2; }
    .row-watch td:first-child { border-left: 3px solid #dc6803; }
    .row-at-risk:hover, .row-watch:hover { background: #f8fafc; }
    @media (max-width: 1100px) {
      body { padding: 1rem; }
      .machine-header { padding: 0.9rem 1rem 0.7rem; }
      .ops-table th, .ops-table td { padding-left: 0.6rem; padding-right: 0.6rem; }
      .severity-column, .severity-cell { width: 6.75rem; }
      .wo-ref { width: 9rem; }
      .part-no { width: 8rem; }
      .op-name { width: 11rem; }
	  .metadata-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	}
	@media (max-width: 640px) {
	  .metadata-grid { grid-template-columns: 1fr; }
    }
    @page { size: landscape; margin: 10mm; }
    @media print {
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { background: #fff; padding: 0; }
      .page { max-width: none; }
      .report-actions { display: none; }
      .machine-section { break-inside: auto; box-shadow: none; }
      .machine-header { break-after: avoid; }
      .ops-table thead { display: table-header-group; }
      .ops-table tr { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="report-actions">
    <button class="print-report" type="button" onclick="window.print()">Print / Save PDF</button>
  </div>
  <div class="page">
  <header>
    <h1>OTD Risk Report</h1>
    <p class="subtitle">Organization ${orgId} — ${totalOps} flagged operation${totalOps === 1 ? "" : "s"} across ${machines.size} machine${machines.size === 1 ? "" : "s"}</p>
  </header>
	<section class="run-metadata" aria-label="Agent run details">
	  <h2>Agent run details</h2>
	  <div class="metadata-grid">
	    <div class="metadata-item"><span class="metadata-label">Mode</span><span class="metadata-value">${escapeHtml(metadata.executionMode)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Model</span><span class="metadata-value">${escapeHtml(metadata.model)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Model runtime</span><span class="metadata-value">${escapeHtml(metadata.modelRuntime ?? "Not recorded")}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Workflow tools</span><span class="metadata-value">${escapeHtml(tools)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Evidence calculations</span><span class="metadata-value">${escapeHtml(evidenceComponents)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Skills used</span><span class="metadata-value">${escapeHtml(skills)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Narratives</span><span class="metadata-value">${escapeHtml(narrativeSummary)}</span></div>
	    ${
				dataSource
					? `<div class="metadata-item"><span class="metadata-label">Data source</span><span class="metadata-value">${escapeHtml(`${dataSource.configuredHost} / ${dataSource.database}`)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Organization</span><span class="metadata-value">${escapeHtml(`${dataSource.organizationName} (${dataSource.organizationId})`)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Database user</span><span class="metadata-value">${escapeHtml(dataSource.user)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Database mode</span><span class="metadata-value">${dataSource.readOnly ? "Read only · repeatable read" : "Verification failed"}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Snapshot time</span><span class="metadata-value">${escapeHtml(formatSnapshotTime(dataSource.snapshotTime, dataSource.organizationTimezone))}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Source verification</span><span class="metadata-value">${dataSource.verified ? "Verified" : escapeHtml(dataSource.issues.join("; "))}</span></div>`
					: ""
			}
	  </div>
	</section>
  ${sections}
  </div>
  <script>
    const evidenceViewportMargin = 8;
    const evidencePopoverGap = 8;

    function positionEvidencePopover(trigger) {
      const button = trigger.querySelector(".evidence-button");
      const popover = trigger.querySelector(".evidence-popover");
      if (!button || !popover) return;

      popover.style.visibility = "hidden";
      popover.style.left = "0px";
      popover.style.top = "0px";
      const buttonRect = button.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      if (popoverRect.width === 0 || popoverRect.height === 0) {
        popover.style.visibility = "";
        return;
      }

      const usableWidth = Math.max(0, window.innerWidth - evidenceViewportMargin * 2);
      const usableHeight = Math.max(0, window.innerHeight - evidenceViewportMargin * 2);
      const popoverWidth = Math.min(popoverRect.width, usableWidth);
      const popoverHeight = Math.min(popoverRect.height, usableHeight);
      const idealLeft = buttonRect.left + buttonRect.width / 2 - popoverWidth / 2;
      const left = Math.min(
        Math.max(evidenceViewportMargin, idealLeft),
        window.innerWidth - popoverWidth - evidenceViewportMargin,
      );
      const top = buttonRect.top - evidencePopoverGap - popoverHeight;

      popover.style.left = Math.round(left) + "px";
      popover.style.top = Math.round(top) + "px";
      popover.style.visibility = "visible";
      popover.dataset.placement = "top";
    }

    function positionVisibleEvidencePopovers() {
      document
        .querySelectorAll(
          ".evidence-trigger:hover, .evidence-trigger:focus-within, .evidence-trigger.is-open",
        )
        .forEach((trigger) => positionEvidencePopover(trigger));
    }

    document.querySelectorAll(".evidence-button").forEach((button) => {
      const trigger = button.closest(".evidence-trigger");
      trigger.addEventListener("mouseenter", () => {
        requestAnimationFrame(() => positionEvidencePopover(trigger));
      });
      trigger.addEventListener("focusin", () => {
        requestAnimationFrame(() => positionEvidencePopover(trigger));
      });
      button.addEventListener("click", () => {
        const opening = !trigger.classList.contains("is-open");
        document.querySelectorAll(".evidence-trigger.is-open").forEach((item) => {
          item.classList.remove("is-open");
          item.querySelector(".evidence-button")?.setAttribute("aria-expanded", "false");
        });
        trigger.classList.toggle("is-open", opening);
        button.setAttribute("aria-expanded", String(opening));
        if (opening) requestAnimationFrame(() => positionEvidencePopover(trigger));
      });
      button.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          button.closest(".evidence-trigger")?.classList.remove("is-open");
          button.setAttribute("aria-expanded", "false");
          button.focus();
        }
      });
    });
    window.addEventListener("resize", positionVisibleEvidencePopovers);
    window.addEventListener("scroll", positionVisibleEvidencePopovers, true);
    document.addEventListener("click", (event) => {
      if (event.target.closest?.(".evidence-trigger")) return;
      document.querySelectorAll(".evidence-trigger.is-open").forEach((item) => {
        item.classList.remove("is-open");
        item.querySelector(".evidence-button")?.setAttribute("aria-expanded", "false");
      });
    });
  </script>
</body>
</html>`;
}

export async function generateRiskHtml(
	organizationId: number,
	rows: OtdRiskReportRow[],
	outputPath: string,
	metadata: OtdRiskRunMetadata = defaultRunMetadata,
	workOrders: OtdWorkOrderReport[] = [],
): Promise<{
	outputPath: string;
	operationsWritten: number;
	machinesWritten: number;
}> {
	const commitSnapshot = async (): Promise<void> => {
		if (!metadata.dataSource?.verified) return;
		try {
			await commitOtdRiskSnapshot(organizationId, {
				capturedAt: metadata.dataSource.snapshotTime,
				items: workOrders.map((workOrder) => ({
					workOrderRef: workOrder.workOrderRef,
					projectedLateHours: workOrder.projectedWorkOrderLateHours,
					riskScore: workOrder.riskScore,
					severity: workOrder.severity,
					drivingScheduledOperationId: workOrder.drivingScheduledOperationId,
				})),
			});
		} catch (error) {
			console.warn(
				`OTD risk history snapshot was not saved: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	};
	if (rows.length === 0) {
		const html = renderHtml(organizationId, new Map(), metadata, workOrders);
		await mkdir(dirname(outputPath), { recursive: true });
		await writeFile(outputPath, html, "utf8");
		await commitSnapshot();
		return { outputPath, operationsWritten: 0, machinesWritten: 0 };
	}

	const byMachine = new Map<number, { name: string; ops: OtdRiskReportRow[] }>();
	for (const op of rows) {
		const existing = byMachine.get(op.machineId);
		if (existing) {
			existing.ops.push(op);
		} else {
			byMachine.set(op.machineId, { name: op.machineName, ops: [op] });
		}
	}

	const html = renderHtml(organizationId, byMachine, metadata, workOrders);
	await mkdir(dirname(outputPath), { recursive: true });
	await writeFile(outputPath, html, "utf8");
	await commitSnapshot();

	return {
		outputPath,
		operationsWritten: rows.length,
		machinesWritten: byMachine.size,
	};
}

export const generateOtdRiskHtml = defineTool({
	name: "generateOtdRiskHtml",
	description:
		"Renders precomputed OTD risk report rows as static HTML. It does not query the database or recompute risk features.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		rows: v.array(
			v.object({
				scheduledOperationId: v.number(),
				machineId: v.number(),
				machineName: v.string(),
				operationNumber: v.optional(v.number()),
				severity: v.union([v.literal("watch"), v.literal("at risk")]),
				explanation: v.string(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationName: v.string(),
				plannedFinishDate: v.string(),
				projectedFinishDate: v.nullable(v.string()),
				evidencePanels: v.optional(
					v.array(
						v.object({
							label: v.string(),
							entityType: v.optional(
								v.union([
									v.literal("work_order"),
									v.literal("operation"),
									v.literal("machine"),
									v.literal("part"),
									v.literal("customer"),
									v.literal("routing_step"),
									v.literal("metric"),
									v.literal("cause_or_signal"),
								]),
							),
							why: v.string(),
							calculation: v.string(),
							inputsUsed: v.array(v.string()),
							sourceRecords: v.array(v.string()),
							whatItDoes: v.optional(v.string()),
							whyItMatters: v.optional(v.string()),
							currentState: v.optional(v.string()),
							evidenceLevel: v.optional(
								v.union([
									v.literal("proven"),
									v.literal("recorded"),
									v.literal("inferred"),
									v.literal("correlated"),
									v.literal("unavailable"),
								]),
							),
							confidence: v.optional(
								v.union([
									v.literal("high"),
									v.literal("moderate"),
									v.literal("low"),
									v.literal("none"),
								]),
							),
							provenFacts: v.optional(v.array(v.string())),
							inferredFacts: v.optional(v.array(v.string())),
							unsupportedConclusion: v.optional(v.string()),
							limitationReason: v.optional(v.string()),
							missingRelationships: v.optional(v.array(v.string())),
							dataQualityIssues: v.optional(v.array(v.string())),
							warning: v.optional(v.string()),
						}),
					),
				),
			}),
		),
		outputPath: v.optional(v.pipe(v.string(), v.minLength(1)), "output/otd-risk.html"),
		metadata: v.optional(
			v.object({
				executionMode: v.union([
					v.literal("llm"),
					v.literal("deterministic"),
					v.literal("fallback"),
				]),
				model: v.string(),
				toolsUsed: v.array(v.string()),
				evidenceComponentsUsed: v.optional(v.array(v.string())),
				modelRuntime: v.optional(v.string()),
				skillsUsed: v.array(v.string()),
				narrativeSource: v.optional(
					v.union([v.literal("llm with validated fallback"), v.literal("deterministic")]),
				),
				llmNarratives: v.optional(v.number()),
				fallbackNarratives: v.optional(v.number()),
				dataSource: v.optional(v.any()),
			}),
		),
		workOrders: v.optional(
			v.array(
				v.object({
					workOrderRef: v.string(),
					partNo: v.string(),
					severity: v.union([v.literal("watch"), v.literal("at risk")]),
					riskScore: v.number(),
					confidence: v.union([v.literal("low"), v.literal("moderate"), v.literal("high")]),
					drivingScheduledOperationId: v.number(),
					projectedWorkOrderFinishDate: v.nullable(v.string()),
					projectedWorkOrderLateHours: v.nullable(v.number()),
					whyNow: v.string(),
					explanation: v.string(),
					evidencePanels: v.array(
						v.object({
							label: v.string(),
							entityType: v.optional(
								v.union([
									v.literal("work_order"),
									v.literal("operation"),
									v.literal("machine"),
									v.literal("part"),
									v.literal("customer"),
									v.literal("routing_step"),
									v.literal("metric"),
									v.literal("cause_or_signal"),
								]),
							),
							why: v.string(),
							calculation: v.string(),
							inputsUsed: v.array(v.string()),
							sourceRecords: v.array(v.string()),
							whatItDoes: v.optional(v.string()),
							whyItMatters: v.optional(v.string()),
							currentState: v.optional(v.string()),
							evidenceLevel: v.optional(
								v.union([
									v.literal("proven"),
									v.literal("recorded"),
									v.literal("inferred"),
									v.literal("correlated"),
									v.literal("unavailable"),
								]),
							),
							confidence: v.optional(
								v.union([
									v.literal("high"),
									v.literal("moderate"),
									v.literal("low"),
									v.literal("none"),
								]),
							),
							provenFacts: v.optional(v.array(v.string())),
							inferredFacts: v.optional(v.array(v.string())),
							unsupportedConclusion: v.optional(v.string()),
							limitationReason: v.optional(v.string()),
							missingRelationships: v.optional(v.array(v.string())),
							dataQualityIssues: v.optional(v.array(v.string())),
							warning: v.optional(v.string()),
						}),
					),
					explanationSource: v.union([v.literal("llm"), v.literal("deterministic fallback")]),
				}),
			),
		),
	}),
	output: v.object({
		outputPath: v.string(),
		operationsWritten: v.number(),
		machinesWritten: v.number(),
	}),
	async run({ input }) {
		return generateRiskHtml(
			input.organizationId,
			input.rows,
			input.outputPath,
			input.metadata,
			input.workOrders,
		);
	},
});
