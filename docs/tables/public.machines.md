# public.machines

## Purpose
- **What it represents:** Core entities representing physical manufacturing equipment being monitored. Machines are the central objects tracked by the system for downtime events, production runs, and availability scheduling.
- **Primary users/consumers:** Machine operators, floor supervisors, data collectors (via MQTT/Modbus integration), production schedulers, and the frontend for machine monitoring dashboards.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/machines.ts`

## Grain
One row per machine within an organization.

## Keys & relationships
- **Primary key:** `id` (serial)
- **Foreign keys:**
  - `zoneId` → `zones.id` (set null on delete)
  - `organizationId` → `organizations.id` (cascade delete)
- **Outgoing relationships:**
  - `machines` → `downtimeEvents` (one-to-many)
  - `machines` → `machineUnavailabilities` (one-to-many)
  - `machines` → `machineTags` (one-to-many, via junction table)
  - `machines` → `machineSupervisors` (one-to-many)
  - `machines` → `machineOperators` (one-to-many)

## Data classification
- **PII/Sensitive:** Low
- **Notes:** Contains machine network addresses and configuration details. No personal data.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Machine records are created during equipment installation and updated occasionally (e.g., IP changes, zone reassignment, controller upgrades).
- **Expected freshness:** TBD
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | serial | No | auto-increment | Primary key, unique identifier for the machine |
| name | text | No | | Display name of the machine (unique per organization) |
| ip_address | text | No | | Network address for machine data collection (MQTT/Modbus) |
| controller_type | text | No | | Type of CNC controller (e.g., "Fanuc", "Siemens", "Haas") |
| machine_model | text | No | | Model identifier of the machine |
| category | text | No | | Category/classification of the machine (e.g., "CNC", "Lathe", "Milling") |
| price_per_hour | numeric | Yes | | Hourly machine rate / price per hour |
| zone_id | integer | Yes | | Foreign key to zones table (optional grouping) |
| organization_id | integer | No | | Foreign key to organizations table (tenant isolation) |
| created_at | timestamp with timezone | No | now() | Timestamp when the machine record was created |
| updated_at | timestamp with timezone | No | now() | Timestamp when the machine record was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - All fields except `zone_id` and `price_per_hour` cannot be null
  - `organization_id` cannot be null (every machine belongs to an organization)
- Indexes:
  - `idx_machines_organization_id` on `organization_id` for organization-scoped queries
  - `machines_name_organization_unique` composite unique index on `(name, organization_id)` ensures machine names are unique within an organization
  - `machines_ip_address_organization_unique` composite unique index on `(ip_address, organization_id)` ensures IP addresses are unique within an organization

## Common queries
```sql
-- Get all machines for an organization
SELECT * FROM machines WHERE organization_id = 1 ORDER BY name;
```

```sql
-- Get machines in a specific zone
SELECT m.id, m.name, m.ip_address, m.controller_type
FROM machines m
WHERE m.zone_id = 5 AND m.organization_id = 1
ORDER BY m.name;
```

```sql
-- Get machines with tags
SELECT
  m.id,
  m.name,
  m.ip_address,
  m.zone_id,
  array_agg(t.name) as tags
FROM machines m
LEFT JOIN machine_tags mt ON m.id = mt.machine_id
LEFT JOIN tags t ON mt.tag_id = t.id
WHERE m.organization_id = 1
GROUP BY m.id, m.name, m.ip_address, m.zone_id
ORDER BY m.name;
```

```sql
-- Get machines with active downtime events
SELECT
  m.id,
  m.name,
  m.ip_address,
  de.id as downtime_id,
  de.start_time,
  de.description
FROM machines m
INNER JOIN downtime_events de ON m.id = de.machine_id
WHERE m.organization_id = 1 AND de.end_time IS NULL;
```

## Known pitfalls / gotchas
- IP address is critical for data collection. Changing an IP address requires updating the data collector configuration to continue receiving metrics.
- Machine names must be unique within an organization. When renaming, check for conflicts with existing machine names.
- Zone deletion sets `zone_id` to null but does not delete the machine. Machines become "unzoned" but remain active.
- Machine deletion cascades to downtime events and machine unavailabilities, so historical data is lost if a machine is deleted. Consider archiving instead of deleting.

## Change log
- 2026-06-14: Added `price_per_hour` column and updated relationships to include `machine_supervisors` and `machine_operators`
- 2026-02-16: Initial documentation created from Drizzle schema
