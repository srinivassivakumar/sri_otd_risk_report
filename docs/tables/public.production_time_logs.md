# public.production_time_logs

## Purpose
- **What it represents:** Granular time tracking for production sessions within a production run. Each time log tracks a session of setup, production, or rework with start/end times, spindle time, and quantities produced.
- **Primary users/consumers:** Machine operators, production supervisors, shop floor managers, and the frontend for detailed production tracking and performance analytics.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/production-time-logs.ts`

## Grain
One row per production session within a production run.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `productionRunId` → `production_runs.id` (cascade delete)
  - `organizationId` → `organizations.id` (cascade delete)
  - `operatorId` → `users.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains production tracking data and CNC power/cutting time metrics. No personal data beyond operator ID.

## Freshness & SLAs
- **Update mode:** real-time
- **Schedule:** Time logs are created when operators start a production session and updated continuously (start, pause, complete).
- **Expected freshness:** Near real-time
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for time log |
| production_run_id | integer | No | | Foreign key to production_runs table |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| operator_id | text | No | | Foreign key to users table (UUID) |
| start_time | timestamp with timezone | No | | Timestamp when the session started |
| end_time | timestamp with timezone | Yes | | Timestamp when the session ended (null if still active) |
| event_type | enum | No | 'production' | Event type: 'setup', 'production', 'rework' |
| status | enum | No | 'active' | Status: 'active', 'paused', 'completed' |
| duration_minutes | integer | No | 0 | Total duration of the session in minutes |
| total_downtime_minutes | integer | No | 0 | Expected downtime during the session |
| actual_downtime_minutes | integer | No | 0 | Unexpected downtime during the session |
| spindle_time_minutes | integer | No | 0 | Time the machine spindle was actively running |
| quantity_in_session | integer | No | 0 | Number of units completed in this session |
| starting_unit_number | integer | Yes | | First unit number in this session |
| ending_unit_number | integer | Yes | | Last unit number in this session |
| cnc_power_on_start_seconds | double precision | Yes | | CNC power-on counter value at session start (from machine controller) |
| cnc_cutting_start_seconds | double precision | Yes | | CNC cutting counter value at session start (from machine controller) |
| cnc_power_on_end_seconds | double precision | Yes | | CNC power-on counter value at session end (from machine controller) |
| cnc_cutting_end_seconds | double precision | Yes | | CNC cutting counter value at session end (from machine controller) |
| created_at | timestamp with timezone | No | now() | Timestamp when the time log was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the time log was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `end_time`, `starting_unit_number`, `ending_unit_number`, and CNC counters cannot be null
  - Only one `active` time log per production run
- Indexes:
  - `idx_production_time_logs` composite index on `(production_run_id, organization_id)`
  - `idx_production_time_logs_production_run_id` on `production_run_id`
  - `idx_production_time_logs_start_time` on `start_time`
  - `idx_unique_active_production_time_log` partial unique index on `(production_run_id, organization_id)` where `status = 'active'`

## Common queries
```sql
-- Get active time log for a production run
SELECT * FROM production_time_logs
WHERE production_run_id = 100 AND status = 'active';
```

```sql
-- Get all time logs for a production run
SELECT
  ptl.id,
  ptl.event_type,
  ptl.status,
  ptl.start_time,
  ptl.end_time,
  ptl.duration_minutes,
  ptl.spindle_time_minutes,
  ptl.quantity_in_session,
  u.name as operator_name
FROM production_time_logs ptl
JOIN users u ON ptl.operator_id = u.id
WHERE ptl.organization_id = 1 AND ptl.production_run_id = 100
ORDER BY ptl.start_time;
```

```sql
-- Get production summary by event type
SELECT
  ptl.event_type,
  COUNT(*) as session_count,
  SUM(ptl.duration_minutes) as total_duration,
  SUM(ptl.quantity_in_session) as total_quantity,
  SUM(ptl.spindle_time_minutes) as total_spindle_time
FROM production_time_logs ptl
WHERE ptl.organization_id = 1 AND ptl.production_run_id = 100
GROUP BY ptl.event_type;
```

```sql
-- Get time logs with CNC counter analysis
SELECT
  ptl.id,
  ptl.event_type,
  ptl.start_time,
  ptl.end_time,
  ptl.spindle_time_minutes,
  (ptl.cnc_power_on_end_seconds - ptl.cnc_power_on_start_seconds) / 60 as calculated_power_on_minutes,
  (ptl.cnc_cutting_end_seconds - ptl.cnc_cutting_start_seconds) / 60 as calculated_cutting_minutes
FROM production_time_logs ptl
WHERE ptl.organization_id = 1 AND ptl.production_run_id = 100;
```

## Known pitfalls / gotchas
- The partial unique index `idx_unique_active_production_time_log` ensures only one `active` time log per production run. Attempting to create a second active log will fail.
- `event_type` determines the purpose: `setup` (machine preparation), `production` (normal production), `rework` (correcting defects).
- `status` transitions: `active` → `paused` → `completed`. A log must be paused before being completed.
- `end_time` is null while the log is active or paused. It's set when the log is completed.
- `spindle_time_minutes` should be less than or equal to `duration_minutes`. If spindle time exceeds duration, there may be a data issue.
- `starting_unit_number` and `ending_unit_number` are set when a session is completed and represent the unit count range for that session.
- CNC counter fields (`cnc_power_on_start_seconds`, etc.) are absolute values from the machine controller. The difference between start and end values gives actual machine run time.
- Time log deletion cascades to nothing (it's a leaf table). Production run deletion cascades to time logs.
- The CNC counter values are in seconds. Divide by 60 to get minutes.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
