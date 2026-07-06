import { defineTool } from "@flue/runtime";
import * as v from "valibot";
import { getClient } from "../db/client.js";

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
}

interface WeekdayRow {
  weekday: number;
}

interface HolidayRow {
  date: string;
}

interface UnavailabilityRow {
  unavailable_date: string;
}

// ── Pure helpers (unit-testable without a database) ──

export function minutesBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / 60000;
}

export function overlapMinutes(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date
): number {
  const start = new Date(Math.max(aStart.getTime(), bStart.getTime()));
  const end = new Date(Math.min(aEnd.getTime(), bEnd.getTime()));
  return Math.max(0, (end.getTime() - start.getTime()) / 60000);
}

function dateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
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
  breaksByShift: Map<number, BreakRow[]>
): number {
  let total = 0;

  for (const shift of shifts) {
    const shiftStart = parseLocalTime(date, shift.start_local);
    const shiftEnd = new Date(
      shiftStart.getTime() + shift.duration_minutes * 60 * 1000
    );

    const effectiveStart = new Date(
      Math.max(shiftStart.getTime(), windowStart.getTime())
    );
    const effectiveEnd = new Date(
      Math.min(shiftEnd.getTime(), windowEnd.getTime())
    );

    if (effectiveStart >= effectiveEnd) continue;

    let windowedShiftMinutes =
      (effectiveEnd.getTime() - effectiveStart.getTime()) / 60000;

    const breaks = breaksByShift.get(shift.id) ?? [];
    for (const b of breaks) {
      const breakStart = new Date(
        shiftStart.getTime() + b.start_minutes_from_shift_start * 60 * 1000
      );
      const breakEnd = new Date(
        breakStart.getTime() + b.duration_minutes * 60 * 1000
      );

      windowedShiftMinutes -= overlapMinutes(
        effectiveStart,
        effectiveEnd,
        breakStart,
        breakEnd
      );
    }

    total += Math.max(0, windowedShiftMinutes);
  }

  return total;
}

// ── Tool ──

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
    availableHours: v.number(),
  }),
  async run({ input }) {
    const sql = getClient();
    const { organizationId, machineId, fromTime, toTime } = input;

    const windowStart = new Date(fromTime);
    const windowEnd = new Date(toTime);

    if (windowStart >= windowEnd) {
      return { availableHours: 0 };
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

    const breaksByShift = new Map<number, BreakRow[]>();
    for (const b of breakRows) {
      const list = breaksByShift.get(b.shift_id) ?? [];
      list.push(b);
      breaksByShift.set(b.shift_id, list);
    }

    const calendars = (await sql`
      SELECT id FROM holiday_calendars
      WHERE organization_id = ${organizationId}
        AND deleted_at IS NULL
        AND effective_from <= ${dateStr(windowEnd)}
        AND effective_to >= ${dateStr(windowStart)}
    `) as unknown as CalendarRow[];

    const weeklyOffDays = new Set<number>();

    for (const cal of calendars) {
      const rules = (await sql`
        SELECT weekday FROM weekly_off_rules WHERE calendar_id = ${cal.id}
      `) as unknown as WeekdayRow[];
      for (const r of rules) {
        weeklyOffDays.add(r.weekday);
      }
    }

    const holidays = new Set<string>();

    for (const cal of calendars) {
      const rows = (await sql`
        SELECT date FROM holiday_dates WHERE calendar_id = ${cal.id}
      `) as unknown as HolidayRow[];
      for (const r of rows) {
        holidays.add(r.date);
      }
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
      unavailabilityDates.add(r.unavailable_date);
    }

    let totalMinutes = 0;

    const cursor = new Date(windowStart);
    cursor.setHours(0, 0, 0, 0);

    while (cursor <= windowEnd) {
      const day = dateStr(cursor);
      const dow = cursor.getDay();

      const isNonWorking = weeklyOffDays.has(dow) || holidays.has(day);
      const isUnavailable = unavailabilityDates.has(day);

      if (!isNonWorking && !isUnavailable) {
        totalMinutes += computeShiftMinutesForDay(
          cursor,
          windowStart,
          windowEnd,
          shifts,
          breaksByShift
        );
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    const hours = Math.max(0, Math.round((totalMinutes / 60) * 100) / 100);
    return { availableHours: hours };
  },
});
