import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getDb } from "../db/client.js";

interface ShiftRow {
	id: number;
	name: string;
	start_local: string;
	duration_minutes: number;
}

interface BreakRow {
	shift_id: number;
	start_minutes_from_shift_start: number;
	duration_minutes: number;
}

interface CalendarRow {
	id: number;
	name: string;
	timezone: string;
	effective_from: string | Date;
	effective_to: string | Date;
}

interface WeekdayRow {
	calendar_id: number;
	weekday: number;
}

interface HolidayRow {
	calendar_id: number;
	date: string | Date;
}

interface UnavailabilityRow {
	unavailable_date: string | Date;
}

interface GlobalBreakRow {
	id: number;
	name: string;
	start_time: string;
	duration_minutes: number;
}

interface TimeInterval {
	start: Date;
	end: Date;
}

export interface CapacityCalendarEvidence {
	timezone: string;
	calendarIds: number[];
	shiftIds: number[];
	shiftBreakCount: number;
	globalBreakCount: number;
	weeklyOffDatesExcluded: string[];
	holidayDatesExcluded: string[];
	machineUnavailableDatesExcluded: string[];
	sourceTables: string[];
	dataQualityIssues: string[];
	validationStatus?: "valid" | "suspect" | "invalid";
	confidence?: "high" | "moderate" | "low";
	snapshotTime?: string;
}

export function minutesBetween(a: Date, b: Date): number {
	return (b.getTime() - a.getTime()) / 60000;
}

export function overlapMinutes(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): number {
	const start = new Date(Math.max(aStart.getTime(), bStart.getTime()));
	const end = new Date(Math.min(aEnd.getTime(), bEnd.getTime()));
	return Math.max(0, (end.getTime() - start.getTime()) / 60000);
}

function dateStr(d: Date): string {
	return d.toISOString().slice(0, 10);
}

function dbDateStr(value: string | Date): string {
	if (value instanceof Date) {
		return dateStr(value);
	}
	return value;
}

function localDateStr(value: Date, timezone: string): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	})
		.format(value)
		.replaceAll("/", "-");
}

function addLocalDays(date: string, amount: number): string {
	const [year, month, day] = date.split("-").map(Number);
	const value = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + amount));
	return dateStr(value);
}

function localWeekday(date: string): number {
	return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function timezoneOffsetMilliseconds(value: Date, timezone: string): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hourCycle: "h23",
	}).formatToParts(value);
	const part = (type: Intl.DateTimeFormatPartTypes): number =>
		Number(parts.find((item) => item.type === type)?.value ?? 0);
	const representedAsUtc = Date.UTC(
		part("year"),
		part("month") - 1,
		part("day"),
		part("hour"),
		part("minute"),
		part("second"),
	);
	return representedAsUtc - value.getTime();
}

export function zonedLocalDateTime(date: string, timeLocal: string, timezone: string): Date {
	const [year, month, day] = date.split("-").map(Number);
	const [hour, minute, second] = timeLocal.split(":").map(Number);
	const localAsUtc = Date.UTC(
		year ?? 0,
		(month ?? 1) - 1,
		day ?? 1,
		hour ?? 0,
		minute ?? 0,
		second ?? 0,
	);
	let candidate = new Date(localAsUtc);
	for (let iteration = 0; iteration < 2; iteration += 1) {
		candidate = new Date(localAsUtc - timezoneOffsetMilliseconds(candidate, timezone));
	}
	return candidate;
}

function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
	const sorted = intervals
		.filter((interval) => interval.start < interval.end)
		.sort((a, b) => a.start.getTime() - b.start.getTime());
	const merged: TimeInterval[] = [];
	for (const interval of sorted) {
		const previous = merged.at(-1);
		if (!previous || interval.start > previous.end) {
			merged.push({ start: new Date(interval.start), end: new Date(interval.end) });
		} else if (interval.end > previous.end) {
			previous.end = new Date(interval.end);
		}
	}
	return merged;
}

export function computeWorkingMinutesForLocalDay(
	localDate: string,
	timezone: string,
	windowStart: Date,
	windowEnd: Date,
	shifts: ShiftRow[],
	breaksByShift: Map<number, BreakRow[]>,
	globalBreaks: GlobalBreakRow[],
): number {
	const workingIntervals: TimeInterval[] = [];
	const breakIntervals: TimeInterval[] = [];

	for (const shift of shifts) {
		const shiftStart = zonedLocalDateTime(localDate, shift.start_local, timezone);
		const shiftEnd = new Date(shiftStart.getTime() + shift.duration_minutes * 60_000);
		workingIntervals.push({
			start: new Date(Math.max(shiftStart.getTime(), windowStart.getTime())),
			end: new Date(Math.min(shiftEnd.getTime(), windowEnd.getTime())),
		});
		for (const shiftBreak of breaksByShift.get(shift.id) ?? []) {
			const breakStart = new Date(
				shiftStart.getTime() + shiftBreak.start_minutes_from_shift_start * 60_000,
			);
			breakIntervals.push({
				start: breakStart,
				end: new Date(breakStart.getTime() + shiftBreak.duration_minutes * 60_000),
			});
		}
	}

	for (const globalBreak of globalBreaks) {
		const breakStart = zonedLocalDateTime(localDate, globalBreak.start_time, timezone);
		breakIntervals.push({
			start: breakStart,
			end: new Date(breakStart.getTime() + globalBreak.duration_minutes * 60_000),
		});
	}

	const mergedWorking = mergeIntervals(workingIntervals);
	const mergedBreaks = mergeIntervals(breakIntervals);
	return mergedWorking.reduce((total, working) => {
		const workingMinutes = minutesBetween(working.start, working.end);
		const breakMinutes = mergedBreaks.reduce(
			(sum, currentBreak) =>
				sum + overlapMinutes(working.start, working.end, currentBreak.start, currentBreak.end),
			0,
		);
		return total + Math.max(0, workingMinutes - breakMinutes);
	}, 0);
}

function parseLocalTime(date: Date, timeLocal: string): Date {
	const [h, m, s] = timeLocal.split(":").map(Number);
	const out = new Date(date);
	out.setHours(h ?? 0, m ?? 0, s ?? 0, 0);
	return out;
}

export function computeShiftMinutesForDay(
	date: Date,
	windowStart: Date,
	windowEnd: Date,
	shifts: ShiftRow[],
	breaksByShift: Map<number, BreakRow[]>,
): number {
	let total = 0;

	for (const shift of shifts) {
		const shiftStart = parseLocalTime(date, shift.start_local);
		const shiftEnd = new Date(shiftStart.getTime() + shift.duration_minutes * 60 * 1000);

		const effectiveStart = new Date(Math.max(shiftStart.getTime(), windowStart.getTime()));
		const effectiveEnd = new Date(Math.min(shiftEnd.getTime(), windowEnd.getTime()));

		if (effectiveStart >= effectiveEnd) continue;

		let windowedShiftMinutes = (effectiveEnd.getTime() - effectiveStart.getTime()) / 60000;

		const breaks = breaksByShift.get(shift.id) ?? [];
		for (const b of breaks) {
			const breakStart = new Date(
				shiftStart.getTime() + b.start_minutes_from_shift_start * 60 * 1000,
			);
			const breakEnd = new Date(breakStart.getTime() + b.duration_minutes * 60 * 1000);

			windowedShiftMinutes -= overlapMinutes(effectiveStart, effectiveEnd, breakStart, breakEnd);
		}

		total += Math.max(0, windowedShiftMinutes);
	}

	return total;
}

export const getRemainingCapacity = defineTool({
	name: "getRemainingCapacity",
	description:
		"Computes the actual working hours available on a machine between two timestamps. Takes into account shifts, breaks, holidays, weekly offs, and machine unavailability with prorated partial overlaps.",
	input: v.object({
		organizationId: v.number(),
		machineId: v.number(),
		fromTime: v.string(),
		toTime: v.string(),
	}),
	output: v.object({
		remainingAvailableHours: v.number(),
		calendarEvidence: v.any(),
	}),
	async run({ input }) {
		const sql = getDb();
		const { organizationId, machineId, fromTime, toTime } = input;

		const windowStart = new Date(fromTime);
		const windowEnd = new Date(toTime);

		if (windowStart >= windowEnd) {
			return {
				remainingAvailableHours: 0,
				calendarEvidence: {
					timezone: "UTC",
					calendarIds: [],
					shiftIds: [],
					shiftBreakCount: 0,
					globalBreakCount: 0,
					weeklyOffDatesExcluded: [],
					holidayDatesExcluded: [],
					machineUnavailableDatesExcluded: [],
					sourceTables: [],
					dataQualityIssues: [
						"planned capacity window has closed; no production time remains before the deadline",
					],
					validationStatus: "valid",
					confidence: "high",
				} satisfies CapacityCalendarEvidence,
			};
		}

		const shifts = (await sql`
      SELECT id, name, start_local, duration_minutes
      FROM shifts
      WHERE organization_id = ${organizationId} AND is_active = true
      ORDER BY start_local
    `) as unknown as ShiftRow[];

		const breakRows = shifts.length
			? ((await sql`
        SELECT shift_id, start_minutes_from_shift_start, duration_minutes
        FROM shift_breaks
        WHERE organization_id = ${organizationId}
      `) as unknown as BreakRow[])
			: [];
		const globalBreaks = (await sql`
			SELECT id, name, start_time, duration_minutes
			FROM breaks
			WHERE organization_id = ${organizationId}
				AND is_active = true
				AND deleted_at IS NULL
			ORDER BY start_time
		`) as unknown as GlobalBreakRow[];

		const breaksByShift = new Map<number, BreakRow[]>();
		for (const b of breakRows) {
			const list = breaksByShift.get(b.shift_id) ?? [];
			list.push(b);
			breaksByShift.set(b.shift_id, list);
		}

		const calendars = (await sql`
      SELECT id, name, timezone, effective_from, effective_to FROM holiday_calendars
      WHERE organization_id = ${organizationId}
        AND deleted_at IS NULL
        AND effective_from <= ${dateStr(windowEnd)}
        AND effective_to >= ${dateStr(windowStart)}
			ORDER BY effective_from DESC
    `) as unknown as CalendarRow[];
		const calendarIds = calendars.map((calendar) => calendar.id);
		const rules =
			calendarIds.length === 0
				? []
				: ((await sql`
						SELECT calendar_id, weekday
						FROM weekly_off_rules
						WHERE calendar_id IN ${sql(calendarIds)}
					`) as unknown as WeekdayRow[]);
		const holidayRows =
			calendarIds.length === 0
				? []
				: ((await sql`
						SELECT calendar_id, date
						FROM holiday_dates
						WHERE calendar_id IN ${sql(calendarIds)}
					`) as unknown as HolidayRow[]);
		const rulesByCalendar = new Map<number, Set<number>>();
		for (const rule of rules) {
			const weekdays = rulesByCalendar.get(rule.calendar_id) ?? new Set<number>();
			weekdays.add(rule.weekday);
			rulesByCalendar.set(rule.calendar_id, weekdays);
		}
		const holidaysByCalendar = new Map<number, Set<string>>();
		for (const holiday of holidayRows) {
			const dates = holidaysByCalendar.get(holiday.calendar_id) ?? new Set<string>();
			dates.add(dbDateStr(holiday.date));
			holidaysByCalendar.set(holiday.calendar_id, dates);
		}

		const unavailabilityDates = new Set<string>();
		const rawRows = (await sql`
      SELECT unavailable_date FROM machine_unavailabilities
      WHERE organization_id = ${organizationId}
        AND machine_id = ${machineId}
        AND unavailable_date >= ${dateStr(windowStart)}
        AND unavailable_date <= ${dateStr(windowEnd)}
    `) as unknown as UnavailabilityRow[];

		for (const r of rawRows) {
			unavailabilityDates.add(dbDateStr(r.unavailable_date));
		}

		const timezone = calendars[0]?.timezone ?? "UTC";
		const dataQualityIssues = [
			...(shifts.length === 0 ? ["no active shifts are configured"] : []),
			...(breakRows.length === 0 && globalBreaks.length === 0
				? ["no active shift or organization break records are configured"]
				: []),
			...(calendars.length === 0
				? ["no effective holiday calendar; UTC and no weekly-off/holiday exclusions used"]
				: []),
			...(new Set(calendars.map((calendar) => calendar.timezone)).size > 1
				? ["effective calendars use different timezones; newest calendar timezone used"]
				: []),
			...(calendars.length > 0 && timezone !== "Asia/Kolkata"
				? [`effective calendar timezone is ${timezone}, expected Asia/Kolkata`]
				: []),
		];
		const weeklyOffDatesExcluded: string[] = [];
		const holidayDatesExcluded: string[] = [];
		const machineUnavailableDatesExcluded: string[] = [];
		const uncoveredCalendarDates: string[] = [];
		let totalMinutes = 0;
		let day = addLocalDays(localDateStr(windowStart, timezone), -1);
		const finalDay = localDateStr(windowEnd, timezone);

		while (day <= finalDay) {
			const calendar = calendars.find(
				(candidate) =>
					dbDateStr(candidate.effective_from) <= day && dbDateStr(candidate.effective_to) >= day,
			);
			const isWeeklyOff =
				calendar !== undefined &&
				(rulesByCalendar.get(calendar.id)?.has(localWeekday(day)) ?? false);
			const isHoliday =
				calendar !== undefined && (holidaysByCalendar.get(calendar.id)?.has(day) ?? false);
			const isUnavailable = unavailabilityDates.has(day);
			if (calendar === undefined) uncoveredCalendarDates.push(day);

			if (isWeeklyOff) weeklyOffDatesExcluded.push(day);
			if (isHoliday) holidayDatesExcluded.push(day);
			if (isUnavailable) machineUnavailableDatesExcluded.push(day);
			if (!isWeeklyOff && !isHoliday && !isUnavailable) {
				totalMinutes += computeWorkingMinutesForLocalDay(
					day,
					timezone,
					windowStart,
					windowEnd,
					shifts,
					breaksByShift,
					globalBreaks,
				);
			}
			day = addLocalDays(day, 1);
		}
		if (uncoveredCalendarDates.length > 0) {
			dataQualityIssues.push(
				`${new Set(uncoveredCalendarDates).size} local dates are not covered by an effective holiday calendar`,
			);
		}
		if (calendars.length > 0 && rules.length === 0) {
			dataQualityIssues.push("effective holiday calendar has no weekly-off rules");
		}

		const hours = Math.max(0, Math.round((totalMinutes / 60) * 100) / 100);
		const validationStatus =
			shifts.length === 0 || calendars.length === 0 || uncoveredCalendarDates.length > 0
				? "invalid"
				: dataQualityIssues.length > 0
					? "suspect"
					: "valid";
		const [snapshot] = await sql`SELECT transaction_timestamp() AS snapshot_time`;
		return {
			remainingAvailableHours: hours,
			calendarEvidence: {
				timezone,
				calendarIds,
				shiftIds: shifts.map((shift) => shift.id),
				shiftBreakCount: breakRows.length,
				globalBreakCount: globalBreaks.length,
				weeklyOffDatesExcluded: [...new Set(weeklyOffDatesExcluded)],
				holidayDatesExcluded: [...new Set(holidayDatesExcluded)],
				machineUnavailableDatesExcluded: [...new Set(machineUnavailableDatesExcluded)],
				sourceTables: [
					"shifts",
					"shift_breaks",
					"breaks",
					"holiday_calendars",
					"weekly_off_rules",
					"holiday_dates",
					"machine_unavailabilities",
				],
				dataQualityIssues,
				validationStatus,
				confidence:
					validationStatus === "valid"
						? "high"
						: validationStatus === "suspect"
							? "moderate"
							: "low",
				snapshotTime: snapshot?.snapshot_time
					? new Date(String(snapshot.snapshot_time)).toISOString()
					: undefined,
			} satisfies CapacityCalendarEvidence,
		};
	},
});
