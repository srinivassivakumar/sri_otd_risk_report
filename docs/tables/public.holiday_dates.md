# public.holiday_dates

## Purpose
- **What it represents:** One-off holiday dates (e.g., Christmas, Diwali, Independence Day) within a holiday calendar. Each holiday date is a specific non-working day.
- **Primary users/consumers:** HR teams, production schedulers, shift planners, and the frontend for calendar configuration and availability planning.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/holiday-calendar.ts`

## Grain
One row per holiday date per calendar.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `calendarId` → `holiday_calendars.id` (no delete constraint specified)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Holiday dates are created with calendar configuration and updated annually (e.g., adding holidays for new year).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the holiday date |
| name | varchar(255) | No | | Holiday name (e.g., "Christmas Day", "Republic Day", "Diwali") |
| date | date | No | | Date of the holiday |
| calendar_id | integer | No | | Foreign key to holiday_calendars table |
| created_at | timestamp with timezone | No | now() | Timestamp when the holiday was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the holiday was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields cannot be null
  - Unique combination of `calendar_id` and `date`
- Indexes:
  - `holiday_date_unique` composite unique index on `(calendar_id, date)`

## Common queries
```sql
-- Get all holidays for a calendar
SELECT * FROM holiday_dates
WHERE calendar_id = 1
ORDER BY date;
```

```sql
-- Get upcoming holidays
SELECT * FROM holiday_dates
WHERE calendar_id = 1 AND date >= '2024-02-16'
ORDER BY date
LIMIT 10;
```

```sql
-- Check if a specific date is a holiday
SELECT EXISTS(
  SELECT 1 FROM holiday_dates hd
  JOIN holiday_calendars hc ON hd.calendar_id = hc.id
  WHERE hc.id = 1
    AND hc.deleted_at IS NULL
    AND hc.effective_from <= '2024-02-16'
    AND hc.effective_to >= '2024-02-16'
    AND hd.date = '2024-02-16'
) as is_holiday;
```

```sql
-- Get holidays for a date range
SELECT
  hd.name,
  hd.date,
  EXTRACT(DOW FROM hd.date) as day_of_week
FROM holiday_dates hd
JOIN holiday_calendars hc ON hd.calendar_id = hc.id
WHERE hc.organization_id = 1
  AND hc.deleted_at IS NULL
  AND hd.date BETWEEN '2024-12-01' AND '2024-12-31'
ORDER BY hd.date;
```

```sql
-- Get calendar with holiday summary
SELECT
  hc.id,
  hc.name,
  COUNT(hd.id) as holiday_count,
  MIN(hd.date) as first_holiday,
  MAX(hd.date) as last_holiday
FROM holiday_calendars hc
LEFT JOIN holiday_dates hd ON hc.id = hd.calendar_id
WHERE hc.organization_id = 1 AND hc.deleted_at IS NULL
GROUP BY hc.id, hc.name;
```

## Known pitfalls / gotchas
- The unique constraint on `(calendar_id, date)` ensures each date can be specified only once per calendar. Attempting to add the same date twice will fail.
- When checking if a date is a holiday, you must also check if the calendar is effective for that date using `effective_from` and `effective_to`.
- Consider the calendar's `timezone` field when determining if a specific date falls on a holiday.
- Holiday dates do not cascade when a calendar is deleted (no cascade specified). This may require manual cleanup or cascade rules should be verified.
- The `name` field is for display purposes only. Use the `date` field for all calculations and comparisons.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
