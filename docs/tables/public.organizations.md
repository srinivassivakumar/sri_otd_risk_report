# public.organizations

## Purpose
- **What it represents:** The top-level multi-tenancy entity. Every customer (tenant) has one organization that owns all their data including machines, zones, users, shifts, downtime reasons, and all other operational data.
- **Primary users/consumers:** Backend authentication middleware (for tenant resolution by subdomain), SuperAdmin users (for cross-organization operations), and the machinezen admin team (for organization provisioning).
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/organizations.ts`

## Grain
One row per organization (tenant).

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:** None (this is the tenant root table)
- **Outgoing relationships:**
  - `organizations` → `machines` (one-to-many)
  - `organizations` → `shifts` (one-to-many)
  - `organizations` → `shiftBreaks` (one-to-many)
  - `organizations` → `zones` (one-to-many)
  - `organizations` → `downtimeReasons` (one-to-many)
  - `organizations` → `downtimeEvents` (one-to-many)
  - `organizations` → `machineUnavailabilities` (one-to-many)

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains organization name, logo URL, and optional configuration settings. No personal user data is stored here.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Organization records are created during customer onboarding and updated rarely (e.g., name changes, logo updates, configuration changes).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the organization |
| name | varchar(255) | No | | Display name of the organization |
| logo_url | text | Yes | | URL to the organization's logo image |
| slug | text | No | | URL-friendly unique identifier used in subdomains (e.g., `acme.machinezen.com`) |
| settings | jsonb | Yes | | Flexible configuration JSON blob (e.g., `supersetDashboardId`, feature flags) |
| active | boolean | No | true | Soft-disable flag. When false, organization data is preserved but access is blocked |
| created_at | timestamp with timezone | No | now() | Timestamp when the organization record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the organization record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `name` cannot be null
  - `slug` cannot be null and must be unique across all organizations
- Indexes:
  - Unique index on `slug` for fast subdomain-based tenant lookup

## Common queries
```sql
-- Get organization by slug (subdomain-based resolution)
SELECT * FROM organizations WHERE slug = 'acme';
```

```sql
-- Get all active organizations
SELECT id, name, slug, active FROM organizations WHERE active = true;
```

```sql
-- Get organization with related machine count
SELECT
  o.id,
  o.name,
  o.slug,
  COUNT(m.id) as machine_count
FROM organizations o
LEFT JOIN machines m ON o.id = m.organization_id
WHERE o.active = true
GROUP BY o.id, o.name, o.slug;
```

## Known pitfalls / gotchas
- Slug is used for subdomain-based routing and must remain stable. Changing a slug will break existing URLs for that organization.
- Soft-deleting an organization (setting `active = false`) does NOT cascade to child tables. This is intentional to preserve data for audit purposes, but may cause orphaned records if the organization is never reactivated.
- The `settings` JSONB field is schemaless—ensure application code validates its structure before use.

## Change log
- 2026-02-16: Initial documentation created from Drizzle schema
