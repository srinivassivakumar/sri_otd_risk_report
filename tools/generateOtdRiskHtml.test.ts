import { expect, test } from "bun:test";
import {
	escapeHtml,
	generateRiskHtml,
	type OtdRiskReportRow,
	renderHtml,
	renderMachineSection,
	renderOperationRow,
} from "./generateOtdRiskHtml.js";

function atRiskOp(overrides: Partial<OtdRiskReportRow> = {}): OtdRiskReportRow {
	return {
		scheduledOperationId: 1,
		machineId: 10,
		machineName: "VMC-01",
		severity: "at risk",
		explanation: "Operation is behind schedule by 3 hours.",
		workOrderRef: "WO-100",
		partNo: "PART-A",
		operationName: "Milling",
		plannedFinishDate: "2026-07-15T18:00:00.000Z",
		projectedFinishDate: "2026-07-16T02:00:00.000Z",
		...overrides,
	};
}

function watchOp(overrides: Partial<OtdRiskReportRow> = {}): OtdRiskReportRow {
	return {
		scheduledOperationId: 2,
		machineId: 11,
		machineName: "CNC-TC-13",
		severity: "watch",
		explanation: "Slight delay expected due to upcoming maintenance.",
		workOrderRef: "WO-200",
		partNo: "PART-B",
		operationName: "Drilling",
		plannedFinishDate: "2026-07-16T12:00:00.000Z",
		projectedFinishDate: "2026-07-16T14:00:00.000Z",
		...overrides,
	};
}

test("escapeHtml escapes unsafe characters", () => {
	expect(escapeHtml(`<script>"A & B" 'x'</script>`)).toBe(
		"&lt;script&gt;&quot;A &amp; B&quot; &#39;x&#39;&lt;/script&gt;",
	);
});

test("renderOperationRow includes escaped content and severity styling", () => {
	const html = renderOperationRow(atRiskOp({ operationName: '<Milling & "Special">' }));

	expect(html).toContain("row-at-risk");
	expect(html).toContain("At risk");
	expect(html).toContain("&lt;Milling &amp; &quot;Special&quot;&gt;");
	expect(html).toContain("16 Jul 2026");
});

test("renderOperationRow uses the supplied null projection without recomputation", () => {
	expect(renderOperationRow(atRiskOp({ projectedFinishDate: null }))).toContain("—");
});

test("renderMachineSection sorts at-risk operations before watch", () => {
	const html = renderMachineSection("VMC-01", [
		watchOp({ machineId: 10, machineName: "VMC-01" }),
		atRiskOp(),
	]);

	expect(html.indexOf("row-at-risk")).toBeLessThan(html.indexOf("row-watch"));
	expect(html).toContain("2 flagged operations");
});

test("renderHtml orders machines by severity and includes counts", () => {
	const machines = new Map<number, { name: string; ops: OtdRiskReportRow[] }>();
	machines.set(11, { name: "CNC-TC-13", ops: [watchOp()] });
	machines.set(10, { name: "VMC-01", ops: [atRiskOp()] });

	const html = renderHtml(42, machines);
	expect(html.indexOf("VMC-01")).toBeLessThan(html.indexOf("CNC-TC-13"));
	expect(html).toContain("Organization 42");
	expect(html).toContain("2 flagged operations");
	expect(html).toContain("2 machines");
});

test("renderHtml shows the model, tools, skills, and execution mode", () => {
	const html = renderHtml(3, new Map(), {
		executionMode: "llm",
		model: "openrouter/deepseek/deepseek-v4-pro",
		toolsUsed: ["generateOtdRiskReport"],
		skillsUsed: ["otd-risk-assessment", "otd-risk-narrative"],
		narrativeSource: "llm with validated fallback",
		llmNarratives: 58,
		fallbackNarratives: 4,
	});

	expect(html).toContain("Agent run details");
	expect(html).toContain("openrouter/deepseek/deepseek-v4-pro");
	expect(html).toContain("generateOtdRiskReport");
	expect(html).toContain("otd-risk-assessment, otd-risk-narrative");
	expect(html).toContain("58 LLM-authored, 4 fallback");
	expect(html).toContain(">llm<");
});

test("renderHtml generates a complete document and omits empty groups", () => {
	const machines = new Map<number, { name: string; ops: OtdRiskReportRow[] }>();
	machines.set(10, { name: "VMC-01", ops: [] });

	const html = renderHtml(1, machines);
	expect(html).toContain("<!DOCTYPE html>");
	expect(html).toContain("</html>");
	expect(html).toContain("Print / Save PDF");
	expect(html).toContain('onclick="window.print()"');
	expect(html).toContain("@media print");
	expect(html).toContain("@page { size: landscape");
	expect(html).not.toContain("VMC-01");
});

test("generateRiskHtml writes empty reports without dependencies", async () => {
	const tmpPath = `tmp-test-empty-${Date.now()}.html`;
	try {
		const result = await generateRiskHtml(1, [], tmpPath);
		expect(result).toEqual({
			outputPath: tmpPath,
			operationsWritten: 0,
			machinesWritten: 0,
		});
		expect(await Bun.file(tmpPath).text()).toContain("0 flagged operations");
	} finally {
		await Bun.file(tmpPath)
			.delete()
			.catch(() => {});
	}
});

test("generateRiskHtml writes supplied rows without database or feature callbacks", async () => {
	const tmpPath = `tmp-test-precomputed-${Date.now()}.html`;
	try {
		const result = await generateRiskHtml(
			1,
			[atRiskOp(), watchOp({ machineId: 10, machineName: "VMC-01" })],
			tmpPath,
		);
		expect(result.operationsWritten).toBe(2);
		expect(result.machinesWritten).toBe(1);

		const content = await Bun.file(tmpPath).text();
		expect(content).toContain("WO-100");
		expect(content).toContain("WO-200");
		expect(content.split("VMC-01")).toHaveLength(2);
	} finally {
		await Bun.file(tmpPath)
			.delete()
			.catch(() => {});
	}
});
