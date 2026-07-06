# public.machine_operators

## Purpose
- **What it represents:** Assignment history of machine operators (users) to machines. Tracks when an operator was assigned and unassigned, allowing the system to know the current operator of a machine and to preserve assignment history.
- **Primary users/consumers:** Operator console, supervisor console, production run tracking, and operator assignment workflows.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/machine-operators.ts`

## Grain
One row per operator assignment to a machine; a new row is created on each assignment.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `machine_id` → `machines.id` (cascade delete)
  - `user_id` → `users.id` (cascade delete)
  - `organization_id` → `organizations.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains user and machine identifiers plus assignment timestamps. No additional personal data.

## Freshness & SLAs
- **Update mode:** manual / real-time
- **Schedule:** Rows are inserted when an operator is assigned; `unassigned_at` is set when the operator is removed or reassigned.
- **Expected freshness:** Near real-time for active assignments
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the assignment row |
| machine_id | integer | No | | Foreign key to machines table |
| user_id | text | No | | Foreign key to users table (the operator) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| assigned_at | timestamp with timezone | No | now() | Timestamp when the operator was assigned to the machine |
| unassigned_at | timestamp with timezone | Yes | | Timestamp when the operator was removed from the machine; NULL means currently active |
| created_at | timestamp with timezone | No | now() | Timestamp when the row was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the row was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - Only one active operator per machine enforced by partial unique index `idx_machine_operators_active_machine` on `machine_id` where `unassigned_at IS NULL`
- Indexes:
  - `idx_machine_operators_machine_id` on `machine_id`
  - `idx_machine_operators_user_id` on `user_id`
  - `idx_machine_operators_organization_id` on `organization_id`
  - `idx_machine_operators_active_machine` partial unique index on `machine_id` where `unassigned_at IS NULL` (only one active operator per machine)

## Common queries
```sql
-- Get the currently active operator for a machine
SELECT
  mo.user_id,
  u.name,
  mo.assigned_at
FROM machine_operators mo
JOIN users u ON mo.user_id = u.id
WHERE mo.machine_id = 10
  AND mo.unassigned_at IS NULL;
```

```sql
-- Get all currently active machine-operator assignments for an organization
SELECT
  m.id as machine_id,
  m.name as machine_name,
  u.id as operator_id,
  u.name as operator_name,
  mo.assigned_at
FROM machine_operators mo
JOIN machines m ON mo.machine_id = m.id
JOIN users u ON mo.user_id = u.id
WHERE mo.organization_id = 1
  AND mo.unassigned_at IS NULL
ORDER BY m.name;
```

```sql
-- Assignment history for a machine
SELECT
  u.name as operator_name,
  mo.assigned_at,
  mo.unassigned_at
FROM machine_operators mo
JOIN users u ON mo.user_id = u.id
WHERE mo.machine_id = 10
ORDER BY mo.assigned_at DESC;
```

## Known pitfalls / gotchas
- The partial unique index `idx_machine_operators_active_machine` enforces only one active (unassigned_at IS NULL) operator per machine. Reassigning an operator must first set `unassigned_at` on the existing active row.
- `assigned_at` and `created_at` are both set to `now()` by default but may differ if an assignment is backdated.
- Deleting a machine or user cascades to remove assignment history.
- The current operator is determined by `unassigned_at IS NULL`; historical assignments are preserved by populating `unassigned_at`.
- Reassigning an operator may close the current production run and start a new one; ensure related workflows are handled atomically.

## Change log
- 2026-06-14: Initial documentation created from Drizzle schema
