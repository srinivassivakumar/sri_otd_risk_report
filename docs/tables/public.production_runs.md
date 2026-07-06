# public.production_runs

## Purpose
- **What it represents:** Active production jobs executing a scheduled operation. Each production run tracks when an operator starts working on a specific operation, including actual start/end times, quantities produced, and downtime.
- **Primary users/consumers:** Machine operators, production supervisors, shop floor managers, and the frontend for production tracking and monitoring.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/production-runs.ts`

## Grain
One row per production execution of a scheduled operation.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `scheduledOperationId` → `scheduled_operations.id` (cascade delete)
  - `operatorId` → `users.id` (cascade delete)
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `productionRuns` → `productionTimeLogs` (one-to-many)
  - `productionRuns` → `downtimeEvents` (one-to-many)

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains production data and operator information. No personal data beyond operator ID.

## Freshness & SLAs
- **Update mode:** real-time
- **Schedule:** Production runs are created when operators start work and updated continuously during production (start, pause, complete).
- **Expected freshness:** Near real-time
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the production run |
| scheduled_operation_id | integer | No | | Foreign key to scheduled_operations table |
| actual_start_time | timestamp with timezone | No | | Timestamp when production actually started |
| actual_end_time | timestamp with timezone | Yes | | Timestamp when production ended (null if still active) |
| quantity_produced | integer | No | 0 | Number of units completed |
| status | enum | No | 'active' | Status: 'active', 'paused', 'completed' |
| operator_id | text | No | | Foreign key to users table (UUID) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| total_downtime_minutes | integer | No | 0 | Expected downtime (breaks, planned stops) |
| actual_downtime_minutes | integer | No | 0 | Unexpected downtime experienced |
| created_at | timestamp with timezone | No | now() | Timestamp when the production run was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the production run was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `actual_end_time` cannot be null
  - Only one `active` production run per scheduled operation
- Indexes:
  - `idx_production_runs_organization_id` on `organization_id` for organization-scoped queries
  - `idx_production_runs_scheduled_operation_id` on `scheduled_operation_id`
  - `idx_unique_active_production_run` partial unique index on `(scheduled_operation_id, organization_id)` where `status = 'active'`

## Common queries
```sql
-- Get active production runs for an organization
SELECT
  pr.id,
  pr.actual_start_time,
  pr.quantity_produced,
  so.work_order_ref,
  so.part_no,
  so.operation_name,
  m.name as machine_name,
  u.name as operator_name
FROM production_runs pr
JOIN scheduled_operations so ON pr.scheduled_operation_id = so.id
LEFT JOIN machines m ON so.assigned_machine_id = m.id
JOIN users u ON pr.operator_id = u.id
WHERE pr.organization_id = 1 AND pr.status = 'active'
ORDER BY pr.actual_start_time DESC;
```

```sql
-- Get production runs for a work order
SELECT
  pr.id,
  pr.status,
  pr.actual_start_time,
  pr.actual_end_time,
  pr.quantity_produced,
  so.operation_number,
  so.operation_name
FROM production_runs pr
JOIN scheduled_operations so ON pr.scheduled_operation_id = so.id
WHERE pr.organization_id = 1 AND so.work_order_ref = 'WO-2024-001'
ORDER BY so.operation_number, pr.actual_start_time;
```

```sql
-- Get production runs with downtime summary
SELECT
  pr.id,
  pr.status,
  pr.quantity_produced,
  pr.actual_downtime_minutes,
  COUNT(de.id) as downtime_event_count,
  SUM(EXTRACT(EPOCH FROM (de.end_time - de.start_time)) / 60) as total_recorded_downtime_minutes
FROM production_runs pr
LEFT JOIN downtime_events de ON pr.id = de.production_run_id
WHERE pr.organization_id = 1
GROUP BY pr.id
ORDER BY pr.actual_start_time DESC;
```

```sql
-- Check if an operation has an active production run
SELECT * FROM production_runs
WHERE scheduled_operation_id = 100 AND status = 'active';
```

## Known pitfalls / gotchas
- The partial unique index `idx_unique_active_production_run` ensures only one `active` production run per scheduled operation. Attempting to create a second active run will fail.
- `status` transitions: `active` → `paused` → `completed`. A run must be paused before being completed.
- `actual_end_time` is null while the run is active or paused. It's set when the run is completed.
- `total_downtime_minutes` includes planned downtime (breaks, scheduled stops). `actual_downtime_minutes` includes unexpected downtime (breakdowns, issues).
- Production run deletion cascades to production time logs and downtime events. This is intentional to maintain data integrity.
- Scheduled operation deletion cascades to production runs. When a scheduled operation is deleted, all its production runs are also deleted.
- Operator deletion cascades to production runs. When an operator is deleted, all their production runs are also deleted. This may require reassigning operators before deletion.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
