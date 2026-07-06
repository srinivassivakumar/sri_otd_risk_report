# public.machine_unavailabilities

## Purpose
- **What it represents:** Planned downtime when machines are unavailable (maintenance, planned stops, holidays). Each unavailability defines a date when a machine cannot be scheduled for production.
- **Primary users/consumers:** Production schedulers, maintenance teams, shop floor managers, and the frontend for maintenance scheduling and availability planning.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/machine-unavailability.ts`

## Grain
One row per machine unavailability date.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (cascade delete)
  - `machineId` → `machines.id` (cascade delete)
  - `createdByUserId` → `users.id` (set null on delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains scheduling data and user information. No personal data beyond creator's ID.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Machine unavailability records are created when scheduling maintenance or planned stops and updated as needed (e.g., date changes, reason updates).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for unavailability |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| machine_id | integer | No | | Foreign key to machines table |
| unavailable_date | date | No | | Date when the machine is unavailable |
| reason | text | Yes | | Description of the unavailability (e.g., "Preventive maintenance", "Holiday", "Upgrade") |
| created_by_user_id | text | Yes | | Foreign key to users table (UUID of user who created the record) |
| created_at | timestamp | No | now() | Timestamp when the record was created |
| updated_at | timestamp | No | now() | Timestamp when the record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `reason` and `created_by_user_id` cannot be null
  - One unavailability per machine per day
- Indexes:
  - `machine_unavailability_machine_date_unique` composite unique index on `(machine_id, unavailable_date)`
  - `idx_machine_unavailabilities_org_id` on `organization_id`
  - `idx_machine_unavailabilities_machine_id` on `machine_id`
  - `idx_machine_unavailabilities_date` on `unavailable_date`

## Common queries
```sql
-- Get all unavailability for a machine
SELECT * FROM machine_unavailabilities
WHERE organization_id = 1 AND machine_id = 10
ORDER BY unavailable_date;
```

```sql
-- Get unavailability for a date range
SELECT
  mu.id,
  mu.unavailable_date,
  mu.reason,
  m.name as machine_name,
  u.name as created_by_user
FROM machine_unavailabilities mu
JOIN machines m ON mu.machine_id = m.id
LEFT JOIN users u ON mu.created_by_user_id = u.id
WHERE mu.organization_id = 1
  AND mu.unavailable_date BETWEEN '2024-02-01' AND '2024-02-29'
ORDER BY mu.unavailable_date, m.name;
```

```sql
-- Get machines unavailable on a specific date
SELECT
  m.id,
  m.name,
  m.ip_address,
  mu.reason
FROM machines m
JOIN machine_unavailabilities mu ON m.id = mu.machine_id
WHERE m.organization_id = 1 AND mu.unavailable_date = '2024-02-16'
ORDER BY m.name;
```

```sql
-- Check if a machine is available on a specific date
SELECT COUNT(*) as unavailable
FROM machine_unavailabilities
WHERE machine_id = 10 AND unavailable_date = '2024-02-16';
```

## Known pitfalls / gotchas
- The unique constraint on `(machine_id, unavailable_date)` ensures only one unavailability entry per machine per day. Attempting to create a second entry for the same machine and date will fail.
- Machine deletion cascades to unavailability records. When a machine is deleted, all its unavailability records are also deleted.
- User deletion sets `created_by_user_id` to null but does not delete unavailability records. This is intentional to preserve the unavailability history.
- The `unavailable_date` field is a date (not timestamp), representing the entire day. For hourly or partial-day unavailability, consider using scheduled operations or downtime events instead.
- Production schedulers must check this table before assigning operations to machines. A machine should not be scheduled on dates where it's marked as unavailable.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
