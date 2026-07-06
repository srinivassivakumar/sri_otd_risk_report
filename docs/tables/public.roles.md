# public.roles

## Purpose
- **What it represents:** System-wide role definitions for role-based access control (RBAC). Roles define permission levels that can be assigned to users across all organizations.
- **Primary users/consumers:** System administrators for role management, authentication middleware for permission checks, and the frontend for user role assignment.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts`

## Grain
One row per role (system-wide, not organization-scoped).

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:** None (system-wide table)
- **Outgoing relationships:**
  - `roles` → `users` (one-to-many)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only role metadata. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Role records are created during system initialization and updated rarely (e.g., adding new role types, updating role descriptions).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the role |
| name | varchar(50) | No | | Role name (must be unique) |
| description | text | Yes | | Optional description of the role's permissions and responsibilities |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `name` cannot be null and must be unique across all organizations

## Common queries
```sql
-- Get all roles
SELECT * FROM roles ORDER BY name;
```

```sql
-- Get role by ID
SELECT * FROM roles WHERE id = 3;
```

```sql
-- Get roles with user count
SELECT
  r.id,
  r.name,
  r.description,
  COUNT(u.id) as user_count
FROM roles r
LEFT JOIN users u ON r.id = u.role_id
GROUP BY r.id, r.name, r.description
ORDER BY r.name;
```

## Known pitfalls / gotchas
- This is a system-wide table shared across all organizations. Role definitions should be generic and applicable to all tenants.
- Role deletion does not cascade to users (uses `restrict`). Delete or reassign users before removing a role.
- Common roles include: SuperAdmin (cross-organization access), Admin (full organization management), Supervisor (shift oversight), Cell Leader (zone-specific management), Operator (machine-level operations).

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
