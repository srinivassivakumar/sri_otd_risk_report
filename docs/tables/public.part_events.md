# public.part_events

## Purpose
- **What it represents:** Granular production part data collected from machines. Each row records part count, cycle time, spindle/cutting/power-on time, and production context (work order, operation, run) at a specific sample time.
- **Primary users/consumers:** Production operators, supervisors, cycle analysis reports, machine monitoring dashboards, and analytics pipelines.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/part-events.ts`

## Grain
One row per machine per sample time, capturing part-production telemetry for that instant.

## Keys & relationships
- **Primary key:** Composite logical key `(organization_id, machine_id, sample_time)` enforced by unique index.
- **Foreign keys:**
  - `production_run_id` → `production_runs.id` (logical, not enforced in schema)
  - `scheduled_operation_id` → `scheduled_operations.id` (logical, not enforced in schema)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** None
- **Notes:** Contains only machine/production telemetry. No personal data.

## Freshness & SLAs
- **Update mode:** streaming
- **Schedule:** Records are inserted continuously as part data is collected from machines.
- **Expected freshness:** Near real-time (within seconds to minutes of collection)
- **Retention:** TBD

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| sample_time | timestamp with timezone | No | | Timestamp of the part-event sample (part of logical PK) |
| organization_id | text | No | | Organization identifier (tenant isolation, text to align with metrics collection) |
| machine_id | text | No | | Machine identifier (text to align with metrics collection) |
| controller_type | text | No | | Type of CNC controller producing the data (e.g., "Fanuc", "Siemens") |
| part_count | bigint | No | | Total parts counted by the machine at sample time |
| cycle_time | double precision | Yes | | Time in seconds to complete the last part cycle |
| spindle_time | bigint | Yes | | Cumulative spindle-on time (machine-native units) |
| poweron_time | bigint | Yes | | Cumulative machine power-on time (machine-native units) |
| cutting_time | bigint | Yes | | Cumulative cutting time (machine-native units) |
| spindle_time_diff | bigint | Yes | | Difference in spindle time since previous sample |
| poweron_time_diff | bigint | Yes | | Difference in power-on time since previous sample |
| cutting_time_diff | bigint | Yes | | Difference in cutting time since previous sample |
| spindle_efficiency | double precision | Yes | | Calculated spindle efficiency ratio |
| scheduled_operation_id | integer | Yes | | Related scheduled operation / work order |
| production_run_id | integer | Yes | | Related active production run |
| work_order_ref | text | Yes | | Work order reference from ERP |
| part_no | text | Yes | | Part number being produced |
| operation_number | integer | Yes | | Operation sequence number |
| operation_name | text | Yes | | Human-readable operation name |
| target_quantity | integer | Yes | | Planned production quantity |
| estimated_cycle_time_minutes | integer | Yes | | Expected cycle time in minutes |
| classification | part_event_classification enum | No | 'STANDARD' | Classification of the part: 'STANDARD' or 'REWORK' |
| classification_reason | text | No | 'Standard classification' | Reason for the classification |
| received_at | timestamp with timezone | No | now() | Timestamp when the event was received by the backend |

## Constraints & indexes
- Constraints:
  - Logical primary key enforced by `uq_part_events_org_machine_time` unique index on `(organization_id, machine_id, sample_time)`
- Indexes:
  - `idx_part_events_machine_time` on `(organization_id, machine_id, sample_time DESC)` for machine time-series queries
  - `idx_part_events_org_time` on `(organization_id, sample_time DESC)` for organization-scoped recent samples
  - `idx_part_events_org_sample_time` on `(organization_id, sample_time)` for range scans
  - `idx_part_events_production_run` on `production_run_id` for run-linked queries
  - `uq_part_events_org_machine_time` unique index on `(organization_id, machine_id, sample_time)` prevents duplicate samples

## Common queries
```sql
-- Get latest part events for a machine
SELECT *
FROM part_events
WHERE organization_id = '1' AND machine_id = '10'
ORDER BY sample_time DESC
LIMIT 10;
```

```sql
-- Get part count and cycle time for a production run
SELECT
  sample_time,
  part_count,
  cycle_time,
  classification
FROM part_events
WHERE production_run_id = 100
ORDER BY sample_time;
```

```sql
-- Standard vs rework parts per work order
SELECT
  work_order_ref,
  classification,
  COUNT(*) as part_count,
  AVG(cycle_time) as avg_cycle_time
FROM part_events
WHERE organization_id = '1'
  AND work_order_ref = 'WO-12345'
GROUP BY work_order_ref, classification;
```

## Known pitfalls / gotchas
- `organization_id` and `machine_id` are stored as text to stay consistent with the `metrics` table, even though `machines` and `organizations` use integer IDs. Joins may require casting or matching string values.
- `sample_time` is the time-series key; queries should filter or order by it for best performance.
- Classification is updatable via `PATCH /api/part-events/:machineId/:sampleTime` (Cell Leader or higher). Always record a meaningful `classification_reason`.
- Diffs (`spindle_time_diff`, etc.) are derived from consecutive samples. Gaps in collection can produce large or zero diffs.
- The unique index prevents reprocessing the same machine/time combination. Ensure collectors do not emit duplicate timestamps.

## Change log
- 2026-06-14: Initial documentation created from Drizzle schema
