# public.shifts

## Purpose
- **What it represents:** Work shift definitions for the factory (e.g., "Morning Shift", "Night Shift", "General Shift"). Shifts define when work is scheduled and how long each shift lasts.
- **Primary users/consumers:** Production schedulers, shift managers, time-tracking systems, and the frontend for shift scheduling and reporting.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/shifts.ts`

## Grain
One row per shift definition within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `shifts` → `shiftBreaks` (one-to-many)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Shift definitions are created during factory setup and updated rarely (e.g., changing shift timings, adding new shifts).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the shift |
| name | text | No | | Display name of the shift (unique per organization) |
| start_local | time | No | | Time of day the shift begins (local timezone) |
| duration_minutes | integer | No | | Length of the shift in minutes |
| is_active | boolean | No | true | Whether the shift is currently active |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the shift record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the shift record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `name`, `start_local`, `duration_minutes`, `is_active`, `organization_id` cannot be null
  - `name` must be unique within an organization
- Indexes:
  - `idx_shifts_organization_id` on `organization_id` for organization-scoped queries
  - `idx_organization_name` composite unique index on `(organization_id, name)`

## Common queries
```sql
-- Get all shifts for an organization
SELECT * FROM shifts WHERE organization_id = 1 ORDER BY start_local;
```

```sql
-- Get active shifts
SELECT * FROM shifts
WHERE organization_id = 1 AND is_active = true
ORDER BY start_local;
```

```sql
-- Get shift with breaks
SELECT
  s.id,
  s.name,
  s.start_local,
  s.duration_minutes,
  sb.break_name,
  sb.start_minutes_from_shift_start,
  sb.duration_minutes
FROM shifts s
LEFT JOIN shift_breaks sb ON s.id = sb.shift_id
WHERE s.organization_id = 1
ORDER BY s.start_local, sb.break_order;
```

```sql
-- Calculate shift end time
SELECT
  id,
  name,
  start_local,
  (start_local + (duration_minutes || ' minutes')::interval) as end_local
FROM shifts
WHERE organization_id = 1;
```

## Known pitfalls / gotchas
- Shift names must be unique within an organization. When renaming, check for conflicts with existing shift names.
- `start_local` is a time field without date, representing the start time for any day. The actual date is determined by the production run or schedule.
- `duration_minutes` is the total length of the shift, excluding breaks. Breaks are defined in the `shift_breaks` table.
- Setting `is_active = false` does not delete the shift but prevents it from being used for scheduling. This is useful for temporary shift suspensions.
- Shift deletion cascades to shift breaks. When a shift is deleted, all its break definitions are also deleted.
- Shift timing changes affect scheduled operations and production runs. Consider the impact before modifying shift definitions.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
