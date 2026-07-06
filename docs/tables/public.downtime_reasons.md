# public.downtime_reasons

## Purpose
- **What it represents:** Predefined categories and reasons for machine downtime. Each reason can be classified as 'management' or 'performance' for analytics and reporting.
- **Primary users/consumers:** Machine operators (for selecting downtime reasons), production supervisors (for analysis), shop floor managers, and the frontend for downtime categorization and reporting.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/downtime.ts`

## Grain
One row per downtime reason definition within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `downtimeReasons` → `downtimeEvents` (one-to-many)

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only organizational metadata for downtime classification. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Downtime reasons are created during system setup and updated occasionally (e.g., adding new reasons, updating categories).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for downtime reason |
| reason | text | No | | Description of the downtime reason (e.g., "Material shortage", "Tool change", "Machine breakdown") |
| category | enum | No | | Category: 'management' or 'performance' |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields cannot be null
- Indexes:
  - `idx_downtime_reasons_organization_id` on `organization_id` for organization-scoped queries

## Common queries
```sql
-- Get all downtime reasons for an organization
SELECT * FROM downtime_reasons
WHERE organization_id = 1
ORDER BY category, reason;
```

```sql
-- Get reasons by category
SELECT * FROM downtime_reasons
WHERE organization_id = 1 AND category = 'performance'
ORDER BY reason;
```

```sql
-- Get reasons with downtime event counts
SELECT
  dr.id,
  dr.reason,
  dr.category,
  COUNT(de.id) as event_count,
  SUM(EXTRACT(EPOCH FROM (de.end_time - de.start_time)) / 60) as total_downtime_minutes
FROM downtime_reasons dr
LEFT JOIN downtime_events de ON dr.id = de.reason_id
WHERE dr.organization_id = 1
GROUP BY dr.id, dr.reason, dr.category
ORDER BY dr.category, dr.reason;
```

## Known pitfalls / gotchas
- `category` determines the nature of downtime:
  - `management`: Downtime that management controls (e.g., material shortage, planned maintenance, quality issues)
  - `performance`: Downtime due to machine performance (e.g., breakdowns, tool wear, sensor failures)
- Downtime reasons are organization-specific. Each organization can define their own set of reasons.
- Reason deletion does not cascade to downtime events (uses `restrict`). Reassign or delete downtime events before deleting a reason.
- The `reason` field is a free-form text description. Consider using a controlled vocabulary or standard names for consistency.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
