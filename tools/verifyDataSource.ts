import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import type { DatabaseSnapshot } from "../db/client.js";
import { getDb, withReadOnlySnapshot } from "../db/client.js";
import { env } from "../env.js";

const REQUIRED_SCHEMA = [
	["scheduled_operations", "estimated_cycle_time_minutes", "integer"],
	["scheduled_operations", "planned_finish_date", "timestamp with time zone"],
	["production_runs", "quantity_produced", "integer"],
	["production_runs", "scheduled_operation_id", "integer"],
	["production_time_logs", "duration_minutes", "integer"],
	["part_events", "cycle_time", "double precision"],
	["part_events", "sample_time", "timestamp with time zone"],
	["part_events", "scheduled_operation_id", "integer"],
	["part_events", "production_run_id", "integer"],
	["part_events", "classification", "USER-DEFINED"],
	["downtime_events", "production_run_id", "integer"],
	["downtime_events", "source", "USER-DEFINED"],
] as const;

export interface DataSourceVerification extends DatabaseSnapshot {
	configuredHost: string;
	organizationId: number;
	organizationName: string;
	organizationSlug: string;
	organizationTimezone: string;
	schemaContractVersion: "otd-live-v2";
	schemaChecks: Array<{
		table: string;
		column: string;
		expectedType: string;
		actualType: string | null;
		matches: boolean;
	}>;
	verified: boolean;
	issues: string[];
}

interface VerifyOptions {
	expectedDatabase?: string;
	expectedUser?: string;
	expectedOrganizationSlug?: string;
	expectedOrganizationName?: string;
	throwOnFailure?: boolean;
}

async function verifyInsideSnapshot(
	organizationId: number,
	snapshot: DatabaseSnapshot,
	options: VerifyOptions,
): Promise<DataSourceVerification> {
	const sql = getDb();
	const [organization] = await sql`
		SELECT id, name, slug
		FROM organizations
		WHERE id = ${organizationId}
	`;
	const [calendar] = await sql`
		SELECT timezone
		FROM holiday_calendars
		WHERE organization_id = ${organizationId}
			AND deleted_at IS NULL
		ORDER BY effective_to DESC, effective_from DESC
		LIMIT 1
	`;
	const schemaRows = (await sql`
		SELECT table_name, column_name, data_type
		FROM information_schema.columns
		WHERE table_schema = 'public'
			AND (table_name, column_name) IN (
				('scheduled_operations', 'estimated_cycle_time_minutes'),
				('scheduled_operations', 'planned_finish_date'),
				('production_runs', 'quantity_produced'),
				('production_runs', 'scheduled_operation_id'),
				('production_time_logs', 'duration_minutes'),
				('part_events', 'cycle_time'),
				('part_events', 'sample_time'),
				('part_events', 'scheduled_operation_id'),
				('part_events', 'production_run_id'),
				('part_events', 'classification'),
				('downtime_events', 'production_run_id'),
				('downtime_events', 'source')
			)
	`) as unknown as Array<{ table_name: string; column_name: string; data_type: string }>;
	const actualTypes = new Map(
		schemaRows.map((row) => [`${row.table_name}.${row.column_name}`, row.data_type]),
	);
	const schemaChecks = REQUIRED_SCHEMA.map(([table, column, expectedType]) => {
		const actualType = actualTypes.get(`${table}.${column}`) ?? null;
		return { table, column, expectedType, actualType, matches: actualType === expectedType };
	});
	const expectedDatabase = options.expectedDatabase ?? env.PGDATABASE;
	const expectedUser = options.expectedUser ?? env.PGUSER;
	const expectedSlug =
		options.expectedOrganizationSlug ?? (organizationId === 3 ? "cyient" : undefined);
	const expectedName =
		options.expectedOrganizationName ?? (organizationId === 3 ? "Cyient DLM Limited" : undefined);
	const issues = [
		...(snapshot.database !== expectedDatabase
			? [`database is ${snapshot.database}, expected ${expectedDatabase}`]
			: []),
		...(snapshot.user !== expectedUser
			? [`database user is ${snapshot.user}, expected ${expectedUser}`]
			: []),
		...(!snapshot.readOnly ? ["database transaction is not read only"] : []),
		...(snapshot.isolationLevel !== "repeatable read"
			? [`transaction isolation is ${snapshot.isolationLevel}, expected repeatable read`]
			: []),
		...(!organization ? [`organization ${organizationId} does not exist`] : []),
		...(expectedSlug && organization?.slug !== expectedSlug
			? [`organization slug is ${organization?.slug ?? "missing"}, expected ${expectedSlug}`]
			: []),
		...(expectedName && organization?.name !== expectedName
			? [`organization name is ${organization?.name ?? "missing"}, expected ${expectedName}`]
			: []),
		...(organizationId === 3 && calendar?.timezone !== "Asia/Kolkata"
			? [
					`organization calendar timezone is ${calendar?.timezone ?? "missing"}, expected Asia/Kolkata`,
				]
			: []),
		...schemaChecks
			.filter((check) => !check.matches)
			.map(
				(check) =>
					`${check.table}.${check.column} is ${check.actualType ?? "missing"}, expected ${check.expectedType}`,
			),
	];
	const result: DataSourceVerification = {
		...snapshot,
		configuredHost: env.PGHOST,
		organizationId,
		organizationName: String(organization?.name ?? ""),
		organizationSlug: String(organization?.slug ?? ""),
		organizationTimezone: String(calendar?.timezone ?? snapshot.timezone),
		schemaContractVersion: "otd-live-v2",
		schemaChecks,
		verified: issues.length === 0,
		issues,
	};
	if (options.throwOnFailure !== false && !result.verified) {
		throw new Error(`Live data-source verification failed: ${issues.join("; ")}`);
	}
	return result;
}

export async function verifyLiveDataSource(
	organizationId: number,
	options: VerifyOptions = {},
): Promise<DataSourceVerification> {
	return withReadOnlySnapshot((snapshot) =>
		verifyInsideSnapshot(organizationId, snapshot, options),
	);
}

export const verifyDataSource = defineTool({
	name: "verifyDataSource",
	description:
		"Verifies the live database, read-only repeatable-read transaction, organization identity, server time, and required schema contract without exposing credentials.",
	input: v.object({
		organizationId: v.pipe(v.number(), v.integer(), v.minValue(1)),
		expectedOrganizationSlug: v.optional(v.string()),
		expectedOrganizationName: v.optional(v.string()),
	}),
	output: v.any(),
	async run({ input }) {
		return verifyLiveDataSource(input.organizationId, {
			expectedOrganizationSlug: input.expectedOrganizationSlug,
			expectedOrganizationName: input.expectedOrganizationName,
		});
	},
});
