# public.scheduled_operations

## Purpose
- **What it represents:** ERP-imported work orders that need to be scheduled on machines. Each scheduled operation represents a manufacturing task with a target quantity, planned dates, and time estimates.
- **Primary users/consumers:** Production schedulers, ERP systems, machine operators, shop floor managers, and the frontend for work order management and scheduling.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/scheduled-operations.ts`

## Grain
One row per work order operation (one step within a work order).

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `assignedMachineId` → `machines.id` (cascade delete)
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `scheduledOperations` → `productionRuns` (one-to-many)

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains work order numbers and part numbers which may be proprietary business information. No personal data.

## Freshness & SLAs
- **Update mode:** automated + manual
- **Schedule:** Scheduled operations are imported from ERP systems on a regular schedule and updated manually as needed (e.g., priority changes, date adjustments).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the scheduled operation |
| work_order_ref | text | No | | ERP work order number |
| part_no | text | No | | Part number to manufacture |
| operation_name | text | No | | Description of the operation |
| operation_number | integer | No | | Sequential operation number within the work order |
| target_quantity | integer | No | | Number of units to produce |
| planned_start_date | timestamp with timezone | No | | Planned start date/time for the operation |
| planned_finish_date | timestamp with timezone | No | | Planned finish date/time for the operation |
| estimated_cycle_time_minutes | integer | No | | Estimated time to produce one unit (in minutes) |
| estimated_setup_time_minutes | integer | No | | Estimated setup time before production (in minutes) |
| assigned_machine_id | integer | Yes | | Foreign key to machines table (optional assignment) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| status | enum | No | 'scheduled' | Status: 'scheduled', 'released', 'cancelled', 'completed' |
| rework | boolean | No | false | Whether this is a rework operation |
| erp_machine_no | text | Yes | | ERP machine number (for reference) |
| nc_program_name | text | Yes | | NC program name for the operation |
| nc_program_key | text | Yes | | S3 key for NC program file storage |
| created_at | timestamp with timezone | No | now() | Timestamp when the operation was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the operation was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `assigned_machine_id`, `erp_machine_no`, `nc_program_name`, `nc_program_key` cannot be null
  - `estimated_cycle_time_minutes` must be > 0
  - `estimated_setup_time_minutes` must be >= 0
  - Unique combination of `work_order_ref`, `part_no`, `operation_number`, `organization_id`
- Indexes:
  - `idx_scheduled_operations_organization_id` on `organization_id` for organization-scoped queries
  - `idx_scheduled_operations_unique` composite unique index on `(work_order_ref, part_no, operation_number, organization_id)`
  - `idx_scheduled_operations_schedule` composite index on `(assigned_machine_id, planned_start_date)`
  - `idx_scheduled_operations_operation_number` on `operation_number`
  - `idx_scheduled_operations_work_order_ref` on `work_order_ref`
  - `idx_scheduled_operations_org_status` composite index on `(organization_id, status)`
  - Check constraints: `chk_positive_cycle_time`, `chk_nonnegative_setup_time`

## Common queries
```sql
-- Get scheduled operations for a work order
SELECT * FROM scheduled_operations
WHERE organization_id = 1 AND work_order_ref = 'WO-2024-001'
ORDER BY operation_number;
```

```sql
-- Get operations scheduled for a machine on a specific date
SELECT
  id,
  work_order_ref,
  part_no,
  operation_name,
  planned_start_date,
  planned_finish_date,
  target_quantity
FROM scheduled_operations
WHERE organization_id = 1
  AND assigned_machine_id = 10
  AND planned_start_date::date = '2024-02-16'
ORDER BY planned_start_date;
```

```sql
-- Get operations by status
SELECT * FROM scheduled_operations
WHERE organization_id = 1 AND status = 'scheduled'
ORDER BY planned_start_date;
```

```sql
-- Get work order summary
SELECT
  work_order_ref,
  part_no,
  MIN(operation_number) as first_operation,
  MAX(operation_number) as last_operation,
  SUM(target_quantity) as total_quantity,
  COUNT(*) as operation_count
FROM scheduled_operations
WHERE organization_id = 1 AND work_order_ref = 'WO-2024-001'
GROUP BY work_order_ref, part_no;
```

## Known pitfalls / gotchas
- The unique constraint on `(work_order_ref, part_no, operation_number, organization_id)` ensures each operation is unique per work order per organization.
- `estimated_cycle_time_minutes` must be > 0. Zero or negative values are rejected.
- `estimated_setup_time_minutes` can be zero if no setup is required.
- `assigned_machine_id` is optional; operations can be scheduled without a machine assignment.
- `status` field controls workflow: `scheduled` → `released` → `completed`. Operations cannot be started if not released.
- `rework = true` indicates this is a rework operation (correcting defects). This affects reporting and analytics.
- `nc_program_key` is the S3 object key for the NC program file. The actual file is stored in S3, not in the database.
- Machine deletion cascades to scheduled operations. When a machine is deleted, all operations assigned to it are also deleted. Consider reassigning operations before deleting a machine.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
