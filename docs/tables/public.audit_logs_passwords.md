# public.audit_logs_passwords

## Purpose
- **What it represents:** Audit trail for password changes performed by administrators. Each record tracks when an admin changes another user's password and whether the operation was successful.
- **Primary users/consumers:** Security teams, auditors, system administrators, and the frontend for password change audit logs.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts`

## Grain
One row per password change event.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `adminUserId` → `users.id` (cascade delete)
  - `userId` → `users.id` (cascade delete)
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** High
- **Notes:** Contains user IDs and admin IDs which are personally identifiable. No passwords or sensitive authentication data is stored.

## Freshness & SLAs
- **Update mode:** automated
- **Schedule:** Audit records are created automatically when password changes occur.
- **Expected freshness:** Immediate
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the audit record |
| timestamp | timestamp with timezone | No | now() | Timestamp when the password change occurred |
| status | boolean | No | | Whether the password change was successful (true = success, false = failure) |
| admin_user_id | text | No | | Foreign key to users table (UUID of admin who performed the change) |
| user_id | text | No | | Foreign key to users table (UUID of user whose password was changed) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the audit record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the audit record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All columns cannot be null
- Indexes:
  - No explicit indexes defined in schema (timestamp field may be indexed implicitly)

## Common queries
```sql
-- Get all password change audits for an organization
SELECT
  alp.id,
  alp.timestamp,
  alp.status,
  admin_user.name as admin_name,
  target_user.name as user_name
FROM audit_logs_passwords alp
JOIN users admin_user ON alp.admin_user_id = admin_user.id
JOIN users target_user ON alp.user_id = target_user.id
WHERE alp.organization_id = 1
ORDER BY alp.timestamp DESC;
```

```sql
-- Get password changes for a specific user
SELECT
  alp.id,
  alp.timestamp,
  alp.status,
  admin_user.name as admin_name
FROM audit_logs_passwords alp
JOIN users admin_user ON alp.admin_user_id = admin_user.id
WHERE alp.organization_id = 1 AND alp.user_id = 'user-uuid'
ORDER BY alp.timestamp DESC;
```

```sql
-- Get failed password changes
SELECT * FROM audit_logs_passwords
WHERE organization_id = 1 AND status = false
ORDER BY timestamp DESC;
```

```sql
-- Get password change summary by admin
SELECT
  admin_user.name as admin_name,
  COUNT(*) as change_count,
  COUNT(*) FILTER (WHERE status = true) as successful_count,
  COUNT(*) FILTER (WHERE status = false) as failed_count
FROM audit_logs_passwords alp
JOIN users admin_user ON alp.admin_user_id = admin_user.id
WHERE alp.organization_id = 1
GROUP BY admin_user.id, admin_user.name
ORDER BY change_count DESC;
```

## Known pitfalls / gotchas
- Admin deletion cascades to audit logs. When an admin is deleted, all password change audits they performed are also deleted. This may affect audit trail integrity.
- User deletion cascades to audit logs. When a user is deleted, all password change audits for that user are also deleted.
- Organization deletion cascades to audit logs. When an organization is deleted, all its password change audits are also deleted.
- The `status` field indicates whether the password change succeeded or failed. Failures could be due to validation errors, permission issues, or system errors.
- This table does not store the old or new passwords. Only the fact that a change was attempted is recorded.
- Consider adding explicit indexes on `user_id`, `admin_user_id`, or `timestamp` if queries become slow on large datasets.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
