import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

export interface UnavailabilityRecord {
	startTime: string;
	endTime: string;
	reason: string | null;
}

export type SqlClient = (
	values: TemplateStringsArray,
	...params: unknown[]
) => Promise<Array<Record<string, unknown>>>;

function dbDateStr(value: unknown): string {
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	return String(value);
}

export async function queryUpcomingUnavailability(
	client: SqlClient,
	organizationId: number,
	machineId: number,
	windowEnd: string,
): Promise<UnavailabilityRecord[]> {
	const rows = await client`
		SELECT unavailable_date, reason
		FROM machine_unavailabilities
		WHERE organization_id = ${organizationId}
			AND machine_id = ${machineId}
			AND unavailable_date >= CURRENT_DATE
			AND unavailable_date <= ${windowEnd}::date
		ORDER BY unavailable_date ASC
	`;

	return rows.map((row) => ({
		startTime: `${dbDateStr(row.unavailable_date)}T00:00:00.000Z`,
		endTime: `${dbDateStr(row.unavailable_date)}T23:59:59.999Z`,
		reason: (row.reason as string | null) ?? null,
	}));
}

export const getUpcomingUnavailability = defineTool({
	name: "getUpcomingUnavailability",
	description:
		"Returns upcoming machine downtime/unavailability records for a given machine and organization. Each record represents a full-day unavailability with start and end timestamps derived from unavailable_date.",
	input: v.object({
		organizationId: v.number(),
		machineId: v.number(),
		windowEnd: v.string(),
	}),
	output: v.object({
		records: v.array(
			v.object({
				startTime: v.string(),
				endTime: v.string(),
				reason: v.nullable(v.string()),
			}),
		),
	}),
	async run({ input }) {
		const records = await queryUpcomingUnavailability(
			getDb() as SqlClient,
			input.organizationId,
			input.machineId,
			input.windowEnd,
		);
		return { records };
	},
});
