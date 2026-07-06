# public.metrics

## Purpose
- **What it represents:** Raw time-series metrics data collected from CNC machines via MQTT/Modbus integration. This is a TimescaleDB hypertable storing high-frequency machine performance measurements.
- **Primary users/consumers:** Machine monitoring systems, metrics aggregator services, analytics dashboards, downtime detection system, and TimescaleDB queries for performance reporting.
- **Owner:** TBD
- **Source of truth:** Database migration at `apps/backend/src/db/migrations/0001_nostalgic_sabretooth.sql`

## Grain
One row per metric sample collected from a machine.

## Keys & relationships
- **Primary key:** None (unique index enforces composite uniqueness instead)
- **Foreign keys:** None (machine_id and organization_id are text fields, not foreign keys)
- **Outgoing relationships:** This is a raw data table that feeds multiple materialized views for aggregation

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only machine performance data. No personal data.

## Freshness & SLAs
- **Update mode:** streaming
- **Schedule:** Metrics are received continuously from machine simulators/collectors via MQTT/Modbus at high frequency (e.g., every 1 second).
- **Expected freshness:** Near real-time (within seconds of collection)
- **Retention:** TBD (typically 30-90 days for raw metrics, longer for aggregated data)

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| batch_id | text | No | | Batch identifier for grouping related metrics (e.g., for a collection run) |
| organization_id | text | No | | Organization identifier (tenant isolation, stored as text for compatibility with metric collection system) |
| machine_id | text | No | | Machine identifier (references machines table but stored as text) |
| controller_type | text | Yes | | Type of CNC controller (e.g., "Fanuc", "Siemens") |
| metric_name | text | No | | Name of the metric (e.g., "availability", "poweron_time", "cutting_time", "part_count_lifetime", "part_count_total") |
| metric_value | double precision | Yes | | Numeric value of the metric (not used for all metric types) |
| unit | text | Yes | | Unit of measurement (e.g., "seconds", "count", "percent") |
| status | text | Yes | | Status indicator for the metric (e.g., "ok", "error", "warning") |
| labels | jsonb | Yes | | Additional metadata as JSON (e.g., {"availability": "0.95", "poweron": true}) |
| collected_at | timestamp with timezone | No | | Timestamp when metric was collected at the machine/controller level |
| sample_time | timestamp with timezone | No | | Timestamp used for time-series bucketing (hypertable time column) |
| schema_version | text | No | | Version of the metric schema (for backward compatibility) |
| received_at | timestamp with timezone | No | now() | Timestamp when metric was received by the backend (insertion time) |

## Constraints & indexes
- Constraints:
  - All columns except `controller_type`, `metric_value`, `unit`, `status`, `labels` cannot be null
  - Hypertable on `sample_time` column (TimescaleDB partitioning)
- Indexes:
  - `metrics_unique_idx` composite unique index on `(batch_id, machine_id, metric_name, sample_time)` enforces composite uniqueness and prevents duplicate samples
  - `metrics_organization_time_idx` composite index on `(organization_id, sample_time DESC)` for organization-scoped time queries

## Materialized Views & Aggregates

The metrics table feeds multiple TimescaleDB continuous aggregate materialized views:

### 1. metrics_availability_1m
- **Purpose:** 1-minute bucketed availability metrics
- **Refresh:** Every 1 minute (continuous aggregate)

### 2. metrics_availability_15s
- **Purpose:** 15-second bucketed availability metrics
- **Refresh:** Every 30 seconds (continuous aggregate)

## Common queries
```sql
-- Get raw metrics for a machine in a time range
SELECT * FROM metrics
WHERE organization_id = '1' AND machine_id = '10'
  AND sample_time BETWEEN '2024-02-16 00:00:00' AND '2024-02-16 01:00:00'
ORDER BY sample_time;
```

```sql
-- Get latest availability from 1-minute aggregate
SELECT * FROM metrics_availability_1m
WHERE machine_id = '10'
ORDER BY bucket DESC
LIMIT 1;
```

```sql
-- Get recent 1-minute availability buckets for a machine
SELECT *
FROM metrics_availability_1m
WHERE machine_id = '10'
ORDER BY bucket DESC
LIMIT 60;
```

```sql
-- Get average availability per machine over the last hour
SELECT
  machine_id,
  AVG(availability) as avg_availability,
  AVG(execution_time_pct) as avg_execution_time_pct
FROM metrics_availability_1m
WHERE organization_id = 1
  AND bucket >= NOW() - INTERVAL '1 hour'
GROUP BY machine_id
ORDER BY avg_availability DESC;
```

## Known pitfalls / gotchas
- This is a TimescaleDB hypertable partitioned by `sample_time`. Time-series queries should use `sample_time` for best performance.
- `organization_id` and `machine_id` are stored as text, not integers. Joining with `machines` table requires casting or using string values.
- The `labels` JSONB field contains metric-specific data. The structure varies by `metric_name`:
  - For "availability": `{"availability": "0.95"}`
  - For cumulative metrics: `{"poweron_time": "123.45", "cutting_time": "67.89"}`
  - For part count: `{"part_count_lifetime": "45", "part_count_total": "123"}`
- `collected_at` is when the machine measured the value. `received_at` is when the backend inserted it (may be slightly delayed).
- The unique index on `(batch_id, machine_id, metric_name, sample_time)` prevents duplicates. Ensure batch IDs are unique per collection run.
- Raw metrics table grows very quickly. Use materialized views for queries that don't need raw data.
- Materialized views are refreshed automatically by TimescaleDB continuous aggregate policies. Do not manually refresh unless debugging.
- Data retention should be configured in TimescaleDB to prevent unlimited storage growth.

## Change log
- 2026-06-14: Corrected `received_at` nullability, clarified unique index vs. primary key, and removed aggregates not present in migration 0001
- 2026-02-16: Initial documentation created from migration 0001_nostalgic_sabretooth.sql
