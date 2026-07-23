import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { defineTool } from "@flue/runtime";
import * as v from "valibot";

export interface OtdRiskReportRow {
	scheduledOperationId: number;
	machineId: number;
	machineName: string;
	severity: "watch" | "at risk";
	explanation: string;
	workOrderRef: string;
	partNo: string;
	operationName: string;
	plannedFinishDate: string;
	projectedFinishDate: string | null;
}

export interface OtdRiskRunMetadata {
	executionMode: "llm" | "deterministic" | "fallback";
	model: string;
	toolsUsed: string[];
	skillsUsed: string[];
	narrativeSource?: "llm with validated fallback" | "deterministic";
	llmNarratives?: number;
	fallbackNarratives?: number;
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

function severityWeight(severity: "watch" | "at risk"): number {
	return severity === "at risk" ? 1 : 0;
}

function machineSeverityWeight(ops: OtdRiskReportRow[]): number {
	return ops.reduce((max, op) => Math.max(max, severityWeight(op.severity)), 0);
}

function severityLabel(severity: "watch" | "at risk"): string {
	return severity === "at risk" ? "At risk" : "Watch";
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
          <td class="explanation">${escapeHtml(op.explanation)}</td>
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

export function renderHtml(
	orgId: number,
	machines: Map<number, { name: string; ops: OtdRiskReportRow[] }>,
	metadata: OtdRiskRunMetadata = defaultRunMetadata,
): string {
	const sections = Array.from(machines.entries())
		.map(([, g]) => ({ name: g.name, ops: g.ops }))
		.filter((g) => g.ops.length > 0)
		.toSorted((a, b) => machineSeverityWeight(b.ops) - machineSeverityWeight(a.ops))
		.map((g) => renderMachineSection(g.name, g.ops))
		.join("");

	const totalOps = Array.from(machines.values()).reduce((sum, g) => sum + g.ops.length, 0);
	const tools = metadata.toolsUsed.length > 0 ? metadata.toolsUsed.join(", ") : "None";
	const skills = metadata.skillsUsed.length > 0 ? metadata.skillsUsed.join(", ") : "None";
	const narrativeSummary =
		metadata.narrativeSource === "llm with validated fallback"
			? `${metadata.llmNarratives ?? 0} LLM-authored, ${metadata.fallbackNarratives ?? 0} fallback`
			: "Deterministic";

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
	.metadata-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.75rem; }
	.metadata-item { min-width: 0; }
	.metadata-label { color: #667085; display: block; font-size: 0.72rem; font-weight: 700; letter-spacing: 0.04em; margin-bottom: 0.2rem; text-transform: uppercase; }
	.metadata-value { color: #1d2939; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.82rem; overflow-wrap: anywhere; }
    .machine-section { background: #fff; border: 1px solid #d8dde6; border-radius: 8px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); margin-bottom: 1rem; overflow: hidden; }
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
	    <div class="metadata-item"><span class="metadata-label">Tools used</span><span class="metadata-value">${escapeHtml(tools)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Skills used</span><span class="metadata-value">${escapeHtml(skills)}</span></div>
	    <div class="metadata-item"><span class="metadata-label">Narratives</span><span class="metadata-value">${escapeHtml(narrativeSummary)}</span></div>
	  </div>
	</section>
  ${sections}
  </div>
</body>
</html>`;
}

export async function generateRiskHtml(
	organizationId: number,
	rows: OtdRiskReportRow[],
	outputPath: string,
	metadata: OtdRiskRunMetadata = defaultRunMetadata,
): Promise<{
	outputPath: string;
	operationsWritten: number;
	machinesWritten: number;
}> {
	if (rows.length === 0) {
		const html = renderHtml(organizationId, new Map(), metadata);
		await mkdir(dirname(outputPath), { recursive: true });
		await writeFile(outputPath, html, "utf8");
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

	const html = renderHtml(organizationId, byMachine, metadata);
	await mkdir(dirname(outputPath), { recursive: true });
	await writeFile(outputPath, html, "utf8");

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
				severity: v.union([v.literal("watch"), v.literal("at risk")]),
				explanation: v.string(),
				workOrderRef: v.string(),
				partNo: v.string(),
				operationName: v.string(),
				plannedFinishDate: v.string(),
				projectedFinishDate: v.nullable(v.string()),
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
		outputPath: v.string(),
		operationsWritten: v.number(),
		machinesWritten: v.number(),
	}),
	async run({ input }) {
		return generateRiskHtml(input.organizationId, input.rows, input.outputPath, input.metadata);
	},
});
