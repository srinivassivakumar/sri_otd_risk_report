# public.weekly_off_rules

## Purpose
- **What it represents:** Recurring weekly off definitions (e.g., Sundays, Saturdays) for a holiday calendar. Each rule specifies which day of the week is a non-working day.
- **Primary users/consumers:** HR teams, production schedulers, shift planners, and the frontend for calendar configuration and availability planning.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/holiday-calendar.ts`

## Grain
One row per weekly off rule per calendar.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `calendarId` → `holiday_calendars.id` (no delete constraint specified)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Weekly off rules are created with calendar configuration and updated occasionally (e.g., changing weekly off day).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the weekly off rule |
| weekday | integer | No | | Day of the week (0 = Sunday, 6 = Saturday) |
| calendar_id | integer | No | | Foreign key to holiday_calendars table |
| created_at | timestamp with timezone | No | now() | Timestamp when the rule was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the rule was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All columns cannot be null
  - Unique combination of `calendar_id` and `weekday`
- Indexes:
  - `weekly_off_unique` composite unique index on `(calendar_id, weekday)`

## Common queries
```sql
-- Get all weekly offs for a calendar
SELECT
  id,
  weekday,
  CASE
    WHEN weekday = 0 THEN 'Sunday'
    WHEN weekday = 1 THEN 'Monday'
    WHEN weekday = 2 THEN 'Tuesday'
    WHEN weekday = 3 THEN 'Wednesday'
    WHEN weekday = 4 THEN 'Thursday'
    WHEN weekday = 5 THEN 'Friday'
    WHEN weekday = 6 THEN 'Saturday'
  END as day_name
FROM weekly_off_rules
WHERE calendar_id = 1
ORDER BY weekday;
```

```sql
-- Check if a specific date is a weekly off
SELECT EXISTS(
  SELECT 1 FROM weekly_off_rules wo
  JOIN holiday_calendars hc ON wo.calendar_id = hc.id
  WHERE hc.id = 1
    AND hc.deleted_at IS NULL
    AND hc.effective_from <= '2024-02-16'
    AND hc.effective_to >= '2024-02-16'
    AND wo.weekday = EXTRACT(DOW FROM '2024-02-16'::date)
) as is_weekly_off;
```

```sql
-- Get calendars with their weekly off days
SELECT
  hc.id,
  hc.name,
  array_agg(wo.weekday ORDER BY wo.weekday) as weekly_off_days
FROM holiday_calendars hc
LEFT JOIN weekly_off_rules wo ON hc.id = wo.calendar_id
WHERE hc.organization_id = 1 AND hc.deleted_at IS NULL
GROUP BY hc.id, hc.name;
```

## Known pitfalls / gotchas
- `weekday` uses PostgreSQL's `EXTRACT(DOW FROM date)` function which returns 0 for Sunday, 1 for Monday, ..., 6 for Saturday. This is consistent with ISO standards but differs from some systems that start with Monday.
- The unique constraint on `(calendar_id, weekday)` ensures each day of the week can be specified only once per calendar.
- When checking if a date is a weekly off, you must also check if the calendar is effective for that date using `effective_from` and `effective_to`.
- Consider the calendar's `timezone` field when determining the weekday for a given timestamp.
- Weekly off rules do not cascade when a calendar is deleted (no cascade specified). This may require manual cleanup or cascade rules should be verified.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
