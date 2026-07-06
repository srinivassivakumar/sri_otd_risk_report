# public.zones

## Purpose
- **What it represents:** Physical areas within a factory floor where machines are grouped. Zones help organize machines geographically or functionally (e.g., "Assembly Line", "CNC Cell", "Production Floor").
- **Primary users/consumers:** Floor supervisors, cell leaders, operators assigned to specific zones, and the frontend for machine organization and user assignment views.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/zones.ts`

## Grain
One row per zone within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (no delete action specified / default NO ACTION)
- **Outgoing relationships:**
  - `zones` → `machines` (one-to-many)
  - `zones` → `users` (one-to-many)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational metadata (zone name and description). No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Zone records are created during factory setup and updated rarely (e.g., restructuring, renaming zones).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the zone |
| name | text | No | | Display name of the zone |
| description | text | Yes | | Optional description of the zone's purpose |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the zone record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the zone record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `name` cannot be null
  - `organization_id` cannot be null (every zone belongs to an organization)
- Indexes:
  - `idx_zones_organization_id` on `organization_id` for organization-scoped queries
  - `unique_zone_name_per_org` composite unique index on `(name, organization_id)` ensures zone names are unique within an organization

## Common queries
```sql
-- Get all zones for an organization
SELECT * FROM zones WHERE organization_id = 1 ORDER BY name;
```

```sql
-- Get zone with machine count
SELECT
  z.id,
  z.name,
  z.description,
  COUNT(m.id) as machine_count
FROM zones z
LEFT JOIN machines m ON z.id = m.zone_id
WHERE z.organization_id = 1
GROUP BY z.id, z.name, z.description
ORDER BY z.name;
```

```sql
-- Get zones with assigned users
SELECT
  z.id,
  z.name,
  u.name as user_name,
  u.role
FROM zones z
LEFT JOIN users u ON z.id = u.zone_id
WHERE z.organization_id = 1;
```

## Known pitfalls / gotchas
- Zone deletion cascades to machines (via the organization-level cascade), but does not automatically reassign machines to other zones. Machines with deleted zones will have `zone_id` set to null.
- Zone names must be unique within an organization. When renaming, check for conflicts with existing zone names.
- Users assigned to zones can still operate machines in other zones depending on their role permissions.

## Change log
- 2026-06-14: Updated `organization_id` foreign key delete rule to NO ACTION
- 2026-02-16: Initial documentation created from Drizzle schema
