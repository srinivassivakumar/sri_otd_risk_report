# public.downtime_events

## Purpose
- **What it represents:** Records when machines stop and the reasons for downtime. Each downtime event tracks the start and end time, machine, operator (for manual reports), reason (optional), and description. Events can be manually reported by operators or auto-detected by the downtime detection service.
- **Primary users/consumers:** Machine operators (for reporting downtime), production supervisors (for analysis), maintenance teams (for issue tracking), the downtime detection service (for auto-detection), and the frontend for downtime monitoring and reporting.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/downtime-events.ts`

## Grain
One row per downtime occurrence (machine stoppage).

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `userId` → `users.id` (cascade delete, nullable - null for auto-detected events)
  - `organizationId` → `organizations.id` (cascade delete)
  - `machineId` → `machines.id` (cascade delete)
  - `reasonId` → `downtime_reasons.id` (restrict on delete)
  - `productionRunId` → `production_runs.id` (set null on delete)
- **Outgoing relationships:**
  - `downtime_events` → `users` (many-to-one)
  - `downtime_events` → `organizations` (many-to-one)
  - `downtime_events` → `machines` (many-to-one)
  - `downtime_events` → `downtime_reasons` (many-to-one)
  - `downtime_events` → `production_runs` (many-to-one)

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains production data and operator information. No personal data beyond operator ID.

## Freshness & SLAs
- **Update mode:** real-time
- **Schedule:** Downtime events are created when machines stop and updated continuously (start, end).
- **Expected freshness:** Near real-time
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for downtime event |
| user_id | text | Yes | | Foreign key to users table (UUID of operator reporting downtime, null for auto-detected events) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| machine_id | integer | No | | Foreign key to machines table |
| source | downtime_event_source enum | No | 'manual' | Event source: 'manual' (operator-reported) or 'auto' (detected by service) |
| reason_id | integer | Yes | | Foreign key to downtime_reasons table (optional categorization) |
| production_run_id | integer | Yes | | Foreign key to production_runs table (optional link to active run) |
| description | text | Yes | | Free-form notes about the downtime |
| start_time | timestamp with timezone | No | | Timestamp when the machine stopped |
| end_time | timestamp with timezone | Yes | | Timestamp when the machine restarted (null if still active) |
| created_at | timestamp with timezone | No | now() | Timestamp when the downtime event was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the downtime event was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `user_id`, `reason_id`, `production_run_id`, `description`, `end_time` cannot be null
- Indexes:
  - `machine_org_idx` composite index on `(machine_id, organization_id)`
  - `start_time_idx` on `start_time`
  - `idx_downtime_events_active` partial index on `organization_id` where `end_time IS NULL` (for fast lookup of ongoing downtime)
  - `idx_downtime_events_machine_time` composite index on `(machine_id, start_time)`
  - `idx_downtime_events_one_active_per_machine` partial UNIQUE index on `(machine_id, organization_id)` where `end_time IS NULL` (prevents duplicate active events)
  - `idx_downtime_events_machine_org_active` partial index on `(machine_id, organization_id)` where `end_time IS NULL` (optimized for active event queries)
  - `idx_downtime_events_org_time_range` composite index on `(organization_id, start_time)` (covers organization + time range queries for reporting)

## Common queries
```sql
-- Get active downtime events
SELECT
  de.id,
  de.start_time,
  de.description,
  m.name as machine_name,
  COALESCE(u.name, 'System') as operator_name,
  dr.reason as downtime_reason,
  dr.category,
  de.source
FROM downtime_events de
JOIN machines m ON de.machine_id = m.id
LEFT JOIN users u ON de.user_id = u.id
LEFT JOIN downtime_reasons dr ON de.reason_id = dr.id
WHERE de.end_time IS NULL
ORDER BY de.start_time;
```

```sql
-- Get downtime events for a machine on a specific date
SELECT
  de.id,
  de.start_time,
  de.end_time,
  EXTRACT(EPOCH FROM (de.end_time - de.start_time)) / 60 as duration_minutes,
  dr.reason,
  dr.category
FROM downtime_events de
LEFT JOIN downtime_reasons dr ON de.reason_id = dr.id
WHERE de.organization_id = 1
  AND de.machine_id = 10
  AND de.start_time::date = '2024-02-16'
ORDER BY de.start_time;
```

```sql
-- Get downtime summary by reason
SELECT
  dr.reason,
  dr.category,
  COUNT(*) as event_count,
  SUM(EXTRACT(EPOCH FROM (de.end_time - de.start_time)) / 60) as total_downtime_minutes,
  AVG(EXTRACT(EPOCH FROM (de.end_time - de.start_time)) / 60) as avg_downtime_minutes
FROM downtime_events de
JOIN downtime_reasons dr ON de.reason_id = dr.id
WHERE de.organization_id = 1 AND de.end_time IS NOT NULL
GROUP BY dr.reason, dr.category
ORDER BY total_downtime_minutes DESC;
```

```sql
-- Get downtime events linked to a production run
SELECT
  de.id,
  de.start_time,
  de.end_time,
  de.description,
  dr.reason,
  COALESCE(u.name, 'System') as operator_name,
  de.source
FROM downtime_events de
LEFT JOIN downtime_reasons dr ON de.reason_id = dr.id
LEFT JOIN users u ON de.user_id = u.id
WHERE de.production_run_id = 100
ORDER BY de.start_time;
```

## Known pitfalls / gotchas
- The partial index `idx_downtime_events_active` is optimized for quickly finding ongoing downtime (WHERE `end_time IS NULL`). This is critical for real-time monitoring dashboards.
- The partial unique index `idx_downtime_events_one_active_per_machine` prevents duplicate active downtime events for the same machine+organization. This is enforced at the database level.
- `user_id` is now nullable. Auto-detected events (source = 'auto') have `user_id = NULL`. Always use LEFT JOIN when joining with the users table.
- `source` column indicates whether an event was manually reported ('manual') or auto-detected ('auto'). Auto-detected events may not have a reason assigned initially.
- `reason_id` is optional. Downtime events can be created without a reason if the cause is unknown initially, and the reason can be assigned later.
- `production_run_id` is optional. Downtime can occur outside of a production run (e.g., setup time, maintenance).
- `end_time` is null while downtime is active. It's set when the machine restarts.
- User deletion cascades to downtime events. When a user is deleted, all their reported downtime events are also deleted. This may require reassigning before deletion.
- Machine deletion cascades to downtime events. When a machine is deleted, all its downtime events are also deleted. Consider archiving before deletion.
- Reason deletion is restricted (cannot delete a reason that has associated downtime events). Reassign events to another reason before deletion.
- When querying for operator names, use `COALESCE(u.name, 'System')` to handle auto-detected events where user is null.

## Change log
- 2026-06-14: Added `idx_downtime_events_org_time_range` index and documented outgoing relationships
- 2026-04-07: Added `source` column ('manual' | 'auto'), made `user_id` nullable, added partial unique index and performance index for active events
- 2026-02-16: Initial documentation created from Drizzle schema
