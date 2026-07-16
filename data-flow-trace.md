# Data Flow Trace — Plan / Run / Observe

A real end-to-end trace of work order `20047812` through the Ultron/MachineZen database,
from ERP import to shop-floor telemetry.

---

## Table Landscape

| Layer | Table | Rows (prod) | Role |
|---|---|---|---|
| **Plan** | `scheduled_operations` | 797 | ERP-imported work orders |
| | `shifts` | 7 | Work shift definitions (First/Second/Third) |
| | `shift_breaks` | 0 | Break times within shifts (unused) |
| | `machine_unavailabilities` | 17 | Planned machine downtime |
| **Run** | `production_runs` | 2,097 | Active production jobs |
| | `production_time_logs` | 2,229 | Granular session tracking |
| | `downtime_events` | 36,915 | Machine stoppages |
| **Observe** | `metrics` | 376M | Raw CNC telemetry (TimescaleDB hypertable) |
| | `part_events` | 365,885 | Enriched part milestones |
| | `machine_events` | 114 | Real-time signals for dashboards |
| | `downtime_reasons` | 57 | Predefined loss categories |

---

## The 12 Edges (from the Graph)

### Plan → Run
1. **`scheduled_operations → production_runs`** — operator starts a released order
2. **`machine_unavailabilities → scheduled_operations`** — outages constrain scheduling

### Run Internal
3. **`production_runs → production_time_logs`** — run segmented into sessions
4. **`production_runs → downtime_events`** — interruptions attached to runs
5. **`downtime_reasons → downtime_events`** — coded loss reasons

### Observe → Run
6. **`metrics → downtime_events`** — auto-detection of machine stops
7. **`metrics → machine_events`** — telemetry becomes operator-visible signals
8. **`metrics → part_events`** — raw samples become production evidence
9. **`production_runs → part_events`** — telemetry tied to the executing job
10. **`part_events → machine_events`** — milestones surface as notifications

### Plan Framing Run
11. **`shifts → production_time_logs`** — distinguish productive time from off-hours
12. **`shift_breaks → production_time_logs`** — planned pauses vs execution failure

---

## Full Trace: WO-20047812, Part `DH56276437-003-MC`

### Step 1 — PLAN: Scheduled Operations

The work order arrives from ERP with 5 milling operations:

| Op | Machine | Target Qty | Status |
|---|---|---|---|
| 30 | VMC-18 | 25 | COMPLETED |
| 40 | VMC-20 | 5 | COMPLETED |
| 50 | VMC-23 | 6 | RELEASED |
| 60 | VMC-20 | 6 | RELEASED (active) |
| 70 | VMC-25 | 6 | RELEASED |

Key: `(work_order_ref, part_no, operation_number, organization_id)` is the unique key.
Each row is assigned to a machine. Note: target quantities vary per operation — they are not uniform.

> **⚠️ Data quality issue**: The same WO has rows with part number typos
> (`DH56276437-03-MC`, `DH56276437-003-M`) — these bypass the unique constraint
> and duplicate operation 40.

---

### Step 2 — RUN: Production Execution

Operators start work on released operations. Each operator session creates a new
`production_run` row, and exactly one `production_time_log` per run.

#### Op 30 on VMC-18 — 25 units, 3 days, 6 runs

```
Run 2105  Yashwanth   1 unit   (381 min)  10:42–17:03 Jul 4
Run 2109  Mahesh      0        (1991 min)  17:03–02:13 Jul 4–6
Run 2122  Yashwanth   13 units (416 min)  02:13–09:09 Jul 6
Run 2134  Mahesh      0        (472 min)  09:09–17:01 Jul 6
Run 2144  Mohanraj    0        (474 min)  17:01–00:54 Jul 6–7
Run 2156  Yashwanth   11 units (258 min)  00:54–05:12 Jul 7
                                            ─────────────
                                            25 total ✓
```

#### Op 40 on VMC-20 — 5 units, 2 days, 7 runs

```
Run 2129  Sundar     1 unit   (434 min)  02:18–09:32 Jul 6
Run 2136  Varun L    0        (474 min)  09:32–17:06 Jul 6
Run 2146  Sachin     0        (470 min)  17:06–00:56 Jul 6–7
Run 2158  Rakesh KP  0        (590 min)  00:56–11:45 Jul 7
Run 2178  Varun L    0        (321 min)  11:45–17:06 Jul 7
Run 2189  Sachin     3 units  (496 min)  17:06–01:22 Jul 7–8
Run 2199  Rakesh KP  1 unit   (266 min)  01:22–05:48 Jul 8
                                            ─────────────
                                            5 total ✓
```

#### Op 60 on VMC-20 — ACTIVE

```
Run 2407  Varun L  4/6 units, started Jul 14 01:30 UTC, still active
```

**Data quality note**: Every `production_time_log` has `spindle_time_minutes = duration_minutes`.
This means the system counts every second of operator presence as spindle runtime — likely incorrect.

---

### Step 3 — OBSERVE: Machine Telemetry

The observe layer has two parallel jobs: celebrate completions and flag interruptions.

#### Op 40 on VMC-20 — Full Telemetry Available

**Raw metrics** (16.8M rows for VMC-20): sampled every ~5 seconds from the CNC controller:

```
sample_time         | metric_name         | value
2026-07-06 02:18:03 | availability        | 1
2026-07-06 02:18:03 | spindle_state       | 1
2026-07-06 02:18:03 | part_count_total    | 1989
2026-07-06 02:18:03 | cycle_time          | 3557.8
2026-07-06 02:18:03 | cutting_time        | 4914300
```

**Part events** (enriched from raw metrics): periodic snapshots of the machine's cumulative part counter, enriched with business context:

```
sample_time         | part_count | cycle_time | run_id | classification
2026-07-07 10:29    | 1990       | 458.7s     | 2158   | REWORK
2026-07-07 10:36    | 1991       | 369.3s     | 2158   | REWORK
2026-07-07 11:46    | 1992       | 371.6s     | 2178   | REWORK
2026-07-07 21:10    | 1993       | 864.5s     | 2189   | STANDARD
2026-07-08 01:00    | 1994       | 12608.2s   | 2189   | STANDARD
2026-07-08 05:48    | 1995       | 9904.4s    | 2199   | STANDARD
```

Note: `part_count` is the **cumulative machine counter** (1989→1995), not per-part. Only 6 snapshots across 7 runs — roughly one event per run, not one per part. The per-part counting lives in `production_time_logs.quantity_in_session` (operator-reported).

**Downtime events** (auto-detected from metrics): 10 events during run 2129's first few hours:

```
start_time          | end_time          | reason     | source
2026-07-06 03:57    | 04:16             | Feed_hold  | auto
2026-07-06 04:17    | 04:21             | Stopped    | auto
2026-07-06 04:22    | 04:29             | Stopped    | auto
2026-07-06 04:58    | 05:01             | Feed_hold  | auto
2026-07-06 05:06    | 05:44             | Feed_hold  | auto
...
```

These are quick interruptions (1–40 minutes each), all auto-detected from raw CNC controller states.

**Machine events** (signal to dashboards):

```
PRODUCTION_COMPLETED: "20047812, DH56276437-003-M, 40, Produced Quantity: 5"
```

This is the milestone that fires when the operation is done. Supervisors see it via WebSocket.

#### Op 60 on VMC-20 — Streaming Now

```
metrics @ 08:38 UTC:   availability=2 (inactive), spindle_state=0, part_count=2014
part_events:           part_count 2014, cycle_time=82.6s, run_id=2407, REWORK
downtime_events:       Ready @ 08:33 (still active), 4 prior stops this hour
```

#### Op 30 on VMC-18 — Zero Telemetry

| Source | Rows |
|---|---|
| `part_events` | 0 |
| `metrics` | 0 |
| `downtime_events` | 18 (FK via machines.id=24 works, no metrics backing) |

VMC-18 has no data collector sending telemetry. Everything we know about its 25 parts comes
from what operators manually reported. No machine-level evidence exists.

---

## What Connects and What Doesn't

### ✅ Solid Connections

| Edge | Status |
|---|---|
| `scheduled_operations → production_runs` | All 2,097 runs have valid FK |
| `production_runs → production_time_logs` | 1:1 match, every run has a log |
| `metrics → part_events` | Enrichment pipeline working |
| `metrics → downtime_events` | 36,748 auto events detected |
| `downtime_reasons → downtime_events` | 85% of events have a reason |
| `part_events → machine_events` | PRODUCTION_COMPLETED signals firing |

### ⚠️ Broken or Weak

| Edge | Reality |
|---|---|
| `production_runs → downtime_events` | **0 of 36,915** have `production_run_id` set. Can't answer "which run did this stop hurt?" |
| `production_runs → part_events` | **10,049 of 365,885 (2.7%)** have `production_run_id`. Most parts aren't attributed to a run. |
| `shifts → production_time_logs` | 7 shifts exist, but `shift_breaks` is empty — no break framing possible |
| `machine_unavailabilities → scheduled_operations` | Only 1 machine has unavailability data (DMG-010, 17 days in April). Dormant for most machines. |

### 🔀 ID Mismatch

`machines.id` is integer (1–36), but `metrics.machine_id` and `part_events.machine_id` are
**text** matching `machines.name` (e.g., "VMC-20"). No FK enforcement — joins require
string matching. 23 of 36 machines have telemetry; 13 have none.

---

## The Story in Plain Words

A factory receives work order `20047812` from their ERP: produce part
`DH56276437-003-MC` through 5 milling operations, each assigned to a specific
machine on the floor. This is the **plan** layer.

Once released, operators start executing. Op 30 on VMC-18 runs across 3 days with
5 operators swapping shifts — Yashwanth starts, Mahesh takes the night shift,
Yashwanth returns, Mohanraj fills in, until 25 parts are done. Op 40 on VMC-20
follows with 7 runs across 5 operators over 2 days for 5 units. Op 60 is still
**actively running right now** on VMC-20 with 4 of 6 done. This is the **run** layer.

The **observe** layer — actual machine telemetry — tells a richer story. VMC-20's
collector streams metrics every 5 seconds. This gets enriched into part events
linking parts back to specific runs, and auto-detects machine stops. But VMC-18,
despite producing 25 parts, has **zero telemetry** — no collector is sending data.

And the two most important Run→Observe bridges are broken: downtime events are
never linked to the production run they interrupted, and most part events are not
attributed to any run. The machine telemetry and the operator execution layer are
mostly isolated from each other.

---

## How to Query This Yourself

```bash
export PGHOST=db.mexotech.app PGPORT=5432 PGUSER=mzagent_ro \
       PGPASSWORD="K7#mP9x!Q2vR" PGDATABASE=machinezen PGSSLMODE=disable

# Trace a work order through the full pipeline
psql -c "
SELECT 'PLAN' as layer, so.id, so.operation_number, so.operation_name,
       so.status, so.target_quantity, so.assigned_machine_id,
       NULL as run_id, NULL as run_status, NULL as operator, NULL as qty_produced
FROM scheduled_operations so
WHERE so.work_order_ref = '20047812' AND so.part_no = 'DH56276437-003-MC'
UNION ALL
SELECT 'RUN', so.id, so.operation_number, so.operation_name,
       pr.status, so.target_quantity, so.assigned_machine_id,
       pr.id, pr.status, u.name, pr.quantity_produced
FROM production_runs pr
JOIN scheduled_operations so ON pr.scheduled_operation_id = so.id
LEFT JOIN users u ON pr.operator_id = u.id
WHERE so.work_order_ref = '20047812' AND so.part_no = 'DH56276437-003-MC'
ORDER BY operation_number, layer, run_id;
"

# Check how many part_events link to specific runs
psql -c "
SELECT pe.production_run_id, count(*) as part_events, min(sample_time), max(sample_time)
FROM part_events pe
WHERE pe.production_run_id IN (2129,2136,2146,2158,2178,2189,2199)
GROUP BY pe.production_run_id;
"
```
