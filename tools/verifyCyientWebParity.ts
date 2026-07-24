import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb, withReadOnlySnapshot } from "../db/client.js";

interface WebOperation {
	id?: number | string;
	scheduledOperationId?: number | string;
	scheduled_operation_id?: number | string;
	workOrderRef?: string;
	work_order_ref?: string;
	targetQuantity?: number | string;
	target_quantity?: number | string;
	quantityProduced?: number | string;
	quantity_produced?: number | string;
	machineName?: string;
	machine_name?: string;
	assignedMachineName?: string;
	assignedMachineId?: number | string;
	assigned_machine_id?: number | string;
	cycleTime?: number | string;
	cycle_time?: number | string;
	observedCycleTime?: number | string;
	cycleTimeSeconds?: number | string;
	cycle_time_seconds?: number | string;
	cycleTimeMinutes?: number | string;
	cycle_time_minutes?: number | string;
	plannedStartDate?: string;
	planned_start_date?: string;
	plannedFinishDate?: string;
	planned_finish_date?: string;
	status?: string;
}

interface WebCycleDetail {
	machineName?: string;
	workOrderRef?: string | null;
	partNumber?: string | null;
	operationNumber?: number | string | null;
	cycleTime?: number | string;
	classification?: string;
}

function cookieHeader(response: Response): string {
	const headersWithCookies = response.headers as Headers & { getSetCookie?: () => string[] };
	const values = headersWithCookies.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
	return values
		.flatMap((value) => value.split(/,(?=[^;,]+=)/u))
		.map((value) => value.split(";", 1)[0]?.trim())
		.filter(Boolean)
		.join("; ");
}

function operationRecord(payload: unknown): WebOperation | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
	const object = payload as Record<string, unknown>;
	for (const key of ["scheduledOperation", "operation", "data"]) {
		const value = object[key];
		if (value && typeof value === "object" && !Array.isArray(value)) {
			return value as WebOperation;
		}
	}
	return object as WebOperation;
}

function iso(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function numeric(value: unknown): number | null {
	if (value === null || value === undefined || value === "") return null;
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}

function webCycleSeconds(operation: WebOperation): number | null {
	const seconds = numeric(operation.cycleTimeSeconds ?? operation.cycle_time_seconds);
	if (seconds !== null) return seconds;
	const minutes = numeric(operation.cycleTimeMinutes ?? operation.cycle_time_minutes);
	return minutes === null ? null : minutes * 60;
}

function cycleDetails(payload: unknown): WebCycleDetail[] {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
	const details = (payload as Record<string, unknown>).details;
	return Array.isArray(details) ? (details as WebCycleDetail[]) : [];
}

function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = values.toSorted((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	const upper = sorted[middle];
	if (upper === undefined) return null;
	if (sorted.length % 2 === 1) return upper;
	return ((sorted[middle - 1] ?? upper) + upper) / 2;
}

export async function verifyCyientWebParityValues(input: {
	organizationId: number;
	scheduledOperationIds: number[];
	webBaseUrl?: string;
	authBaseUrl?: string;
}) {
	if (input.scheduledOperationIds.length === 0) {
		throw new Error("At least one scheduled operation ID is required for parity verification.");
	}
	const username = process.env.CYIENT_WEB_USERNAME?.trim();
	const password = process.env.CYIENT_WEB_PASSWORD?.trim();
	if (!username || !password) {
		throw new Error(
			"CYIENT_WEB_USERNAME and CYIENT_WEB_PASSWORD are required at runtime for web parity verification.",
		);
	}
	const webBaseUrl = (input.webBaseUrl ?? "https://cyient.mexotech.app").replace(/\/+$/u, "");
	const authBaseUrl = (input.authBaseUrl ?? "https://auth.mexotech.app").replace(/\/+$/u, "");
	const signInResponse = await fetch(`${authBaseUrl}/api/auth/sign-in/username`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ username, password }),
		redirect: "manual",
	});
	if (!signInResponse.ok) {
		throw new Error(`Cyient web authentication failed with HTTP ${signInResponse.status}.`);
	}
	const cookies = cookieHeader(signInResponse);
	if (!cookies) throw new Error("Cyient authentication did not return a usable session cookie.");
	const selectedIds = new Set(input.scheduledOperationIds);
	const webEntries: Array<readonly [number, WebOperation] | null> = await Promise.all(
		input.scheduledOperationIds.map(
			async (scheduledOperationId): Promise<readonly [number, WebOperation] | null> => {
				const [response, summaryResponse] = await Promise.all([
					fetch(`${webBaseUrl}/api/scheduled-operations/${scheduledOperationId}`, {
						headers: { cookie: cookies, accept: "application/json" },
					}),
					fetch(`${webBaseUrl}/api/production-runs/summary/${scheduledOperationId}`, {
						headers: { cookie: cookies, accept: "application/json" },
					}),
				]);
				if (response.status === 404) return null;
				if (!response.ok) {
					throw new Error(
						`Cyient scheduled-operation ${scheduledOperationId} API failed with HTTP ${response.status}.`,
					);
				}
				const operation = operationRecord(await response.json());
				const summary =
					summaryResponse.ok && summaryResponse.status !== 204
						? operationRecord(await summaryResponse.json())
						: null;
				return operation
					? ([
							scheduledOperationId,
							{
								...operation,
								quantityProduced:
									summary?.quantityProduced ??
									summary?.quantity_produced ??
									operation.quantityProduced ??
									operation.quantity_produced,
							} satisfies WebOperation,
						] as const)
					: null;
			},
		),
	);
	const selectedWeb = new Map(
		webEntries.filter(
			(entry): entry is readonly [number, WebOperation] =>
				entry !== null && selectedIds.has(entry[0]),
		),
	);
	const databaseRows = await withReadOnlySnapshot(() => {
		const sql = getDb();
		return sql`
			SELECT
			so.id,
			so.work_order_ref,
			so.part_no,
			so.operation_number,
			so.target_quantity,
			so.planned_start_date,
			so.planned_finish_date,
			so.status,
			so.assigned_machine_id,
			m.name AS machine_name,
			COALESCE(progress.quantity_produced, 0)::int AS quantity_produced,
			cycles.median_cycle_time_seconds,
			cycles.latest_cycle_date,
			transaction_timestamp() AS snapshot_time
			FROM scheduled_operations so
			LEFT JOIN machines m
			ON m.id = so.assigned_machine_id
			AND m.organization_id = so.organization_id
		LEFT JOIN LATERAL (
			SELECT SUM(pr.quantity_produced)::int AS quantity_produced
			FROM production_runs pr
			WHERE pr.organization_id = so.organization_id
				AND pr.scheduled_operation_id = so.id
		) progress ON true
		LEFT JOIN LATERAL (
			SELECT
				percentile_cont(0.5) WITHIN GROUP (ORDER BY recent.cycle_time)
					AS median_cycle_time_seconds,
				MAX(recent.latest_cycle_date) AS latest_cycle_date
			FROM (
				SELECT
					pe.cycle_time,
					(pe.sample_time AT TIME ZONE 'Asia/Kolkata')::date AS local_cycle_date,
					MAX((pe.sample_time AT TIME ZONE 'Asia/Kolkata')::date) OVER ()
						AS latest_cycle_date
				FROM part_events pe
				WHERE pe.scheduled_operation_id = so.id
					AND pe.classification = 'STANDARD'
					AND pe.cycle_time > 0
			) recent
			WHERE recent.local_cycle_date = recent.latest_cycle_date
		) cycles ON true
			WHERE so.organization_id = ${input.organizationId}
				AND so.id IN ${sql(input.scheduledOperationIds)}
			ORDER BY so.id
		`;
	});
	const webCycleByOperation = new Map<number, number | null>();
	await Promise.all(
		databaseRows.map(async (row) => {
			if (!row.latest_cycle_date) {
				webCycleByOperation.set(Number(row.id), null);
				return;
			}
			const latestCycleDate = new Date(String(row.latest_cycle_date));
			const query = new URLSearchParams({
				date: Number.isNaN(latestCycleDate.getTime())
					? String(row.latest_cycle_date).slice(0, 10)
					: latestCycleDate.toISOString().slice(0, 10),
				workOrderRefs: String(row.work_order_ref),
			});
			const response = await fetch(`${webBaseUrl}/api/reports/cycle-analysis?${query.toString()}`, {
				headers: { cookie: cookies, accept: "application/json" },
			});
			if (!response.ok) {
				throw new Error(
					`Cyient cycle-analysis API failed with HTTP ${response.status} for scheduled operation ${row.id}.`,
				);
			}
			const matchingCycles = cycleDetails(await response.json()).flatMap((detail) => {
				const matches =
					detail.workOrderRef === String(row.work_order_ref) &&
					detail.partNumber === String(row.part_no) &&
					Number(detail.operationNumber) === Number(row.operation_number) &&
					detail.machineName === String(row.machine_name) &&
					(detail.classification ?? "STANDARD") === "STANDARD";
				const value = numeric(detail.cycleTime);
				return matches && value !== null ? [value] : [];
			});
			webCycleByOperation.set(Number(row.id), median(matchingCycles));
		}),
	);
	const comparisons = databaseRows.map((row) => {
		const web = selectedWeb.get(Number(row.id));
		const fields = {
			workOrderRef: {
				database: String(row.work_order_ref),
				web: web ? String(web.workOrderRef ?? web.work_order_ref ?? "") : null,
			},
			targetQuantity: {
				database: Number(row.target_quantity),
				web: web ? Number(web.targetQuantity ?? web.target_quantity) : null,
			},
			quantityProduced: {
				database: Number(row.quantity_produced),
				web: web ? numeric(web.quantityProduced ?? web.quantity_produced) : null,
			},
			assignedMachineId: {
				database: row.assigned_machine_id === null ? null : Number(row.assigned_machine_id),
				web: web ? numeric(web.assignedMachineId ?? web.assigned_machine_id) : null,
			},
			latestDayMedianCycleTimeSeconds: {
				database:
					row.median_cycle_time_seconds === null ? null : Number(row.median_cycle_time_seconds),
				web: webCycleByOperation.get(Number(row.id)) ?? (web ? webCycleSeconds(web) : null),
			},
			plannedStartDate: {
				database: new Date(row.planned_start_date).toISOString(),
				web: web ? iso(web.plannedStartDate ?? web.planned_start_date) : null,
			},
			plannedFinishDate: {
				database: new Date(row.planned_finish_date).toISOString(),
				web: web ? iso(web.plannedFinishDate ?? web.planned_finish_date) : null,
			},
			status: {
				database: String(row.status),
				web: web ? String(web.status ?? "") : null,
			},
		};
		const mismatches = Object.entries(fields)
			.filter(([, values]) => values.database !== values.web)
			.map(([field]) => field);
		return {
			scheduledOperationId: Number(row.id),
			webRecordFound: Boolean(web),
			fields,
			matches: Boolean(web) && mismatches.length === 0,
			mismatches,
		};
	});
	return {
		webBaseUrl,
		organizationId: input.organizationId,
		snapshotTime: databaseRows[0]?.snapshot_time
			? new Date(String(databaseRows[0].snapshot_time)).toISOString()
			: null,
		comparisons,
		allMatch:
			comparisons.length === input.scheduledOperationIds.length &&
			comparisons.every((comparison) => comparison.matches),
	};
}

export const verifyCyientWebParity = defineTool({
	name: "verifyCyientWebParity",
	description:
		"Authenticates with runtime-only Cyient web credentials and compares selected scheduled-operation values with the live database. It never returns or persists credentials or cookies.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		scheduledOperationIds: v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
		webBaseUrl: v.optional(v.string()),
		authBaseUrl: v.optional(v.string()),
	}),
	output: v.any(),
	async run({ input }) {
		return verifyCyientWebParityValues(input);
	},
});
