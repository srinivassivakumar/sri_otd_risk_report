import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

interface ColumnDoc {
	name: string;
	type: string;
	nullable: string;
	defaultValue: string;
	description: string;
}

interface ForeignKeyDoc {
	column: string;
	targetTable: string;
	targetColumn: string;
	deleteRule: string;
}

interface TableDoc {
	id: string;
	slug: string;
	title: string;
	purpose: string;
	primaryUsers: string;
	owner: string;
	sourceOfTruth: string;
	grain: string;
	updateMode: string;
	schedule: string;
	expectedFreshness: string;
	retention: string;
	notes: string;
	columns: ColumnDoc[];
	foreignKeys: ForeignKeyDoc[];
}

interface GroupDefinition {
	id: string;
	label: string;
	x: number;
	y: number;
	order: string[];
	color: string;
	description: string;
}

interface LayoutNode {
	x: number;
	y: number;
	groupId: string;
}

interface GraphEdge {
	id: string;
	source: string;
	target: string;
	label: string;
	kind: "fk" | "business";
	when: string;
	fromWhere: string;
	why: string;
	detail: string;
}

interface GraphView {
	id: "strict" | "business" | "operations";
	title: string;
	subtitle: string;
	description: string;
	groups: GroupDefinition[];
	layout: Record<string, LayoutNode>;
	edges: GraphEdge[];
}

const rootDir = process.cwd();
const docsDir = path.join(rootDir, "docs", "tables");
const outputPath = path.join(rootDir, "docs", "db-business-graph.html");
const nodeWidth = 148;
const nodeHeight = 110;
const groupWidth = 190;
const groupPaddingTop = 124;
const groupPaddingBottom = 28;
const rowGap = 14;

const categoryByTable: Record<string, string> = {
	"public.organizations": "tenant-access",
	"public.roles": "tenant-access",
	"public.users": "tenant-access",
	"public.session": "tenant-access",
	"public.account": "tenant-access",
	"public.apikey": "tenant-access",
	"public.verification": "tenant-access",
	"public.audit_log": "tenant-access",
	"public.audit_logs_passwords": "tenant-access",
	"public.zones": "floor-model",
	"public.machines": "floor-model",
	"public.tags": "floor-model",
	"public.machine_tags": "floor-model",
	"public.machine_supervisors": "floor-model",
	"public.machine_operators": "floor-model",
	"public.breaks": "calendar-capacity",
	"public.shifts": "calendar-capacity",
	"public.shift_breaks": "calendar-capacity",
	"public.holiday_calendars": "calendar-capacity",
	"public.weekly_off_rules": "calendar-capacity",
	"public.holiday_dates": "calendar-capacity",
	"public.machine_unavailabilities": "calendar-capacity",
	"public.scheduled_operations": "planning",
	"public.downtime_reasons": "planning",
	"public.production_runs": "execution",
	"public.production_time_logs": "execution",
	"public.downtime_events": "execution",
	"public.machine_events": "execution",
	"public.metrics": "telemetry",
	"public.part_events": "telemetry",
};

const strictGroups: GroupDefinition[] = [
	{
		id: "tenant-access",
		label: "Tenant, Access, Audit",
		x: 24,
		y: 50,
		color: "#dce9ff",
		description: "Tenant boundaries, identity, auth, and audit records.",
		order: [
			"public.organizations",
			"public.roles",
			"public.users",
			"public.session",
			"public.account",
			"public.apikey",
			"public.verification",
			"public.audit_log",
			"public.audit_logs_passwords",
		],
	},
	{
		id: "floor-model",
		label: "Floor Model",
		x: 226,
		y: 50,
		color: "#dff5e8",
		description: "Physical assets, floor topology, and assignment master data.",
		order: [
			"public.zones",
			"public.machines",
			"public.tags",
			"public.machine_tags",
			"public.machine_supervisors",
			"public.machine_operators",
		],
	},
	{
		id: "calendar-capacity",
		label: "Calendar, Breaks, Capacity",
		x: 428,
		y: 50,
		color: "#fff1d6",
		description: "Working-time assumptions and planned capacity constraints.",
		order: [
			"public.breaks",
			"public.shifts",
			"public.shift_breaks",
			"public.holiday_calendars",
			"public.weekly_off_rules",
			"public.holiday_dates",
			"public.machine_unavailabilities",
		],
	},
	{
		id: "planning",
		label: "Planning",
		x: 630,
		y: 50,
		color: "#ffe4d6",
		description: "Planned work and codified loss categories.",
		order: ["public.scheduled_operations", "public.downtime_reasons"],
	},
	{
		id: "execution",
		label: "Execution",
		x: 832,
		y: 50,
		color: "#f6def7",
		description: "Live production records created when work actually happens.",
		order: [
			"public.production_runs",
			"public.production_time_logs",
			"public.downtime_events",
			"public.machine_events",
		],
	},
	{
		id: "telemetry",
		label: "Telemetry",
		x: 1034,
		y: 50,
		color: "#d7f2f4",
		description: "Machine-generated, high-frequency operational signals.",
		order: ["public.metrics", "public.part_events"],
	},
];

const businessGroups: GroupDefinition[] = [
	{
		id: "business-context",
		label: "Business Context",
		x: 24,
		y: 50,
		color: "#dce9ff",
		description: "Who the customer is, who works there, and what assets exist.",
		order: [
			"public.organizations",
			"public.roles",
			"public.users",
			"public.zones",
			"public.machines",
			"public.tags",
			"public.machine_tags",
			"public.machine_supervisors",
			"public.machine_operators",
		],
	},
	{
		id: "calendar-rules",
		label: "Working Calendar",
		x: 226,
		y: 50,
		color: "#fff1d6",
		description: "What time is realistically available for production.",
		order: [
			"public.holiday_calendars",
			"public.weekly_off_rules",
			"public.holiday_dates",
			"public.breaks",
			"public.shifts",
			"public.shift_breaks",
			"public.machine_unavailabilities",
		],
	},
	{
		id: "plan",
		label: "Plan The Work",
		x: 428,
		y: 50,
		color: "#ffe4d6",
		description: "Imported and scheduled work that the business intends to complete.",
		order: ["public.scheduled_operations", "public.downtime_reasons"],
	},
	{
		id: "execute",
		label: "Run The Work",
		x: 630,
		y: 50,
		color: "#f6def7",
		description: "Records created when operators start, stop, and log work on the floor.",
		order: [
			"public.production_runs",
			"public.production_time_logs",
			"public.downtime_events",
		],
	},
	{
		id: "observe",
		label: "Observe The Floor",
		x: 832,
		y: 50,
		color: "#d7f2f4",
		description: "Signals and events emitted by the machine and monitoring stack.",
		order: ["public.metrics", "public.part_events", "public.machine_events"],
	},
	{
		id: "governance",
		label: "Govern, Secure, Audit",
		x: 1034,
		y: 50,
		color: "#e7e3ff",
		description: "Authentication, service access, and traceability for business-critical changes.",
		order: [
			"public.session",
			"public.account",
			"public.apikey",
			"public.verification",
			"public.audit_log",
			"public.audit_logs_passwords",
		],
	},
];

const operationsGroups: GroupDefinition[] = [
	{
		id: "plan",
		label: "Plan The Work",
		x: 52,
		y: 50,
		color: "#ffe4d6",
		description: "Demand, schedule commitments, and the rules that define expected loss and capacity.",
		order: [
			"public.scheduled_operations",
			"public.downtime_reasons",
			"public.shifts",
			"public.shift_breaks",
			"public.machine_unavailabilities",
		],
	},
	{
		id: "execute",
		label: "Run The Work",
		x: 314,
		y: 50,
		color: "#f6def7",
		description: "What operators and machines actually do while the order is live on the floor.",
		order: [
			"public.production_runs",
			"public.production_time_logs",
			"public.downtime_events",
		],
	},
	{
		id: "observe",
		label: "Observe The Floor",
		x: 576,
		y: 50,
		color: "#d7f2f4",
		description: "The machine-side signal layer that confirms, challenges, or enriches the execution story.",
		order: ["public.machine_events", "public.metrics", "public.part_events"],
	},
];

function shortName(tableId: string): string {
	return tableId.replace(/^public\./, "");
}

function toSentenceCase(value: string): string {
	if (!value) return value;
	return value.charAt(0).toUpperCase() + value.slice(1);
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function extractSection(content: string, heading: string): string {
	const pattern = new RegExp(`## ${heading}\\n([\\s\\S]*?)(?=\\n## |$)`);
	const match = content.match(pattern);
	return match?.[1]?.trim() ?? "";
}

function extractBulletValue(section: string, label: string): string {
	const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const pattern = new RegExp(`- \\*\\*${escapedLabel}:\\*\\*\\s*([^\\n]+)`);
	return section.match(pattern)?.[1]?.trim() ?? "";
}

function extractColumns(section: string): ColumnDoc[] {
	const lines = section
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("|"));

	if (lines.length < 3) {
		return [];
	}

	const rows = lines.slice(2);
	const columns: ColumnDoc[] = [];

	for (const row of rows) {
		const parts = row
			.split("|")
			.slice(1, -1)
			.map((part) => part.trim());

		if (parts.length < 5) continue;

		columns.push({
			name: parts[0] ?? "",
			type: parts[1] ?? "",
			nullable: parts[2] ?? "",
			defaultValue: parts[3] ?? "",
			description: parts[4] ?? "",
		});
	}

	return columns;
}

function extractForeignKeys(section: string): ForeignKeyDoc[] {
	const lines = section.split("\n");
	const foreignKeys: ForeignKeyDoc[] = [];
	let inForeignKeyBlock = false;

	for (const rawLine of lines) {
		const line = rawLine.trim();

		if (line.startsWith("- **Foreign keys:**")) {
			inForeignKeyBlock = true;
			continue;
		}

		if (!inForeignKeyBlock) continue;
		if (line.startsWith("- **Outgoing relationships:**")) break;
		if (!line.startsWith("-")) continue;

		const cleaned = line.replace(/`/g, "");
		const match = cleaned.match(/-\s+([^ ]+)\s+→\s+([a-z_]+)\.([a-z_]+)\s+\(([^)]+)\)/i);
		if (!match) continue;

		const [, column = "", targetTable = "", targetColumn = "", deleteRule = ""] = match;
		foreignKeys.push({
			column,
			targetTable: `public.${targetTable}`,
			targetColumn,
			deleteRule,
		});
	}

	return foreignKeys;
}

async function readTableDocs(): Promise<TableDoc[]> {
	const files = (await readdir(docsDir))
		.filter((file) => file.startsWith("public.") && file.endsWith(".md"))
		.sort();

	const tables: TableDoc[] = [];

	for (const file of files) {
		const fullPath = path.join(docsDir, file);
		const content = await readFile(fullPath, "utf8");
		const title = content.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? file.replace(/\.md$/, "");
		const purposeSection = extractSection(content, "Purpose");
		const freshnessSection = extractSection(content, "Freshness & SLAs");
		const columnsSection = extractSection(content, "Columns \\(data dictionary\\)");
		const relationshipsSection = extractSection(content, "Keys & relationships");
		const grainSection = extractSection(content, "Grain");
		const slug = file.replace(/\.md$/, "");

		tables.push({
			id: title,
			slug,
			title,
			purpose: extractBulletValue(purposeSection, "What it represents"),
			primaryUsers: extractBulletValue(purposeSection, "Primary users/consumers"),
			owner: extractBulletValue(purposeSection, "Owner"),
			sourceOfTruth: extractBulletValue(purposeSection, "Source of truth"),
			grain: grainSection.replaceAll("\n", " ").trim(),
			updateMode: extractBulletValue(freshnessSection, "Update mode"),
			schedule: extractBulletValue(freshnessSection, "Schedule"),
			expectedFreshness: extractBulletValue(freshnessSection, "Expected freshness"),
			retention: extractBulletValue(freshnessSection, "Retention"),
			notes: extractBulletValue(extractSection(content, "Data classification"), "Notes"),
			columns: extractColumns(columnsSection),
			foreignKeys: extractForeignKeys(relationshipsSection),
		});
	}

	return tables;
}

function buildLayout(groups: GroupDefinition[]): Record<string, LayoutNode> {
	const layout: Record<string, LayoutNode> = {};

	for (const group of groups) {
		group.order.forEach((tableId, index) => {
			layout[tableId] = {
				x: group.x + 20,
				y: group.y + groupPaddingTop + index * (nodeHeight + rowGap),
				groupId: group.id,
			};
		});
	}

	return layout;
}

function buildStrictEdges(tables: TableDoc[]): GraphEdge[] {
	const tableMap = new Map(tables.map((table) => [table.id, table]));
	const edges: GraphEdge[] = [];

	for (const table of tables) {
		for (const fk of table.foreignKeys) {
			const target = tableMap.get(fk.targetTable);
			if (!target) continue;

			edges.push({
				id: `${table.id}__${fk.column}__${fk.targetTable}`,
				source: fk.targetTable,
				target: table.id,
				label: fk.column,
				kind: "fk",
				when: table.schedule || table.updateMode || "Populated when this row is created or updated.",
				fromWhere:
					table.primaryUsers || table.sourceOfTruth || "Application or integration workflow tied to this table.",
				why: `The ${shortName(table.id)} row needs a valid ${shortName(fk.targetTable)} reference for tenant scope or business context.`,
				detail: `${shortName(table.id)} stores ${fk.column} to point at ${shortName(fk.targetTable)}.${fk.targetColumn}. Delete rule: ${fk.deleteRule}.`,
			});
		}
	}

	return edges;
}

function buildBusinessEdges(): GraphEdge[] {
	return [
		{
			id: "business-org-machines",
			source: "public.organizations",
			target: "public.machines",
			label: "provision assets",
			kind: "business",
			when: "During customer onboarding and machine installation.",
			fromWhere: "Admin setup and equipment master-data maintenance.",
			why: "Every monitored machine belongs to a tenant so analytics, scheduling, and permissions stay organization-scoped.",
			detail: "This edge is the asset master-data starting point for all production and telemetry records.",
		},
		{
			id: "business-org-users",
			source: "public.organizations",
			target: "public.users",
			label: "onboard people",
			kind: "business",
			when: "During employee onboarding and access changes.",
			fromWhere: "User-management workflows and auth setup.",
			why: "The business needs named operators, supervisors, and admins attached to one organization for accountability.",
			detail: "Without this edge, production runs, downtime ownership, and approval trails cannot be traced back to people.",
		},
		{
			id: "business-roles-users",
			source: "public.roles",
			target: "public.users",
			label: "assign authority",
			kind: "business",
			when: "Whenever a user is created or their permissions change.",
			fromWhere: "Role-based access-control workflows.",
			why: "The same person data only becomes operationally meaningful when the system knows whether they are an operator, supervisor, or admin.",
			detail: "This governs who can start runs, classify rework, and resolve downtime.",
		},
		{
			id: "business-zones-machines",
			source: "public.zones",
			target: "public.machines",
			label: "group capacity",
			kind: "business",
			when: "When the floor layout is modeled or updated.",
			fromWhere: "Factory setup and machine reassignment.",
			why: "Zones let the business reason about cells, departments, and localized bottlenecks instead of isolated machines.",
			detail: "This supports qualitative insights like cell-level instability or zone-specific congestion.",
		},
		{
			id: "business-machines-scheduled",
			source: "public.machines",
			target: "public.scheduled_operations",
			label: "assign work",
			kind: "business",
			when: "When schedulers or ERP imports bind an operation to a machine.",
			fromWhere: "Planning workflow or ERP synchronization.",
			why: "A planned order becomes a real capacity commitment only after it is assigned to a specific asset.",
			detail: "This edge is where demand becomes load on a particular machine.",
		},
		{
			id: "business-calendar-scheduled",
			source: "public.holiday_calendars",
			target: "public.scheduled_operations",
			label: "set workable dates",
			kind: "business",
			when: "Before or during schedule generation.",
			fromWhere: "HR and planning calendar maintenance.",
			why: "Schedules should reflect working days, otherwise lateness is partly self-inflicted by bad assumptions.",
			detail: "The calendar layer distinguishes impossible plans from poor execution.",
		},
		{
			id: "business-breaks-logs",
			source: "public.shift_breaks",
			target: "public.production_time_logs",
			label: "planned pause context",
			kind: "business",
			when: "When time logs are analyzed against expected shift structure.",
			fromWhere: "Shift configuration and break design.",
			why: "You need planned-break context to separate avoidable downtime from normal shift rhythm.",
			detail: "This is a key input for qualitative guidance about discipline vs schedule design.",
		},
		{
			id: "business-unavailability-scheduled",
			source: "public.machine_unavailabilities",
			target: "public.scheduled_operations",
			label: "block capacity",
			kind: "business",
			when: "When maintenance or planned stops are entered before scheduling.",
			fromWhere: "Maintenance planning and shop-floor coordination.",
			why: "The system should not promise output from a machine that is intentionally unavailable.",
			detail: "This edge helps identify overcommitment created by the planning process, not by operators.",
		},
		{
			id: "business-users-machine-operators",
			source: "public.users",
			target: "public.machine_operators",
			label: "assign operator",
			kind: "business",
			when: "At shift start, reassignment, or relief handoff.",
			fromWhere: "Operator assignment workflow.",
			why: "Active operator assignment is the bridge between human labor and machine execution.",
			detail: "It creates accountability and allows later run-level performance narratives.",
		},
		{
			id: "business-machine-operators-production-runs",
			source: "public.machine_operators",
			target: "public.production_runs",
			label: "start live work",
			kind: "business",
			when: "When an operator actually starts a released operation.",
			fromWhere: "Shop-floor console or execution workflow.",
			why: "This is the moment the plan becomes an active job with measurable execution behavior.",
			detail: "It is one of the most important transitions in the entire business graph.",
		},
		{
			id: "business-scheduled-production-runs",
			source: "public.scheduled_operations",
			target: "public.production_runs",
			label: "instantiate run",
			kind: "business",
			when: "When released work begins on the floor.",
			fromWhere: "Operator start action or automation around released work orders.",
			why: "The business needs a transactional record of actual execution against the plan.",
			detail: "This creates the object used for lateness, quantity, downtime, and execution analysis.",
		},
		{
			id: "business-production-runs-time-logs",
			source: "public.production_runs",
			target: "public.production_time_logs",
			label: "segment execution",
			kind: "business",
			when: "Whenever setup, production, or rework sessions are started or paused.",
			fromWhere: "Execution tracking workflow.",
			why: "Managers need to know how run time was actually spent, not just when the run began and ended.",
			detail: "This edge enables insights about setup drag, rework burden, and idle pockets inside a run.",
		},
		{
			id: "business-production-runs-downtime-events",
			source: "public.production_runs",
			target: "public.downtime_events",
			label: "capture losses",
			kind: "business",
			when: "When a stoppage occurs during an active run.",
			fromWhere: "Manual downtime reporting or auto-detection service.",
			why: "Linking downtime to a run tells the business which order lost time and how much of the commitment was affected.",
			detail: "This is essential for order-specific recovery recommendations.",
		},
		{
			id: "business-downtime-reasons-downtime-events",
			source: "public.downtime_reasons",
			target: "public.downtime_events",
			label: "explain loss",
			kind: "business",
			when: "When an event is classified during or after stoppage reporting.",
			fromWhere: "Operator, supervisor, or post-facto analysis.",
			why: "Raw lost minutes are weak. Categorized causes support managerial action and accountability.",
			detail: "The management vs performance split is especially valuable for business-facing recommendations.",
		},
		{
			id: "business-metrics-downtime-events",
			source: "public.metrics",
			target: "public.downtime_events",
			label: "auto-detect stoppage",
			kind: "business",
			when: "Continuously, as telemetry indicates a stop condition.",
			fromWhere: "MQTT/Modbus collectors and downtime detection logic.",
			why: "The business should not depend only on manual reporting for machine losses.",
			detail: "This edge creates a more objective signal for hidden or under-reported downtime.",
		},
		{
			id: "business-metrics-machine-events",
			source: "public.metrics",
			target: "public.machine_events",
			label: "raise floor signals",
			kind: "business",
			when: "As machine conditions change in real time.",
			fromWhere: "Monitoring and event-generation services.",
			why: "Operators and supervisors need machine-level alerts before those issues become schedule misses.",
			detail: "This is the alerting and event-stream branch of the telemetry layer.",
		},
		{
			id: "business-metrics-part-events",
			source: "public.metrics",
			target: "public.part_events",
			label: "enrich telemetry",
			kind: "business",
			when: "As part counters and time counters are sampled from the controller.",
			fromWhere: "Machine collectors and telemetry enrichment logic.",
			why: "Part events translate raw controller signals into work-order-aware production evidence.",
			detail: "This is where machine-native counters become useful for cycle, efficiency, and rework analysis.",
		},
		{
			id: "business-production-runs-part-events",
			source: "public.production_runs",
			target: "public.part_events",
			label: "attach run context",
			kind: "business",
			when: "While a machine is sampling part telemetry during an active run.",
			fromWhere: "Telemetry enrichment against the current run.",
			why: "The business needs machine telemetry tied back to the exact execution record it belongs to.",
			detail: "This edge enables run-level cycle analysis and output validation.",
		},
		{
			id: "business-scheduled-part-events",
			source: "public.scheduled_operations",
			target: "public.part_events",
			label: "attach order context",
			kind: "business",
			when: "As part telemetry is mapped to work order, part number, and operation metadata.",
			fromWhere: "Execution context enrichment logic.",
			why: "Otherwise the telemetry says a machine produced something, but not what business commitment it served.",
			detail: "This edge is what makes qualitative part-family and operation-level insights possible.",
		},
		{
			id: "business-part-events-machine-events",
			source: "public.part_events",
			target: "public.machine_events",
			label: "surface milestones",
			kind: "business",
			when: "When part counts or production milestones trigger notifications.",
			fromWhere: "Real-time eventing logic on top of telemetry.",
			why: "The floor often cares about threshold events, not every raw sample.",
			detail: "This is the human-readable operational signal generated from telemetry.",
		},
		{
			id: "business-users-session",
			source: "public.users",
			target: "public.session",
			label: "authenticate access",
			kind: "business",
			when: "Whenever a user logs in.",
			fromWhere: "Better-Auth session management.",
			why: "The business needs to know who had active access to the operational system.",
			detail: "Useful for security, traceability, and interpreting who could have taken an action.",
		},
		{
			id: "business-users-audit",
			source: "public.users",
			target: "public.audit_log",
			label: "trace changes",
			kind: "business",
			when: "When users modify important entities.",
			fromWhere: "Application audit hooks.",
			why: "High-impact operational changes need a trail for review and accountability.",
			detail: "This is the bridge from actions on the floor to governance and post-mortem analysis.",
		},
	];
}

function buildOperationsEdges(): GraphEdge[] {
	return [
		{
			id: "operations-scheduled-production-runs",
			source: "public.scheduled_operations",
			target: "public.production_runs",
			label: "release into execution",
			kind: "business",
			when: "When planned work actually starts on the shop floor.",
			fromWhere: "Operator start action or execution workflow against a released order.",
			why: "This is the moment a business commitment becomes a live job with measurable outcomes.",
			detail: "A scheduled operation creates the execution envelope for actual start, finish, output, and delay analysis.",
		},
		{
			id: "operations-shifts-production-time-logs",
			source: "public.shifts",
			target: "public.production_time_logs",
			label: "frame work windows",
			kind: "business",
			when: "Whenever time logs are interpreted against expected shift structure.",
			fromWhere: "Shift master data maintained by planners and supervisors.",
			why: "Without shift context, time-on-machine cannot be separated cleanly into productive time, expected idle time, and off-hours activity.",
			detail: "Shift definitions turn raw session timestamps into managerial insight about adherence and capacity use.",
		},
		{
			id: "operations-shift-breaks-production-time-logs",
			source: "public.shift_breaks",
			target: "public.production_time_logs",
			label: "explain planned pauses",
			kind: "business",
			when: "During session analysis and productivity review.",
			fromWhere: "Configured break design inside each shift.",
			why: "Planned pauses should not be misread as execution failure.",
			detail: "This is necessary for separating normal rhythm from avoidable stop-start behavior.",
		},
		{
			id: "operations-unavailability-scheduled",
			source: "public.machine_unavailabilities",
			target: "public.scheduled_operations",
			label: "constrain the plan",
			kind: "business",
			when: "Before or during scheduling when a machine is intentionally unavailable.",
			fromWhere: "Maintenance planning and floor coordination.",
			why: "A realistic plan must respect known outages, otherwise misses are baked in before execution begins.",
			detail: "This helps distinguish bad planning from poor operational discipline.",
		},
		{
			id: "operations-production-runs-time-logs",
			source: "public.production_runs",
			target: "public.production_time_logs",
			label: "segment live work",
			kind: "business",
			when: "Whenever setup, production, or rework sessions start, pause, or complete.",
			fromWhere: "Real-time execution tracking.",
			why: "Managers need to see how the run was spent, not just that it existed.",
			detail: "This is the basis for setup drag, rework intensity, and session-level execution quality.",
		},
		{
			id: "operations-production-runs-downtime-events",
			source: "public.production_runs",
			target: "public.downtime_events",
			label: "record interruptions",
			kind: "business",
			when: "When the live job is interrupted by a stop.",
			fromWhere: "Operator reports or auto-detection logic tied to the active run.",
			why: "The business needs each loss attached to the job it hurt.",
			detail: "This is the core connection for run-level loss narratives and recovery actions.",
		},
		{
			id: "operations-downtime-reasons-downtime-events",
			source: "public.downtime_reasons",
			target: "public.downtime_events",
			label: "classify losses",
			kind: "business",
			when: "When a stoppage gets categorized during or after reporting.",
			fromWhere: "Operator, supervisor, or post-shift review.",
			why: "Minutes without reasons are weak signals. Coded loss reasons support action and accountability.",
			detail: "The category model is what converts stop time into business-facing explanation.",
		},
		{
			id: "operations-metrics-downtime-events",
			source: "public.metrics",
			target: "public.downtime_events",
			label: "detect hidden stops",
			kind: "business",
			when: "Continuously as telemetry shows a stop condition.",
			fromWhere: "Machine collectors and downtime detection service.",
			why: "This reduces reliance on manual stop reporting and exposes underreported losses.",
			detail: "Telemetry-backed downtime improves trust in execution analysis.",
		},
		{
			id: "operations-metrics-machine-events",
			source: "public.metrics",
			target: "public.machine_events",
			label: "raise machine signals",
			kind: "business",
			when: "As machine conditions change in real time.",
			fromWhere: "Telemetry ingestion and eventing logic.",
			why: "Supervisors need immediate, interpretable signals instead of only raw samples.",
			detail: "This is the alerting branch of the observe-the-floor layer.",
		},
		{
			id: "operations-metrics-part-events",
			source: "public.metrics",
			target: "public.part_events",
			label: "turn samples into output evidence",
			kind: "business",
			when: "As counters and machine runtime samples are enriched.",
			fromWhere: "Telemetry processing pipeline.",
			why: "Raw machine samples only become meaningful when translated into production evidence.",
			detail: "This supports cycle and throughput stories grounded in controller data.",
		},
		{
			id: "operations-production-runs-part-events",
			source: "public.production_runs",
			target: "public.part_events",
			label: "attach run context",
			kind: "business",
			when: "While machine-side output signals occur during an active run.",
			fromWhere: "Execution-context enrichment.",
			why: "The business needs telemetry tied back to the exact job being executed.",
			detail: "This is what lets telemetry validate or challenge reported execution behavior.",
		},
		{
			id: "operations-part-events-machine-events",
			source: "public.part_events",
			target: "public.machine_events",
			label: "surface milestones",
			kind: "business",
			when: "When output milestones trigger notifications or operator-visible events.",
			fromWhere: "Real-time event generation on top of production evidence.",
			why: "The floor acts on meaningful thresholds, not on every raw sample.",
			detail: "This converts machine evidence into operationally usable floor signals.",
		},
	];
}

function groupHeight(group: GroupDefinition): number {
	return groupPaddingTop + groupPaddingBottom + group.order.length * nodeHeight + (group.order.length - 1) * rowGap;
}

function graphBounds(groups: GroupDefinition[]): { width: number; height: number } {
	const width = Math.max(...groups.map((group) => group.x + groupWidth)) + 50;
	const height = Math.max(...groups.map((group) => group.y + groupHeight(group))) + 50;
	return { width, height };
}

function buildHtml(tables: TableDoc[], views: GraphView[]): string {
	const tableMap = Object.fromEntries(tables.map((table) => [table.id, table]));
	const payload = {
		generatedAt: new Date().toISOString(),
		tables,
		tableMap,
		views,
	};

	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>DB Business Graph</title>
  <style>
    :root {
      --bg: #f5f2ea;
      --panel: rgba(255, 250, 242, 0.9);
      --ink: #15202b;
      --muted: #5d6a74;
      --line: #d6cfc2;
      --accent: #b55233;
      --accent-soft: #f4d6c8;
      --node: #fffdf8;
      --shadow: 0 18px 40px rgba(21, 32, 43, 0.08);
      --radius: 18px;
      --mono: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
      --sans: "Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif;
      --ui: "Avenir Next", "Segoe UI", sans-serif;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(circle at top left, rgba(181, 82, 51, 0.14), transparent 30%),
        radial-gradient(circle at bottom right, rgba(53, 92, 125, 0.12), transparent 28%),
        var(--bg);
      color: var(--ink);
      font-family: var(--ui);
    }

    .shell {
      padding: 20px;
      min-height: 100vh;
    }

    .workspace {
      backdrop-filter: blur(16px);
      background: var(--panel);
      border-radius: 24px;
      box-shadow: var(--shadow);
    }

    .workspace {
      padding: 18px;
      overflow: hidden;
    }

    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .title-block h1 {
      margin: 0;
      font-family: var(--sans);
      font-size: 2rem;
      line-height: 1;
      letter-spacing: -0.03em;
    }

    .title-block p {
      margin: 10px 0 0;
      color: var(--muted);
      max-width: 800px;
      line-height: 1.5;
    }

    .controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .view-switch {
      display: inline-flex;
      gap: 8px;
      background: rgba(255,255,255,0.75);
      padding: 6px;
      border-radius: 999px;
    }

    .view-switch button {
      border: none;
      border-radius: 999px;
      padding: 10px 14px;
      font-weight: 700;
      font-family: var(--ui);
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }

    .view-switch button.active {
      background: var(--ink);
      color: white;
    }

    .search {
      border-radius: 999px;
      border: none;
      background: rgba(255,255,255,0.8);
      padding: 10px 14px;
      min-width: 240px;
      font: inherit;
      color: var(--ink);
    }

    .summary {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }

    .summary-card {
      background: rgba(255,255,255,0.72);
      border-radius: 14px;
      padding: 8px 12px;
      min-width: 132px;
    }

    .summary-card strong {
      display: block;
      font-size: 1.1rem;
    }

    .summary-card span {
      color: var(--muted);
      font-size: 0.92rem;
    }

    .graph-wrap {
      border-radius: 18px;
      background:
        linear-gradient(rgba(255,255,255,0.68), rgba(255,255,255,0.68)),
        repeating-linear-gradient(0deg, transparent, transparent 31px, rgba(21,32,43,0.03) 31px, rgba(21,32,43,0.03) 32px),
        repeating-linear-gradient(90deg, transparent, transparent 31px, rgba(21,32,43,0.03) 31px, rgba(21,32,43,0.03) 32px);
      overflow: auto;
      height: calc(100vh - 220px);
      min-height: 720px;
      position: relative;
      padding: 10px;
    }

    .graph-canvas {
      position: relative;
      min-width: 100%;
      min-height: 100%;
    }

    .group {
      position: absolute;
      border-radius: 22px;
      padding: 12px 12px 10px;
      overflow: hidden;
    }

    .group::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(255,255,255,0.3), transparent 40%);
      pointer-events: none;
    }

    .group h2 {
      margin: 0;
      font-size: 0.82rem;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      max-width: 136px;
    }

    .group p {
      margin: 6px 0 0;
      color: #314250;
      font-size: 0.7rem;
      line-height: 1.32;
      max-width: 136px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .edges {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: visible;
    }

    .edge {
      pointer-events: auto;
      cursor: pointer;
    }

    .edge-line {
      fill: none;
      stroke: rgba(21, 32, 43, 0.32);
      stroke-width: 2;
    }

    .edge-hit {
      fill: none;
      stroke: transparent;
      stroke-width: 14;
    }

    .edge-label {
      font-family: var(--ui);
      font-size: 11px;
      fill: #2a3742;
      paint-order: stroke;
      stroke: rgba(255, 253, 248, 0.9);
      stroke-width: 4px;
      stroke-linejoin: round;
    }

    .edge.selected .edge-line {
      stroke: var(--accent);
      stroke-width: 3;
    }

    .edge.dimmed {
      opacity: 0.22;
    }

    .node {
      position: absolute;
      width: ${nodeWidth}px;
      min-height: ${nodeHeight}px;
      padding: 8px 10px 9px;
      border-radius: 14px;
      background: var(--node);
      box-shadow: 0 12px 24px rgba(21, 32, 43, 0.08);
      cursor: pointer;
      transition: transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease;
    }

    .node:hover {
      transform: translateY(-2px);
      box-shadow: 0 18px 28px rgba(21, 32, 43, 0.12);
    }

    .node.selected {
      box-shadow: 0 18px 28px rgba(181, 82, 51, 0.18), 0 0 0 3px rgba(181, 82, 51, 0.18);
    }

    .node.dimmed {
      opacity: 0.28;
    }

    .node small {
      display: block;
      color: var(--muted);
      font-size: 0.58rem;
      margin-bottom: 4px;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .node strong {
      display: block;
      font-size: 0.72rem;
      line-height: 1.18;
      margin-bottom: 4px;
      font-family: var(--mono);
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .node p {
      margin: 0;
      font-size: 0.72rem;
      color: #40505f;
      line-height: 1.24;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .inspector {
      position: fixed;
      right: 28px;
      bottom: 28px;
      width: min(520px, calc(100vw - 56px));
      max-height: calc(100vh - 56px);
      overflow: auto;
      padding: 20px;
      backdrop-filter: blur(18px);
      background: rgba(255, 250, 242, 0.96);
      border-radius: 24px;
      box-shadow: 0 24px 60px rgba(21, 32, 43, 0.18);
      display: none;
      z-index: 30;
    }

    .inspector.open {
      display: block;
    }

    .inspector h2 {
      margin: 0;
      font-family: var(--sans);
      font-size: 1.6rem;
      line-height: 1.05;
      letter-spacing: -0.03em;
    }

    .inspector .eyebrow {
      color: var(--accent);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      font-size: 0.78rem;
      margin-bottom: 10px;
    }

    .inspector p {
      color: #364452;
      line-height: 1.55;
    }

    .inspector-close {
      position: sticky;
      top: 0;
      float: right;
      border: none;
      background: rgba(21, 32, 43, 0.08);
      color: var(--ink);
      width: 34px;
      height: 34px;
      border-radius: 999px;
      cursor: pointer;
      font-size: 1rem;
      font-weight: 700;
    }

    .meta-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      margin: 18px 0;
    }

    .meta-card {
      border-radius: 16px;
      padding: 12px 14px;
      background: rgba(255,255,255,0.75);
    }

    .meta-card span {
      display: block;
      color: var(--muted);
      font-size: 0.78rem;
      margin-bottom: 4px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .meta-card strong {
      font-size: 0.95rem;
      line-height: 1.4;
    }

    .columns {
      margin-top: 18px;
    }

    .columns h3, .help h3 {
      margin: 0 0 12px;
      font-size: 0.92rem;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }

    .column-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.84rem;
      background: rgba(255,255,255,0.72);
      border-radius: 16px;
      overflow: hidden;
    }

    .column-table th, .column-table td {
      text-align: left;
      padding: 10px 12px;
      vertical-align: top;
      border-bottom: 1px solid rgba(214, 207, 194, 0.75);
    }

    .column-table tr:last-child td {
      border-bottom: none;
    }

    .column-table th {
      font-size: 0.72rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      background: rgba(255,255,255,0.92);
    }

    code {
      font-family: var(--mono);
      font-size: 0.82rem;
      color: #18344c;
    }

    .help {
      background: rgba(255,255,255,0.75);
      border-radius: 18px;
      padding: 16px;
    }

    .help ul {
      margin: 0;
      padding-left: 18px;
      color: #364452;
      line-height: 1.55;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      border-radius: 999px;
      padding: 6px 10px;
      font-size: 0.78rem;
      font-weight: 700;
      background: var(--accent-soft);
      color: #7d2f1a;
    }

    @media (max-width: 1180px) {
      .graph-wrap {
        height: 70vh;
      }

      .inspector {
        right: 16px;
        bottom: 16px;
        width: calc(100vw - 32px);
        max-height: 58vh;
      }
    }
  </style>
</head>
<body>
  <div class="shell">
    <main class="workspace">
      <div class="header">
        <div class="title-block">
          <h1>DB Business Graph</h1>
          <p id="view-description"></p>
        </div>
        <div class="controls">
          <div class="view-switch">
            <button type="button" data-view="strict" class="active">Strict data graph</button>
            <button type="button" data-view="business">Business flow graph</button>
            <button type="button" data-view="operations">Plan / run / observe</button>
          </div>
          <input id="search" class="search" type="search" placeholder="Filter tables by name or purpose">
        </div>
      </div>
      <div class="summary">
        <div class="summary-card">
          <strong id="table-count"></strong>
          <span>Documented tables</span>
        </div>
        <div class="summary-card">
          <strong id="edge-count"></strong>
          <span>Visible relationships</span>
        </div>
        <div class="summary-card">
          <strong id="view-title"></strong>
          <span>Active perspective</span>
        </div>
      </div>
      <div class="graph-wrap">
        <div id="graph-canvas" class="graph-canvas"></div>
      </div>
    </main>
  </div>
  <aside class="inspector" id="inspector"></aside>

  <script id="graph-data" type="application/json">${JSON.stringify(payload).replaceAll(
		"</script",
		"<\\/script",
	)}</script>
  <script>
    const payload = JSON.parse(document.getElementById("graph-data").textContent);
    const canvas = document.getElementById("graph-canvas");
    const inspector = document.getElementById("inspector");
    const searchInput = document.getElementById("search");
    const viewDescription = document.getElementById("view-description");
    const tableCount = document.getElementById("table-count");
    const edgeCount = document.getElementById("edge-count");
    const viewTitle = document.getElementById("view-title");
    const buttons = Array.from(document.querySelectorAll("[data-view]"));

    const state = {
      viewId: "strict",
      selectedNodeId: new URLSearchParams(window.location.hash.slice(1)).get("table"),
      selectedEdgeId: null,
      query: "",
    };

    tableCount.textContent = String(payload.tables.length);

    function currentView() {
      return payload.views.find((view) => view.id === state.viewId);
    }

    function searchableText(table) {
      return [table.id, table.purpose, table.primaryUsers, table.grain].join(" ").toLowerCase();
    }

    function nodeMatches(table) {
      const query = state.query.trim().toLowerCase();
      if (!query) return true;
      return searchableText(table).includes(query);
    }

    function connectedNodeIds(view, edgeId) {
      const edge = view.edges.find((item) => item.id === edgeId);
      if (!edge) return new Set();
      return new Set([edge.source, edge.target]);
    }

    function buildEmptyState() {
      return \`
        <div class="help">
          <div class="eyebrow">Guide</div>
          <h2>Explore the graph</h2>
          <p>Click a table node to inspect its purpose, grain, freshness, and full column list. Its connections will appear only for that table. Click a connection to see when that flow is populated, where it comes from, and why it matters.</p>
          <h3>How to use it</h3>
          <ul>
            <li><strong>Strict data graph:</strong> direct foreign-key and structural relationships.</li>
            <li><strong>Business flow graph:</strong> how planning, assignments, telemetry, and downtime data are created in practice.</li>
            <li><strong>Plan / run / observe:</strong> a focused operational loop covering planning, execution, and floor observation.</li>
            <li><strong>Filter:</strong> search table names or business purpose text to narrow the graph.</li>
          </ul>
          <p class="badge">Generated from docs/tables on \${new Date(payload.generatedAt).toLocaleString()}</p>
        </div>
      \`;
    }

    function wrapInspector(content) {
      return \`<button type="button" class="inspector-close" id="inspector-close" aria-label="Close details">×</button>\${content}\`;
    }

    function renderNodeSidebar(table) {
      const columnRows = table.columns.map((column) => \`
        <tr>
          <td><code>\${column.name}</code></td>
          <td>\${column.type}</td>
          <td>\${column.description}</td>
        </tr>
      \`).join("");

      return wrapInspector(\`
        <div class="eyebrow">Table</div>
        <h2>\${table.id}</h2>
        <p>\${table.purpose}</p>
        <div class="meta-grid">
          <div class="meta-card">
            <span>Grain</span>
            <strong>\${table.grain || "Not documented"}</strong>
          </div>
          <div class="meta-card">
            <span>Update mode</span>
            <strong>\${table.updateMode || "Not documented"}</strong>
          </div>
          <div class="meta-card">
            <span>Population schedule</span>
            <strong>\${table.schedule || "Not documented"}</strong>
          </div>
          <div class="meta-card">
            <span>Primary users</span>
            <strong>\${table.primaryUsers || "Not documented"}</strong>
          </div>
          <div class="meta-card">
            <span>Source of truth</span>
            <strong>\${table.sourceOfTruth || "Not documented"}</strong>
          </div>
          <div class="meta-card">
            <span>Notes</span>
            <strong>\${table.notes || "Not documented"}</strong>
          </div>
        </div>
        <div class="columns">
          <h3>Columns</h3>
          <table class="column-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>What it is for</th>
              </tr>
            </thead>
            <tbody>\${columnRows}</tbody>
          </table>
        </div>
      \`);
    }

    function renderEdgeSidebar(view, edge) {
      const source = payload.tableMap[edge.source];
      const target = payload.tableMap[edge.target];
      return wrapInspector(\`
        <div class="eyebrow">Connection</div>
        <h2>\${edge.label}</h2>
        <p><code>\${source.id}</code> → <code>\${target.id}</code></p>
        <div class="meta-grid">
          <div class="meta-card">
            <span>When populated</span>
            <strong>\${edge.when}</strong>
          </div>
          <div class="meta-card">
            <span>From where</span>
            <strong>\${edge.fromWhere}</strong>
          </div>
          <div class="meta-card">
            <span>Why it exists</span>
            <strong>\${edge.why}</strong>
          </div>
          <div class="meta-card">
            <span>Perspective</span>
            <strong>\${view.title}</strong>
          </div>
        </div>
        <div class="help">
          <h3>Connection detail</h3>
          <p>\${edge.detail}</p>
        </div>
      \`);
    }

    function bindInspectorClose() {
      const button = document.getElementById("inspector-close");
      if (!button) return;
      button.addEventListener("click", () => {
        state.selectedNodeId = null;
        state.selectedEdgeId = null;
        render();
        renderInspector();
      });
    }

    function renderInspector() {
      const view = currentView();
      if (!view) return;
      const selectedNode = payload.tableMap[state.selectedNodeId];
      const selectedEdge = view.edges.find((edge) => edge.id === state.selectedEdgeId);

      if (selectedNode) {
        inspector.innerHTML = renderNodeSidebar(selectedNode);
        inspector.classList.add("open");
        bindInspectorClose();
        return;
      }

      if (selectedEdge) {
        inspector.innerHTML = renderEdgeSidebar(view, selectedEdge);
        inspector.classList.add("open");
        bindInspectorClose();
        return;
      }

      inspector.innerHTML = "";
      inspector.classList.remove("open");
    }

    function createGroup(group) {
      const element = document.createElement("section");
      element.className = "group";
      const visibleNodes = group.order.filter((tableId) => {
        const table = payload.tableMap[tableId];
        return table && nodeMatches(table);
      });
      const height = ${groupPaddingTop} + ${groupPaddingBottom} + visibleNodes.length * ${nodeHeight} + Math.max(0, visibleNodes.length - 1) * ${rowGap};
      element.style.left = group.x + "px";
      element.style.top = group.y + "px";
      element.style.width = "${groupWidth}px";
      element.style.height = height + "px";
      element.style.background = group.color;
      element.innerHTML = \`<h2>\${group.label}</h2><p>\${group.description}</p>\`;
      return element;
    }

    function pathForEdge(source, target) {
      const startX = source.x + ${nodeWidth};
      const startY = source.y + ${Math.floor(nodeHeight / 2)};
      const endX = target.x;
      const endY = target.y + ${Math.floor(nodeHeight / 2)};
      const dx = endX - startX;
      const curve = Math.max(48, Math.min(120, Math.abs(dx) * 0.42));
      return \`M \${startX} \${startY} C \${startX + curve} \${startY}, \${endX - curve} \${endY}, \${endX} \${endY}\`;
    }

    function midpoint(source, target) {
      return {
        x: (source.x + ${nodeWidth} + target.x) / 2,
        y: (source.y + target.y) / 2 + ${Math.floor(nodeHeight / 4)},
      };
    }

    function render() {
      const view = currentView();
      if (!view) return;

      buttons.forEach((button) => {
        button.classList.toggle("active", button.dataset.view === state.viewId);
      });

      viewDescription.textContent = view.description;
      viewTitle.textContent = view.title;

      const visibleNodeIds = new Set(
        payload.tables.filter((table) => nodeMatches(table)).map((table) => table.id)
      );

      const visibleEdges = view.edges.filter((edge) => {
        if (!visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target)) return false;
        if (state.selectedNodeId) {
          return edge.source === state.selectedNodeId || edge.target === state.selectedNodeId;
        }
        if (state.selectedEdgeId) {
          return edge.id === state.selectedEdgeId;
        }
        return false;
      });
      edgeCount.textContent = String(visibleEdges.length);

      const connectedIds = state.selectedEdgeId ? connectedNodeIds(view, state.selectedEdgeId) : null;
      const hasNodeSelection = Boolean(state.selectedNodeId);

      const bounds = view.bounds;
      canvas.style.width = bounds.width + "px";
      canvas.style.height = bounds.height + "px";
      canvas.innerHTML = "";

      for (const group of view.groups) {
        canvas.appendChild(createGroup(group));
      }

      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "edges");
      svg.setAttribute("viewBox", \`0 0 \${bounds.width} \${bounds.height}\`);
      svg.setAttribute("width", String(bounds.width));
      svg.setAttribute("height", String(bounds.height));

      for (const edge of visibleEdges) {
        const source = view.layout[edge.source];
        const target = view.layout[edge.target];
        if (!source || !target) continue;
        const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
        group.setAttribute("class", "edge");
        if (state.selectedEdgeId === edge.id) {
          group.classList.add("selected");
        }
        if (hasNodeSelection && state.selectedNodeId !== edge.source && state.selectedNodeId !== edge.target) {
          group.classList.add("dimmed");
        }
        if (connectedIds && !connectedIds.has(edge.source) && !connectedIds.has(edge.target)) {
          group.classList.add("dimmed");
        }

        const path = pathForEdge(source, target);
        const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
        line.setAttribute("class", "edge-line");
        line.setAttribute("d", path);

        const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
        hit.setAttribute("class", "edge-hit");
        hit.setAttribute("d", path);
        hit.addEventListener("click", () => {
          state.selectedEdgeId = edge.id;
          state.selectedNodeId = null;
          render();
          renderInspector();
        });

        const labelPoint = midpoint(source, target);
        const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
        label.setAttribute("class", "edge-label");
        label.setAttribute("x", String(labelPoint.x));
        label.setAttribute("y", String(labelPoint.y));
        label.setAttribute("text-anchor", "middle");
        label.textContent = edge.label;

        group.appendChild(line);
        group.appendChild(hit);
        group.appendChild(label);
        svg.appendChild(group);
      }

      canvas.appendChild(svg);

      for (const table of payload.tables) {
        if (!visibleNodeIds.has(table.id)) continue;
        const position = view.layout[table.id];
        if (!position) continue;

        const node = document.createElement("article");
        node.className = "node";
        if (state.selectedNodeId === table.id) {
          node.classList.add("selected");
        }
        if (hasNodeSelection && state.selectedNodeId !== table.id) {
          node.classList.add("dimmed");
        }
        if (connectedIds && !connectedIds.has(table.id)) {
          node.classList.add("dimmed");
        }
        node.style.left = position.x + "px";
        node.style.top = position.y + "px";
        node.innerHTML = \`
          <small>\${table.updateMode || "mode n/a"}</small>
          <strong>\${table.id}</strong>
          <p>\${table.purpose}</p>
        \`;
        node.addEventListener("click", () => {
          state.selectedNodeId = table.id;
          state.selectedEdgeId = null;
          render();
          renderInspector();
        });
        canvas.appendChild(node);
      }
    }

    buttons.forEach((button) => {
      button.addEventListener("click", () => {
        state.viewId = button.dataset.view;
        state.selectedNodeId = null;
        state.selectedEdgeId = null;
        render();
        renderInspector();
      });
    });

    searchInput.addEventListener("input", (event) => {
      state.query = event.target.value;
      state.selectedNodeId = null;
      state.selectedEdgeId = null;
      render();
      renderInspector();
    });

    window.addEventListener("hashchange", () => {
      state.selectedNodeId = new URLSearchParams(window.location.hash.slice(1)).get("table");
      state.selectedEdgeId = null;
      render();
      renderInspector();
    });

    render();
    renderInspector();
  </script>
</body>
</html>`;
}

async function main(): Promise<void> {
	const tables = await readTableDocs();
	const strictLayout = buildLayout(strictGroups);
	const businessLayout = buildLayout(businessGroups);
	const operationsLayout = buildLayout(operationsGroups);

	const strictView: GraphView = {
		id: "strict",
		title: "Strict data graph",
		subtitle: "Foreign-key and table-structure view",
		description:
			"Use this view to understand the database the way the backend does: which tables own references to which other tables, and how tenant scope, people, assets, schedules, and execution records are tied together.",
		groups: strictGroups,
		layout: strictLayout,
		edges: buildStrictEdges(tables),
	};

	const businessView: GraphView = {
		id: "business",
		title: "Business flow graph",
		subtitle: "Population logic and purpose view",
		description:
			"Use this view to understand when data appears, which workflow or system populates it, and why the business cares about that table or connection in practice.",
		groups: businessGroups,
		layout: businessLayout,
		edges: buildBusinessEdges(),
	};

	const operationsView: GraphView = {
		id: "operations",
		title: "Plan / run / observe",
		subtitle: "Focused operational loop",
		description:
			"Use this view to follow the operating loop directly: planned work enters execution, execution creates losses and time segments, and telemetry signals confirm or challenge what happened on the floor.",
		groups: operationsGroups,
		layout: operationsLayout,
		edges: buildOperationsEdges(),
	};

	const views = [strictView, businessView, operationsView].map((view) => ({
		...view,
		bounds: graphBounds(view.groups),
	}));

	await mkdir(path.dirname(outputPath), { recursive: true });
	await writeFile(outputPath, buildHtml(tables, views), "utf8");
	console.log(`Generated ${path.relative(rootDir, outputPath)}`);
}

await main();
