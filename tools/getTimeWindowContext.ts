import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";
import { dateStr, overlapMinutes, roundToTwoDecimals, toIso } from "./evidenceUtils.js";

function parseLocalTime(date: Date, timeLocal: string): Date {
	const [h, m, s] = timeLocal.split(":").map(Number);
	const out = new Date(date);
	out.setHours(h ?? 0, m ?? 0, s ?? 0, 0);
	return out;
}

export const getTimeWindowContext = defineTool({
	name: "getTimeWindowContext",
	description:
		"Returns shift, break, holiday, weekly-off, and machine-unavailability context for a time window. It computes factual overlap minutes so the LLM can decide whether long run duration is explained by calendar or availability context.",
	input: v.object({
		organizationId: v.number(),
		startTime: v.string(),
		endTime: v.string(),
		machineId: v.optional(v.number()),
	}),
	output: v.object({
		window: v.object({
			startTime: v.string(),
			endTime: v.string(),
			durationMinutes: v.number(),
		}),
		shifts: v.array(
			v.object({
				shiftId: v.number(),
				name: v.string(),
				startTime: v.string(),
				endTime: v.string(),
				overlapMinutes: v.number(),
			}),
		),
		breaks: v.array(
			v.object({
				breakId: v.number(),
				shiftId: v.number(),
				name: v.string(),
				startTime: v.string(),
				endTime: v.string(),
				overlapMinutes: v.number(),
			}),
		),
		holidays: v.array(v.object({ calendarId: v.number(), name: v.string(), date: v.string() })),
		weeklyOffs: v.array(
			v.object({ calendarId: v.number(), weekday: v.number(), date: v.string() }),
		),
		machineUnavailabilities: v.array(
			v.object({
				machineId: v.number(),
				date: v.string(),
				reason: v.nullable(v.string()),
			}),
		),
		facts: v.object({
			shiftOverlapMinutes: v.number(),
			breakOverlapMinutes: v.number(),
			holidayCount: v.number(),
			weeklyOffCount: v.number(),
			machineUnavailabilityCount: v.number(),
		}),
	}),
	async run({ input }) {
		const db = getDb();
		const windowStart = new Date(input.startTime);
		const windowEnd = new Date(input.endTime);

		if (windowStart >= windowEnd) {
			return {
				window: { startTime: input.startTime, endTime: input.endTime, durationMinutes: 0 },
				shifts: [],
				breaks: [],
				holidays: [],
				weeklyOffs: [],
				machineUnavailabilities: [],
				facts: {
					shiftOverlapMinutes: 0,
					breakOverlapMinutes: 0,
					holidayCount: 0,
					weeklyOffCount: 0,
					machineUnavailabilityCount: 0,
				},
			};
		}

		const [shiftRows, breakRows, calendarRows, unavailabilityRows] = await Promise.all([
			db`
				SELECT id, name, start_local, duration_minutes
				FROM shifts
				WHERE organization_id = ${input.organizationId}
					AND is_active = true
				ORDER BY start_local, id
			`,
			db`
				SELECT id, break_name, shift_id, start_minutes_from_shift_start, duration_minutes
				FROM shift_breaks
				WHERE organization_id = ${input.organizationId}
				ORDER BY shift_id, break_order, id
			`,
			db`
				SELECT id, name, effective_from, effective_to
				FROM holiday_calendars
				WHERE organization_id = ${input.organizationId}
					AND deleted_at IS NULL
					AND effective_from <= ${dateStr(windowEnd)}
					AND effective_to >= ${dateStr(windowStart)}
			`,
			input.machineId === undefined
				? Promise.resolve([])
				: db`
					SELECT machine_id, unavailable_date, reason
					FROM machine_unavailabilities
					WHERE organization_id = ${input.organizationId}
						AND machine_id = ${input.machineId}
						AND unavailable_date >= ${dateStr(windowStart)}
						AND unavailable_date <= ${dateStr(windowEnd)}
					ORDER BY unavailable_date
				`,
		]);

		const calendarIds = calendarRows.map((row: any) => row.id);
		const [holidayRows, weeklyOffRows] = calendarIds.length
			? await Promise.all([
					db`
						SELECT calendar_id, name, date
						FROM holiday_dates
						WHERE calendar_id IN ${db(calendarIds)}
							AND date >= ${dateStr(windowStart)}
							AND date <= ${dateStr(windowEnd)}
						ORDER BY date, calendar_id
					`,
					db`
						SELECT calendar_id, weekday
						FROM weekly_off_rules
						WHERE calendar_id IN ${db(calendarIds)}
						ORDER BY calendar_id, weekday
					`,
				])
			: [[], []];

		const shifts = [];
		const breaks = [];
		const cursor = new Date(windowStart);
		cursor.setHours(0, 0, 0, 0);

		while (cursor <= windowEnd) {
			for (const shift of shiftRows) {
				const shiftStart = parseLocalTime(cursor, String(shift.start_local));
				const shiftEnd = new Date(shiftStart.getTime() + shift.duration_minutes * 60000);
				const shiftOverlap = overlapMinutes(windowStart, windowEnd, shiftStart, shiftEnd);
				if (shiftOverlap <= 0) continue;

				shifts.push({
					shiftId: shift.id,
					name: shift.name,
					startTime: toIso(shiftStart) ?? "",
					endTime: toIso(shiftEnd) ?? "",
					overlapMinutes: shiftOverlap,
				});

				for (const br of breakRows.filter((row: any) => row.shift_id === shift.id)) {
					const breakStart = new Date(
						shiftStart.getTime() + br.start_minutes_from_shift_start * 60000,
					);
					const breakEnd = new Date(breakStart.getTime() + br.duration_minutes * 60000);
					const breakOverlap = overlapMinutes(windowStart, windowEnd, breakStart, breakEnd);
					if (breakOverlap <= 0) continue;

					breaks.push({
						breakId: br.id,
						shiftId: br.shift_id,
						name: br.break_name,
						startTime: toIso(breakStart) ?? "",
						endTime: toIso(breakEnd) ?? "",
						overlapMinutes: breakOverlap,
					});
				}
			}
			cursor.setDate(cursor.getDate() + 1);
		}

		const weeklyOffs = [];
		const weeklyCursor = new Date(windowStart);
		weeklyCursor.setHours(0, 0, 0, 0);
		while (weeklyCursor <= windowEnd) {
			for (const row of weeklyOffRows) {
				if (weeklyCursor.getDay() === row.weekday) {
					weeklyOffs.push({
						calendarId: row.calendar_id,
						weekday: row.weekday,
						date: dateStr(weeklyCursor),
					});
				}
			}
			weeklyCursor.setDate(weeklyCursor.getDate() + 1);
		}

		return {
			window: {
				startTime: input.startTime,
				endTime: input.endTime,
				durationMinutes: roundToTwoDecimals((windowEnd.getTime() - windowStart.getTime()) / 60000),
			},
			shifts,
			breaks,
			holidays: holidayRows.map((row: any) => ({
				calendarId: row.calendar_id,
				name: row.name,
				date: row.date instanceof Date ? dateStr(row.date) : row.date,
			})),
			weeklyOffs,
			machineUnavailabilities: unavailabilityRows.map((row: any) => ({
				machineId: row.machine_id,
				date:
					row.unavailable_date instanceof Date
						? dateStr(row.unavailable_date)
						: row.unavailable_date,
				reason: row.reason,
			})),
			facts: {
				shiftOverlapMinutes: roundToTwoDecimals(
					shifts.reduce((sum, row) => sum + row.overlapMinutes, 0),
				),
				breakOverlapMinutes: roundToTwoDecimals(
					breaks.reduce((sum, row) => sum + row.overlapMinutes, 0),
				),
				holidayCount: holidayRows.length,
				weeklyOffCount: weeklyOffs.length,
				machineUnavailabilityCount: unavailabilityRows.length,
			},
		};
	},
});
