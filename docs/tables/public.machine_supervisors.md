# public.machine_supervisors

## Purpose
- **What it represents:** Many-to-many assignments linking supervisors (users) to the machines they oversee. Used to scope supervisor console views, notifications, and machine-management permissions.
- **Primary users/consumers:** Supervisor console, supervisor assignment UI, production supervisors, and authorization checks.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/machine-supervisors.ts`

## Grain
One row per supervisor-to-machine assignment.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `machine_id` → `machines.id` (cascade delete)
  - `user_id` → `users.id` (cascade delete)
  - `organization_id` → `organizations.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains user and machine identifiers only. No sensitive personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Assignments are created or removed when supervisors are assigned/unassigned from machines.
- **Expected freshness:** On-demand
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the assignment |
| machine_id | integer | No | | Foreign key to machines table |
| user_id | text | No | | Foreign key to users table (the supervisor) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the assignment was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the assignment was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - Unique constraint `machine_supervisors_machine_user_unique` on `(machine_id, user_id)` prevents duplicate supervisor assignments for the same machine
- Indexes:
  - `idx_machine_supervisors_machine_id` on `machine_id`
  - `idx_machine_supervisors_user_id` on `user_id`
  - `idx_machine_supervisors_organization_id` on `organization_id`

## Common queries
```sql
-- Get all machines supervised by a user
SELECT
  m.id,
  m.name,
  m.ip_address
FROM machine_supervisors ms
JOIN machines m ON ms.machine_id = m.id
WHERE ms.user_id = 'user-uuid-123'
  AND ms.organization_id = 1
ORDER BY m.name;
```

```sql
-- Get all supervisors for a machine
SELECT
  u.id,
  u.name,
  u.email
FROM machine_supervisors ms
JOIN users u ON ms.user_id = u.id
WHERE ms.machine_id = 10
  AND ms.organization_id = 1;
```

```sql
-- Count machines per supervisor
SELECT
  ms.user_id,
  u.name,
  COUNT(*) as machine_count
FROM machine_supervisors ms
JOIN users u ON ms.user_id = u.id
WHERE ms.organization_id = 1
GROUP BY ms.user_id, u.name
ORDER BY machine_count DESC;
```

## Known pitfalls / gotchas
- A supervisor must be a user with an appropriate role; this is enforced in application authorization, not the database.
- Deleting a machine or user cascades to remove their supervisor assignments.
- The unique constraint is on `(machine_id, user_id)` only; ensure the application also filters by `organization_id` for multi-tenant safety.
- Unlike `machine_operators`, supervisor assignments do not track an unassignment timestamp; removing a supervisor deletes the row.

## Change log
- 2026-06-14: Initial documentation created from Drizzle schema
