# public.tags

## Purpose
- **What it represents:** Labels for categorizing machines (e.g., "CNC", "High-Priority", "Assembly", "Critical Equipment"). Tags provide a flexible way to group and filter machines.
- **Primary users/consumers:** Floor supervisors, maintenance teams, production schedulers, and the frontend for machine categorization, filtering, and dashboard organization.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/tags.ts`

## Grain
One row per tag definition within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `tags` → `machineTags` (one-to-many, via junction table)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational metadata. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Tags are created during system setup and updated occasionally (e.g., adding new categories, renaming).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the tag |
| name | text | No | | Tag name (case-insensitive, unique per organization) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the tag was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the tag was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields cannot be null
  - Tag names must be unique within an organization (case-insensitive)
- Indexes:
  - `idx_tags_organization_id` on `organization_id` for organization-scoped queries
  - `tags_name_organization_unique` composite unique index on `(lower(name), organization_id)` for case-insensitive uniqueness

## Common queries
```sql
-- Get all tags for an organization
SELECT * FROM tags WHERE organization_id = 1 ORDER BY name;
```

```sql
-- Get tags with machine count
SELECT
  t.id,
  t.name,
  COUNT(mt.machine_id) as machine_count
FROM tags t
LEFT JOIN machine_tags mt ON t.id = mt.tag_id
WHERE t.organization_id = 1
GROUP BY t.id, t.name
ORDER BY t.name;
```

```sql
-- Get tags for a specific machine
SELECT
  t.id,
  t.name
FROM tags t
JOIN machine_tags mt ON t.id = mt.tag_id
WHERE t.organization_id = 1 AND mt.machine_id = 10
ORDER BY t.name;
```

```sql
-- Search tags by name (case-insensitive)
SELECT * FROM tags
WHERE organization_id = 1 AND lower(name) LIKE '%cnc%'
ORDER BY name;
```

## Known pitfalls / gotchas
- Tag names are case-insensitive due to the unique index on `lower(name)`. "CNC" and "cnc" are considered duplicates.
- Tag deletion cascades to machine tags. When a tag is deleted, all associations with machines are also removed.
- Organization deletion cascades to tags. When an organization is deleted, all its tags are also deleted.
- Tags are organization-specific. Each organization can define its own set of tags independent of other organizations.
- The `machine_tags` junction table is the only way to associate machines with tags. Direct machine-tag relationships are not stored in the machines table.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
