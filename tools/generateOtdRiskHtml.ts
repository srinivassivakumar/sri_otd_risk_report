import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import {
  orchestrateOperationRiskFeatures,
  type OperationRiskFeatures,
} from "./computeOperationRiskFeatures.js";

interface OpRow {
  id: number;
  work_order_ref: string;
  part_no: string;
  operation_name: string;
  planned_finish_date: string;
  machine_name: string;
}

export interface EnrichedAssessment {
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

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function monthNames(): string[] {
  return [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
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

function machineSeverityWeight(ops: EnrichedAssessment[]): number {
  return ops.reduce((max, op) => Math.max(max, severityWeight(op.severity)), 0);
}

export function renderOperationRow(op: EnrichedAssessment): string {
  return `
        <tr class="row-${escapeHtml(op.severity.replaceAll(" ", "-"))}">
          <td class="wo-ref">${escapeHtml(op.workOrderRef)}</td>
          <td class="part-no">${escapeHtml(op.partNo)}</td>
          <td class="op-name">${escapeHtml(op.operationName)}</td>
          <td class="planned-finish">${escapeHtml(formatDate(op.plannedFinishDate))}</td>
          <td class="projected-finish">${escapeHtml(formatDate(op.projectedFinishDate))}</td>
          <td class="explanation">${escapeHtml(op.explanation)}</td>
        </tr>`;
}

export function renderMachineSection(
  machineName: string,
  ops: EnrichedAssessment[],
): string {
  const sorted = ops.toSorted(
    (a, b) => severityWeight(b.severity) - severityWeight(a.severity),
  );
  const rows = sorted.map(renderOperationRow).join("");

  return `
    <section class="machine-section">
      <h2 class="machine-name">${escapeHtml(machineName)}</h2>
      <p class="operation-count">${ops.length} flagged operation${ops.length === 1 ? "" : "s"}</p>
      <table class="ops-table">
        <thead>
          <tr>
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
  machines: Map<number, { name: string; ops: EnrichedAssessment[] }>,
): string {
  const sections = Array.from(machines.entries())
    .map(([, g]) => ({ name: g.name, ops: g.ops }))
    .filter((g) => g.ops.length > 0)
    .toSorted(
      (a, b) => machineSeverityWeight(b.ops) - machineSeverityWeight(a.ops),
    )
    .map((g) => renderMachineSection(g.name, g.ops))
    .join("");

  const totalOps = Array.from(machines.values()).reduce(
    (sum, g) => sum + g.ops.length,
    0,
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OTD Risk Report — Org ${orgId}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1a1a2e; background: #f5f5f5; padding: 2rem; }
    header { margin-bottom: 2rem; }
    h1 { font-size: 1.5rem; color: #0f0f23; }
    .subtitle { color: #666; margin-top: 0.25rem; }
    .machine-section { background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 1.5rem; padding: 1.25rem; }
    .machine-name { font-size: 1.15rem; color: #0f0f23; margin-bottom: 0.25rem; }
    .operation-count { font-size: 0.85rem; color: #888; margin-bottom: 1rem; }
    .ops-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .ops-table th { text-align: left; padding: 0.5rem 0.75rem; background: #f0f0f5; border-bottom: 2px solid #ddd; font-weight: 600; color: #555; }
    .ops-table td { padding: 0.5rem 0.75rem; border-bottom: 1px solid #eee; }
    .ops-table tr:last-child td { border-bottom: none; }
    .explanation { max-width: 360px; }
    .row-at-risk { background: #fff5f5; }
    .row-at-risk td:first-child { border-left: 3px solid #dc2626; }
    .row-watch { background: #fffbeb; }
    .row-watch td:first-child { border-left: 3px solid #f59e0b; }
  </style>
</head>
<body>
  <header>
    <h1>OTD Risk Report</h1>
    <p class="subtitle">Organization ${orgId} — ${totalOps} flagged operation${totalOps === 1 ? "" : "s"} across ${machines.size} machine${machines.size === 1 ? "" : "s"}</p>
  </header>
  ${sections}
</body>
</html>`;
}

export interface HtmlDependencies {
  queryOpDetails(
    organizationId: number,
    opIds: number[],
  ): Promise<OpRow[]>;
  getRiskFeatures(
    organizationId: number,
    scheduledOperationId: number,
  ): Promise<OperationRiskFeatures>;
}

async function queryOpDetailsDefault(
  organizationId: number,
  opIds: number[],
): Promise<OpRow[]> {
  const sql = getDb();
  return (await sql`
    SELECT
      so.id,
      so.work_order_ref,
      so.part_no,
      so.operation_name,
      so.planned_finish_date,
      m.name AS machine_name
    FROM scheduled_operations so
    LEFT JOIN machines m ON so.assigned_machine_id = m.id
    WHERE so.id = ANY(${opIds})
      AND so.organization_id = ${organizationId}
  `) as unknown as OpRow[];
}

async function enrichAssessments(
  organizationId: number,
  assessments: Array<{
    scheduledOperationId: number;
    machineId: number;
    severity: "watch" | "at risk";
    explanation: string;
  }>,
  dependencies: HtmlDependencies,
): Promise<EnrichedAssessment[]> {
  const opIds = assessments.map((a) => a.scheduledOperationId);
  const rows = await dependencies.queryOpDetails(organizationId, opIds);

  const rowMap = new Map(rows.map((r) => [r.id, r]));

  return Promise.all(
    assessments.map(async (assessment) => {
      const row = rowMap.get(assessment.scheduledOperationId);
      if (!row) {
        throw new Error(
          `Scheduled operation ${assessment.scheduledOperationId} not found in organization ${organizationId}`,
        );
      }

      let projectedFinishDate: string | null = null;
      try {
        const features = await dependencies.getRiskFeatures(
          organizationId,
          assessment.scheduledOperationId,
        );
        projectedFinishDate = features.projectedFinishDate;
      } catch {
        projectedFinishDate = null;
      }

      return {
        scheduledOperationId: assessment.scheduledOperationId,
        machineId: assessment.machineId,
        machineName: row.machine_name,
        severity: assessment.severity,
        explanation: assessment.explanation,
        workOrderRef: row.work_order_ref,
        partNo: row.part_no,
        operationName: row.operation_name,
        plannedFinishDate: new Date(row.planned_finish_date).toISOString(),
        projectedFinishDate,
      };
    }),
  );
}

export async function generateRiskHtml(
  organizationId: number,
  assessments: Array<{
    scheduledOperationId: number;
    machineId: number;
    severity: "watch" | "at risk";
    explanation: string;
  }>,
  dependencies: HtmlDependencies,
  outputPath: string,
): Promise<{
  outputPath: string;
  operationsWritten: number;
  machinesWritten: number;
}> {
  if (assessments.length === 0) {
    const html = renderHtml(organizationId, new Map());
    await Bun.file(outputPath).write(html);
    return { outputPath, operationsWritten: 0, machinesWritten: 0 };
  }

  const enriched = await enrichAssessments(organizationId, assessments, dependencies);

  const byMachine = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  for (const op of enriched) {
    const existing = byMachine.get(op.machineId);
    if (existing) {
      existing.ops.push(op);
    } else {
      byMachine.set(op.machineId, { name: op.machineName, ops: [op] });
    }
  }

  const html = renderHtml(organizationId, byMachine);
  await Bun.file(outputPath).write(html);

  return {
    outputPath,
    operationsWritten: enriched.length,
    machinesWritten: byMachine.size,
  };
}

export const generateOtdRiskHtml = defineTool({
  name: "generateOtdRiskHtml",
  description:
    "Generates a static HTML page showing at-risk operations grouped by machine. Takes the structured output from the OTD risk agent and writes a styled HTML file.",
  input: v.object({
    organizationId: v.number(),
    assessments: v.array(
      v.object({
        scheduledOperationId: v.number(),
        machineId: v.number(),
        severity: v.union([v.literal("watch"), v.literal("at risk")]),
        explanation: v.string(),
      }),
    ),
    outputPath: v.optional(
      v.pipe(v.string(), v.minLength(1)),
      "output/otd-risk.html",
    ),
  }),
  output: v.object({
    outputPath: v.string(),
    operationsWritten: v.number(),
    machinesWritten: v.number(),
  }),
  async run({ input }) {
    const { organizationId, assessments, outputPath } = input;

    return generateRiskHtml(
      organizationId,
      assessments,
      {
        queryOpDetails: queryOpDetailsDefault,
        getRiskFeatures: (orgId, opId) =>
          orchestrateOperationRiskFeatures({
            organizationId: orgId,
            scheduledOperationId: opId,
          }),
      },
      outputPath,
    );
  },
});
