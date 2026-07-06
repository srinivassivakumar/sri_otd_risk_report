# public.machine_tags

## Purpose
- **What it represents:** Many-to-many relationship table linking machines to their tags. Each row represents an association between a machine and a tag.
- **Primary users/consumers:** Machine categorization logic, reporting systems, and the frontend for displaying and filtering machines by tags.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/tags.ts`

## Grain
One row per machine-tag association.

## Keys & relationships
- **Primary key:** Composite `(machine_id, tag_id)`
- **Foreign keys:**
  - `machineId` → `machines.id` (cascade delete)
  - `tagId` → `tags.id` (cascade delete)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational metadata. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Machine-tag associations are updated as needed (e.g., assigning new tags, removing old ones).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| machine_id | integer | No | | Foreign key to machines table |
| tag_id | integer | No | | Foreign key to tags table |
| created_at | timestamp with timezone | No | now() | Timestamp when the association was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the association was last updated |

## Constraints & indexes
- Constraints:
  - Composite primary key on `(machine_id, tag_id)` prevents duplicate associations
  - All columns cannot be null
- Indexes:
  - `idx_machine_tags_machine_id` on `machine_id` for machine-to-tag lookups
  - `idx_machine_tags_tag_id` on `tag_id` for tag-to-machine lookups
  - `machine_tags_pk` primary key on `(machine_id, tag_id)`

## Common queries
```sql
-- Get all tags for a machine
SELECT
  t.id,
  t.name
FROM machine_tags mt
JOIN tags t ON mt.tag_id = t.id
WHERE mt.machine_id = 10
ORDER BY t.name;
```

```sql
-- Get all machines with a specific tag
SELECT
  m.id,
  m.name,
  m.ip_address,
  m.controller_type
FROM machine_tags mt
JOIN machines m ON mt.machine_id = m.id
JOIN tags t ON mt.tag_id = t.id
WHERE m.organization_id = 1 AND t.name = 'High-Priority'
ORDER BY m.name;
```

```sql
-- Get machines with multiple tags
SELECT
  m.id,
  m.name,
  array_agg(t.name ORDER BY t.name) as tags
FROM machines m
LEFT JOIN machine_tags mt ON m.id = mt.machine_id
LEFT JOIN tags t ON mt.tag_id = t.id
WHERE m.organization_id = 1
GROUP BY m.id, m.name
ORDER BY m.name;
```

```sql
-- Check if a machine has a specific tag
SELECT EXISTS(
  SELECT 1 FROM machine_tags
  WHERE machine_id = 10 AND tag_id = 5
) as has_tag;
```

```sql
-- Get untagged machines
SELECT * FROM machines
WHERE organization_id = 1
  AND id NOT IN (SELECT DISTINCT machine_id FROM machine_tags)
ORDER BY name;
```

## Known pitfalls / gotchas
- The composite primary key on `(machine_id, tag_id)` prevents duplicate associations. Attempting to add the same tag to the same machine twice will fail.
- Machine deletion cascades to machine tags. When a machine is deleted, all its tag associations are also deleted.
- Tag deletion cascades to machine tags. When a tag is deleted, all associations with machines are also deleted.
- This is a junction table. The actual tag names and machine details are in the `tags` and `machines` tables respectively.
- When querying machines with tags, use LEFT JOIN to include machines that have no tags.
- When querying tags with machines, use LEFT JOIN to include tags that have no machines associated.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
