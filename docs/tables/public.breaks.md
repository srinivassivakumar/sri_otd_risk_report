# public.breaks

## Purpose
- **What it represents:** Organization-wide break time definitions (lunch breaks, tea breaks, etc.). These are global break schedules that can be referenced across shifts and production runs.
- **Primary users/consumers:** Production schedulers, shift managers, time-tracking systems, and the frontend for global break configuration and reporting.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/breaks.ts`

## Grain
One row per break definition within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational scheduling data. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Break definitions are created during organization setup and updated occasionally (e.g., changing break timings, adding new break types).
- **Expected freshness:** TBD
- **Retention:** TBD (soft delete via `deleted_at`)

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the break |
| name | text | No | | Break name (e.g., "Lunch Break", "Tea Break", "Morning Break") |
| start_time | time | No | | Time of day when the break starts |
| duration_minutes | integer | No | | Length of the break in minutes |
| end_time | time | No | | Time of day when the break ends |
| is_active | boolean | No | true | Whether the break is currently active |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| deleted_at | timestamp | Yes | | Soft delete flag (null if active, timestamp if deleted) |
| created_at | timestamp with timezone | No | now() | Timestamp when the break was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the break was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `deleted_at` cannot be null
  - Unique combination of `name`, `start_time`, `organization_id`
- Indexes:
  - `idx_breaks_organization_id` on `organization_id` for organization-scoped queries
  - `breaks_name_start_org_unique` composite unique index on `(name, start_time, organization_id)`

## Common queries
```sql
-- Get all active breaks for an organization (excluding soft-deleted)
SELECT * FROM breaks
WHERE organization_id = 1 AND deleted_at IS NULL AND is_active = true
ORDER BY start_time;
```

```sql
-- Get breaks including soft-deleted ones
SELECT * FROM breaks
WHERE organization_id = 1
ORDER BY start_time;
```

```sql
-- Get active breaks (non-deleted)
SELECT * FROM breaks
WHERE organization_id = 1 AND is_active = true AND deleted_at IS NULL
ORDER BY start_time;
```

```sql
-- Get break by name and start time
SELECT * FROM breaks
WHERE organization_id = 1 AND name = 'Lunch Break' AND start_time = '12:00:00';
```

## Known pitfalls / gotchas
- This table uses soft delete pattern. Instead of physically deleting records, set `deleted_at` to a timestamp. Query using `deleted_at IS NULL` to exclude soft-deleted records.
- The unique constraint on `(name, start_time, organization_id)` ensures each break name/start time combination is unique within an organization.
- `start_time`, `duration_minutes`, and `end_time` should be consistent. If `start_time` is 12:00:00 and `duration_minutes` is 60, then `end_time` should be 13:00:00.
- Setting `is_active = false` does not delete the break but prevents it from being used in calculations. This is useful for temporary suspension.
- Organization deletion cascades to breaks. When an organization is deleted, all its breaks are also deleted.
- Soft-deleted records (`deleted_at IS NOT NULL`) remain in the database for audit purposes. Consider periodically archiving or permanently deleting old soft-deleted records.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
