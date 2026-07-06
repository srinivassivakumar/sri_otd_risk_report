# public.audit_log

## Purpose
- **What it represents:** Generic audit trail for entity changes across the system. Each record tracks when a user performs an action (CREATE, UPDATE, SOFT_DELETE, IMPORT) on any entity.
- **Primary users/consumers:** Auditors, system administrators, compliance teams, and the frontend for audit logs and change history.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/holiday-calendar.ts`

## Grain
One row per audit event.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `userId` → `users.id` (no delete constraint specified)
- **Outgoing relationships:**
  - `audit_log` → `users` (many-to-one)

## Data classification
- **PII/Sensitive:** Medium
- **Notes:** Contains user IDs and entity data. The `payload` field may contain sensitive business data.

## Freshness & SLAs
- **Update mode:** automated
- **Schedule:** Audit records are created automatically when entity changes occur.
- **Expected freshness:** Immediate
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the audit record |
| timestamp | timestamp with timezone | No | now() | Timestamp when the action occurred |
| entity | varchar(50) | No | | Entity type (e.g., 'holiday_calendars', 'week_off_rules', 'holidays', 'machines') |
| entity_id | integer | No | | ID of the entity that was affected |
| action | varchar(50) | No | | Action performed (e.g., 'CREATE', 'UPDATE', 'SOFT_DELETE', 'IMPORT') |
| payload | jsonb | No | | Detailed data about the change (before/after values, fields changed, etc.) |
| user_id | text | No | | Foreign key to users table (UUID of user who performed the action) |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields cannot be null
- Indexes:
  - `audit_entity_idx` composite index on `(entity, entity_id)`
  - `audit_userId_idx` on `user_id`

## Common queries
```sql
-- Get all audit logs for an entity
SELECT
  id,
  timestamp,
  entity,
  entity_id,
  action,
  user_id,
  payload
FROM audit_log
WHERE entity = 'holiday_calendars'
ORDER BY timestamp DESC;
```

```sql
-- Get audit history for a specific entity
SELECT
  id,
  timestamp,
  action,
  user_id,
  payload
FROM audit_log
WHERE entity = 'holiday_calendars' AND entity_id = 1
ORDER BY timestamp DESC;
```

```sql
-- Get audit logs by user
SELECT
  id,
  timestamp,
  entity,
  entity_id,
  action
FROM audit_log
WHERE user_id = 'user-uuid'
ORDER BY timestamp DESC;
```

```sql
-- Get audit summary by entity type
SELECT
  entity,
  COUNT(*) as total_actions,
  COUNT(*) FILTER (WHERE action = 'CREATE') as create_count,
  COUNT(*) FILTER (WHERE action = 'UPDATE') as update_count,
  COUNT(*) FILTER (WHERE action = 'SOFT_DELETE') as delete_count
FROM audit_log
GROUP BY entity
ORDER BY total_actions DESC;
```

```sql
-- Get recent activity
SELECT
  al.timestamp,
  al.entity,
  al.action,
  u.name as user_name,
  u.display_username
FROM audit_log al
LEFT JOIN users u ON al.user_id = u.id
ORDER BY al.timestamp DESC
LIMIT 50;
```

## Known pitfalls / gotchas
- The `payload` field is JSONB and can contain arbitrarily complex data. Ensure application code validates and structures this consistently.
- The `entity` field should match table names (e.g., 'holiday_calendars', 'machines') for clarity and querying.
- `action` values are standardized: 'CREATE', 'UPDATE', 'SOFT_DELETE', 'IMPORT'. Do not introduce new action types without updating documentation.
- User deletion does not cascade to audit logs (no cascade specified). This is intentional to preserve audit trail even after users are deleted.
- The composite index on `(entity, entity_id)` optimizes queries for retrieving all actions on a specific entity.
- Consider archiving old audit records to a separate table or cold storage if the table grows too large.
- The `entity_id` is an integer, but some entities may have non-integer primary keys (e.g., users with UUID). In such cases, `entity_id` may not match the actual entity's primary key type.

## Change log
- 2026-06-14: Corrected `user_id` to NOT NULL and added `users` outgoing relationship
- 2026-02-16: Initial documentation created from Drizzle schema
