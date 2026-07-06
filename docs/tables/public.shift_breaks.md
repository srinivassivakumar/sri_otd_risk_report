# public.shift_breaks

## Purpose
- **What it represents:** Break times within a shift (lunch, tea breaks, etc.). Breaks are scheduled at specific offsets from the shift start time and have defined durations.
- **Primary users/consumers:** Production schedulers, shift managers, time-tracking systems, and the frontend for shift configuration and reporting.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/shifts.ts`

## Grain
One row per break definition within a shift.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `shiftId` → `shifts.id` (cascade delete)
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Break definitions are created with shift configuration and updated occasionally (e.g., changing break timings).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the break |
| break_name | text | No | | Display name of the break (e.g., "Lunch Break", "Tea Break") |
| start_minutes_from_shift_start | integer | No | | Minutes after shift start when the break begins |
| duration_minutes | integer | No | | Length of the break in minutes |
| is_mandatory | boolean | No | false | Whether the break is mandatory (cannot be skipped) |
| break_order | integer | No | | Sort order for multiple breaks within a shift |
| shift_id | integer | No | | Foreign key to shifts table |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the break record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the break record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All columns cannot be null
- Indexes:
  - `idx_shift_breaks_organization_id` on `organization_id` for organization-scoped queries

## Common queries
```sql
-- Get all breaks for a shift
SELECT * FROM shift_breaks
WHERE shift_id = 5 AND organization_id = 1
ORDER BY break_order;
```

```sql
-- Get breaks with shift information
SELECT
  sb.id,
  sb.break_name,
  sb.start_minutes_from_shift_start,
  sb.duration_minutes,
  sb.is_mandatory,
  s.name as shift_name
FROM shift_breaks sb
JOIN shifts s ON sb.shift_id = s.id
WHERE sb.organization_id = 1
ORDER BY s.name, sb.break_order;
```

```sql
-- Calculate break start and end times for a specific date
SELECT
  sb.break_name,
  sb.duration_minutes,
  sb.is_mandatory,
  s.start_local,
  (s.start_local + (sb.start_minutes_from_shift_start || ' minutes')::interval) as break_start,
  (s.start_local + ((sb.start_minutes_from_shift_start + sb.duration_minutes) || ' minutes')::interval) as break_end
FROM shift_breaks sb
JOIN shifts s ON sb.shift_id = s.id
WHERE sb.shift_id = 5 AND sb.organization_id = 1
ORDER BY sb.break_order;
```

```sql
-- Get mandatory breaks
SELECT * FROM shift_breaks
WHERE organization_id = 1 AND is_mandatory = true
ORDER BY shift_id, break_order;
```

## Known pitfalls / gotchas
- `start_minutes_from_shift_start` is relative to the shift start, not an absolute time. For example, if a shift starts at 8:00 AM and a break has `start_minutes_from_shift_start = 120`, the break starts at 10:00 AM.
- `break_order` determines the sequence of breaks within a shift. Ensure this is set correctly when creating multiple breaks.
- `is_mandatory = true` means the break cannot be skipped by operators. This affects production calculations and downtime accounting.
- Break deletion cascades when the parent shift is deleted. When a shift is deleted, all its breaks are also deleted.
- Break timing changes affect scheduled operations and production runs. Consider the impact before modifying break definitions.
- The total duration of breaks does not affect the `duration_minutes` field in the parent shift. Shift duration is the total time including breaks.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
