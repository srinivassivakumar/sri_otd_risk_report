# public.machine_events

## Purpose
- **What it represents:** Real-time event log for machines. Tracks significant occurrences such as downtime detection, machine errors, maintenance due alerts, production completion, and part-count milestones.
- **Primary users/consumers:** Supervisors, operators, machine monitoring dashboards, WebSocket consumers, and maintenance teams.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/machine-events.ts`

## Grain
One row per machine event occurrence.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organization_id` → `organizations.id` (cascade delete)
  - `machine_id` → `machines.id` (cascade delete)
  - `user_id` → `users.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains only a user ID reference and machine operational events. No direct personal data.

## Freshness & SLAs
- **Update mode:** streaming / real-time
- **Schedule:** Events are inserted as machine conditions change and surfaced via WebSocket.
- **Expected freshness:** Near real-time
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the event |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| machine_id | integer | No | | Foreign key to machines table |
| user_id | text | No | | Foreign key to users table (user associated with the event) |
| event_type | text | No | | Type of event: 'DOWNTIME_DETECTED', 'MACHINE_ERROR', 'MAINTENANCE_DUE', 'PRODUCTION_COMPLETED', or 'PART_COUNT' |
| message | text | No | | Human-readable description of the event |
| is_active | boolean | No | true | Whether the event is currently active/ongoing |
| created_at | timestamp with timezone | No | now() | Timestamp when the event was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the event was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All columns except none shown are non-null (event_type, message, is_active, timestamps are required)
- Indexes:
  - `idx_machine_events_org` on `organization_id`
  - `idx_machine_events_machine` on `machine_id`
  - `idx_machine_events_active` on `is_active`
  - `idx_machine_events_unique_active` partial unique index on `(organization_id, machine_id)` where `is_active = true` (only one active event per machine per organization)

## Common queries
```sql
-- Get active events for a machine
SELECT *
FROM machine_events
WHERE machine_id = 10 AND is_active = true
ORDER BY created_at DESC;
```

```sql
-- Get recent events for an organization
SELECT
  me.id,
  me.event_type,
  me.message,
  me.is_active,
  me.created_at,
  m.name as machine_name,
  u.name as user_name
FROM machine_events me
JOIN machines m ON me.machine_id = m.id
JOIN users u ON me.user_id = u.id
WHERE me.organization_id = 1
ORDER BY me.created_at DESC
LIMIT 50;
```

```sql
-- Count events by type for a machine today
SELECT
  event_type,
  COUNT(*) as event_count
FROM machine_events
WHERE machine_id = 10
  AND created_at >= CURRENT_DATE
GROUP BY event_type
ORDER BY event_count DESC;
```

## Known pitfalls / gotchas
- The partial unique index `idx_machine_events_unique_active` enforces at most one active event per `(organization_id, machine_id)`. New active events for the same machine must mark previous events inactive first.
- `user_id` is non-null in the schema; ensure a system or triggering user is recorded even for auto-generated events.
- Event types are enforced as constants in application code (`machineEventTypes`) but stored as plain text in the database.
- Machine or user deletion cascades to events. Deleting a machine removes its full event history.
- Consumers often rely on `is_active` for real-time dashboards; remember to update it when an event is resolved.

## Change log
- 2026-06-14: Initial documentation created from Drizzle schema
