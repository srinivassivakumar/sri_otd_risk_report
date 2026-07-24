import { expect, test } from "bun:test";
import {
	escapeHtml,
	generateRiskHtml,
	type OtdRiskReportRow,
	renderHtml,
	renderMachineSection,
	renderOperationRow,
	renderWorkOrderSection,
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

test("renderWorkOrderSection shows a simplified supervisor narrative with exact source hovers", () => {
	const html = renderWorkOrderSection(
		{
			workOrderRef: "WO-100",
			partNo: "PART-A",
			severity: "at risk",
			riskScore: 91,
			confidence: "moderate",
			drivingScheduledOperationId: 1,
			projectedWorkOrderFinishDate: "2026-07-16T02:00:00.000Z",
			projectedWorkOrderLateHours: 8,
			whyNow:
				"Why now: Operation 1 is already past its planned finish and is the main schedule concern.",
			explanation: "Work order WO-100 is projected 8 hours late.",
			evidencePanels: [
				{
					label: "Work order WO-100",
					entityType: "work_order",
					why: "This is the delivery unit.",
					calculation: "Direct record lookup.",
					inputsUsed: ["work order WO-100"],
					sourceRecords: ["scheduled_operations.work_order_ref=WO-100"],
					whatItDoes: "Production order for PART-A.",
					whyItMatters: "Its final routing step controls completion.",
					currentState: "At risk.",
				},
				{
					label: "Operation 1",
					entityType: "operation",
					why: "This is the driving operation.",
					calculation: "Largest calculated finish impact.",
					inputsUsed: ["operation number 1"],
					sourceRecords: ["scheduled_operations.id=1"],
					whatItDoes: "Milling step for PART-A.",
					whyItMatters: "It drives the work-order projection.",
					currentState: "At risk.",
				},
				{
					label: "8 hours late",
					entityType: "metric",
					why: "The projected finish is later than plan.",
					calculation: "projected finish - planned finish",
					inputsUsed: ["planned finish", "projected finish"],
					sourceRecords: ["scheduled_operations.id=1"],
				},
			],
			explanationSource: "llm",
		},
		[atRiskOp()],
	);
	expect(html).toContain("Work order WO-100");
	expect(html).not.toContain("risk score");
	expect(html).not.toContain("Claim-specific confidence");
	expect(html).not.toContain("Why now:");
	expect(html).not.toContain("Part PART-A");
	expect(html).toContain("Why");
	expect(html).toContain("What it does");
	expect(html).toContain("Why this matters");
	expect(html).toContain("Current state");
	expect(html).toContain("Exact database location");
	expect(html).toContain("Table: scheduled_operations | Row ID: 1");
	expect(html).not.toContain("Explanation source:");
	expect(html).not.toContain("Supporting evidence views");
	expect(html).not.toContain("Planned finish:");
	expect(html).not.toContain("operation-explanation");
	expect(html.match(/aria-label="Show evidence for Work order WO-100"/g) ?? []).toHaveLength(1);
	expect(html).not.toContain('aria-label="Show evidence for main concern"');
});

test("paragraphs do not turn generic cause phrases into hover targets", () => {
	const operation = atRiskOp({
		explanation:
			"Operation 1 is already past its planned finish and is the main concern for this work order.",
		evidencePanels: [
			{
				label: "Operation 1",
				entityType: "operation",
				why: "This is the driving operation.",
				calculation: "Selected by schedule exposure.",
				inputsUsed: ["operation 1"],
				sourceRecords: ["scheduled_operations.id=1"],
			},
			{
				label: "is already past its planned finish",
				entityType: "cause_or_signal",
				why: "Its planned finish has passed.",
				calculation: "current time > planned finish",
				inputsUsed: ["current time", "planned finish"],
				sourceRecords: ["scheduled_operations.id=1"],
			},
			{
				label: "main concern",
				entityType: "cause_or_signal",
				why: "It has the largest schedule effect.",
				calculation: "Largest counterfactual finish effect.",
				inputsUsed: ["projected finish"],
				sourceRecords: ["scheduled_operations.id=1"],
			},
		],
	});
	const html = renderOperationRow(operation);
	expect(html).toContain('aria-label="Show evidence for Operation 1"');
	expect(html).not.toContain('aria-label="Show evidence for is already past its planned finish"');
	expect(html).not.toContain('aria-label="Show evidence for main concern"');
});

test("evidence popovers support hover, keyboard, click, and concise source proof", () => {
	const html = renderHtml(
		3,
		new Map([[2, { name: "VMC-2", ops: [atRiskOp({ machineId: 2, machineName: "VMC-2" })] }]]),
		undefined,
		[
			{
				workOrderRef: "WO-7",
				partNo: "PART-7",
				severity: "at risk",
				riskScore: 80,
				confidence: "low",
				drivingScheduledOperationId: 7,
				projectedWorkOrderFinishDate: "2026-07-23T00:00:00.000Z",
				projectedWorkOrderLateHours: 12,
				whyNow: "Why now: Operation 7 is already past its planned finish.",
				explanation: "Work order WO-7 is about 12 hours late.",
				explanationSource: "deterministic fallback",
				evidencePanels: [
					{
						label: "about 12 hours late",
						entityType: "metric",
						why: "Projected finish is later than plan.",
						calculation: "projected - planned",
						inputsUsed: ["planned finish", "projected finish"],
						sourceRecords: ["scheduled_operations.work_order_ref=WO-7"],
						evidenceLevel: "inferred",
						confidence: "low",
						provenFacts: ["Both dates are recorded."],
						unsupportedConclusion: "All routing is sequential.",
						limitationReason: "Predecessor relationships are missing.",
						missingRelationships: ["confirmed predecessor relationship"],
						dataQualityIssues: ["routing contradiction"],
						warning: "One hour is unattributed.",
					},
				],
			},
		],
	);
	expect(html).toContain('class="evidence-button"');
	expect(html).toContain('aria-expanded="false"');
	expect(html).toContain('role="tooltip"');
	expect(html).not.toContain('<span class="evidence-title">Limitation</span>');
	expect(html).toContain("Exact database location");
	expect(html).not.toContain("What cannot be concluded");
	expect(html).not.toContain("Why it cannot be concluded");
	expect(html).not.toContain("Missing relationships");
	expect(html).not.toContain("Data-quality issues");
	expect(html).not.toContain("Cannot conclude that all routing is sequential.");
	expect(html).toContain("Inferred");
	expect(html).not.toContain("Low confidence");
	expect(html).not.toContain("Explanation source:");
	expect(html).toContain('event.key === "Escape"');
	expect(html).toContain(":focus-within");
	expect(html).toContain("position: fixed");
	expect(html).toContain("max-height: calc(100vh - 1rem)");
	expect(html).toContain("function positionEvidencePopover(trigger)");
	expect(html).toContain('popover.dataset.placement = "top"');
	expect(html).not.toContain("spaceBelow");
	expect(html).toContain(
		'window.addEventListener("scroll", positionVisibleEvidencePopovers, true)',
	);
	expect(html).toContain("overflow: visible");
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
		evidenceComponentsUsed: ["getOpenOperations", "getOperationProgress"],
		modelRuntime: "OpenRouter through Flue",
		skillsUsed: ["otd-risk-assessment", "otd-risk-narrative"],
		narrativeSource: "llm with validated fallback",
		llmNarratives: 58,
		fallbackNarratives: 4,
	});

	expect(html).toContain("Agent run details");
	expect(html).toContain("openrouter/deepseek/deepseek-v4-pro");
	expect(html).toContain("generateOtdRiskReport");
	expect(html).toContain("getOpenOperations, getOperationProgress");
	expect(html).toContain("OpenRouter through Flue");
	expect(html).toContain("otd-risk-assessment, otd-risk-narrative");
	expect(html).toContain("58 LLM-authored, 4 fallback");
	expect(html).toContain(">llm<");
});

test("renderHtml shows verified source identity without secrets", () => {
	const html = renderHtml(3, new Map(), {
		executionMode: "deterministic",
		model: "none",
		toolsUsed: ["verifyDataSource"],
		skillsUsed: [],
		dataSource: {
			configuredHost: "db.mexotech.app",
			database: "machinezen",
			user: "mzagent_ro",
			serverAddress: "10.0.0.5",
			serverPort: 5432,
			timezone: "Asia/Kolkata",
			snapshotTime: "2026-07-24T10:45:00.000Z",
			isolationLevel: "repeatable read",
			readOnly: true,
			organizationId: 3,
			organizationName: "Cyient DLM Limited",
			organizationSlug: "cyient",
			organizationTimezone: "Asia/Kolkata",
			schemaContractVersion: "otd-live-v2",
			schemaChecks: [],
			verified: true,
			issues: [],
		},
	});
	expect(html).toContain("db.mexotech.app / machinezen");
	expect(html).toContain("Cyient DLM Limited (3)");
	expect(html).toContain("mzagent_ro");
	expect(html).toContain("Read only · repeatable read");
	expect(html).toContain("Verified");
	expect(html).not.toContain("password");
	expect(html).not.toContain("OPENROUTER_API_KEY");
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
