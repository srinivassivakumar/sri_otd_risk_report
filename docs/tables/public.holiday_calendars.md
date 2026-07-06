# public.holiday_calendars

## Purpose
- **What it represents:** Work calendar definitions for an organization that specify working and non-working days. Each calendar can have weekly off rules and specific holiday dates.
- **Primary users/consumers:** HR teams, production schedulers, shift planners, and the frontend for calendar configuration and availability planning.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/holiday-calendar.ts`

## Grain
One row per calendar definition within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (no delete constraint specified)
- **Outgoing relationships:**
  - `holidayCalendars` → `weeklyOffRules` (one-to-many)
  - `holidayCalendars` → `holidayDates` (one-to-many)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Calendars are created during organization setup and updated occasionally (e.g., new year calendars, adding holidays).
- **Expected freshness:** TBD
- **Retention:** TBD (soft delete via `deleted_at`)

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the calendar |
| name | varchar(255) | No | | Calendar name (unique per organization, e.g., "2024 Calendar", "Production Calendar") |
| timezone | varchar(64) | No | | Timezone for the calendar (e.g., 'Asia/Kolkata', 'America/New_York') |
| effective_from | date | No | | Start date when this calendar becomes effective |
| effective_to | date | No | | End date when this calendar is no longer effective |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| deleted_at | timestamp | Yes | | Soft delete flag (null if active, timestamp if deleted) |
| created_at | timestamp with timezone | No | now() | Timestamp when the calendar was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the calendar was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `deleted_at` cannot be null
  - Unique combination of `organization_id` and `name`
- Indexes:
  - `name_unique` composite unique index on `(organization_id, name)`

## Common queries
```sql
-- Get all active calendars for an organization (excluding soft-deleted)
SELECT * FROM holiday_calendars
WHERE organization_id = 1 AND deleted_at IS NULL
ORDER BY effective_from DESC;
```

```sql
-- Get effective calendar for a specific date
SELECT * FROM holiday_calendars
WHERE organization_id = 1
  AND effective_from <= '2024-02-16'
  AND effective_to >= '2024-02-16'
  AND deleted_at IS NULL;
```

```sql
-- Get calendar with weekly offs and holidays
SELECT
  hc.id,
  hc.name,
  hc.timezone,
  wo.weekday as weekly_off_day,
  COUNT(hd.id) as holiday_count
FROM holiday_calendars hc
LEFT JOIN weekly_off_rules wo ON hc.id = wo.calendar_id
LEFT JOIN holiday_dates hd ON hc.id = hd.calendar_id
WHERE hc.organization_id = 1 AND hc.deleted_at IS NULL
GROUP BY hc.id, hc.name, hc.timezone, wo.weekday
ORDER BY hc.name;
```

## Known pitfalls / gotchas
- This table uses soft delete pattern. Instead of physically deleting records, set `deleted_at` to a timestamp. Query using `deleted_at IS NULL` to exclude soft-deleted records.
- Calendars can overlap in date ranges. The application should determine which calendar is effective for a given date (most recent or specific logic).
- The `timezone` field is critical for accurate date calculations. Always consider timezone when working with dates in this table.
- `effective_from` and `effective_to` define the validity period of the calendar. Outside this range, another calendar should be effective.
- Calendar deletion is soft-delete only (no cascade specified). Weekly off rules and holiday dates may need separate cleanup or cascade rules should be verified.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
