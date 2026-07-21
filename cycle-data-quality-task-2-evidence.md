# Cycle Data Quality Task 2 Evidence

## Purpose

This file gives Dev A real database evidence for Task 2: reconstructing cycle boundaries from spindle-state telemetry.

The validation target is:

> For each STANDARD cycle, search forward from the previous accepted boundary and use the first `metrics.spindle_state = 1` sample as the inferred `cycle_start`.

More explicitly, separate the search boundary from the actual inferred cycle start:

- first STANDARD cycle in a production run:
  - search boundary = `production_runs.actual_start_time`
  - preferred actual `cycle_start` = first active spindle sample after `actual_start_time` and before `cycle_end`
  - fallback actual `cycle_start` = `actual_start_time` only if no defensible telemetry signal exists
- later STANDARD cycles:
  - search boundary = previous accepted STANDARD `cycle_end`
  - preferred actual `cycle_start` = first active spindle sample after that previous STANDARD `cycle_end` and before the current `cycle_end`
  - fallback actual `cycle_start` = previous accepted STANDARD `cycle_end` only if no defensible telemetry signal exists

Do not automatically use `actual_start_time` as the first cycle's actual start when spindle evidence exists. Use it as the search floor.

This evidence is intentionally narrow. Do not scan all spindle events for a full run unless there is a specific bounded reason.

## Important DB Mapping

`production_runs`, `scheduled_operations`, and `machines` use numeric IDs.

Raw `metrics` does not use those numeric IDs directly:

- `metrics.organization_id` maps to `organizations.slug`
- `metrics.machine_id` maps to `machines.name`

Example:

| production field | metric field |
|---|---|
| `production_runs.organization_id = 3` | `organizations.slug = cyient` |
| `scheduled_operations.assigned_machine_id = 21` | `machines.name = VMC-23` |
| `scheduled_operations.assigned_machine_id = 22` | `machines.name = VMC-24` |

If the analyzer joins metrics using numeric IDs, it will incorrectly conclude that spindle telemetry is missing.

## Narrow Query Rule

For validation, query spindle telemetry only inside the cycle search window:

```sql
metrics.sample_time >= search_boundary
AND metrics.sample_time <= cycle_end
AND metrics.metric_name = 'spindle_state'
```

For audit context, also fetch:

- nearest spindle-state sample before inferred start
- nearest spindle-state sample after inferred start
- total spindle-state samples in the cycle window
- active spindle-state samples in the cycle window

## Selected Audit Cases

### Case 1: Clean repeatable STANDARD cycles

Use this as the main happy-path validation case.

Run:

- `production_run_id`: `2564`
- organization: `cyient`
- metric machine: `VMC-23`
- part-operation: `61707042AB-M`, operation `40`
- work order: `20047914`
- planned cycle duration: `40 min`
- reported quantity: `15`

Expected behavior:

- Dev A should infer starts from `spindle_state = 1`.
- The first three cycles all have clear prior inactive/non-active spindle samples and following active samples.
- These are good examples for verifying repeated cycle-start reconstruction.

Evidence:

| cycle | previous boundary | cycle end | inferred start | prior spindle sample | following spindle sample | inferred duration sec | notes |
|---:|---|---|---|---|---|---:|---|
| 1 | `2026-07-20T01:40:24.436Z` | `2026-07-20T02:13:33.655Z` | `2026-07-20T01:45:58.670Z` | `2026-07-20T01:45:53.671Z = 0` | `2026-07-20T01:46:03.666Z = 1` | `1655` | Clear transition into active spindle. |
| 2 | `2026-07-20T02:13:33.655Z` | `2026-07-20T03:05:18.668Z` | `2026-07-20T02:15:18.685Z` | `2026-07-20T02:15:13.668Z = 0` | `2026-07-20T02:15:23.725Z = 1` | `3000` | Longer elapsed cycle, but start inference is clear. |
| 3 | `2026-07-20T03:05:18.668Z` | `2026-07-20T03:57:33.665Z` | `2026-07-20T03:34:13.666Z` | `2026-07-20T03:34:08.664Z = 0` | `2026-07-20T03:34:18.662Z = 1` | `1400` | Large idle before spindle start; do not use previous boundary as cycle start. |

Validation expectation:

- Cycle 3 is especially important. The boundary-to-end duration is `3135 sec`, but spindle-inferred duration is `1400 sec`.
- This proves why using previous cycle end directly as cycle start overstates cycle duration.

### Case 2: Quantity mismatch with defensible spindle starts

Use this to prove that quantity mismatch should reduce confidence but should not automatically discard defensible STANDARD cycle boundaries.

Run:

- `production_run_id`: `2502`
- organization: `cyient`
- metric machine: `VMC-24`
- part-operation: `DH70722942-1-MC`, operation `40`
- work order: `20047961`
- planned cycle duration: `45 min`
- reported quantity: `11`
- linked STANDARD cycles in earlier aggregate check: `8`

Evidence:

| cycle | previous boundary | cycle end | inferred start | prior spindle sample | following spindle sample | inferred duration sec |
|---:|---|---|---|---|---|---:|
| 1 | `2026-07-16T17:49:59.272Z` | `2026-07-16T18:32:48.668Z` | `2026-07-16T17:56:23.731Z` | `2026-07-16T17:56:18.667Z = 0` | `2026-07-16T17:56:28.782Z = 1` | `2185` |

Validation expectation:

- Emit/use quantity mismatch as a run-level confidence issue.
- Still allow this individual cycle boundary to be used if no cycle-level invalidity is found.

### Case 3: Large delay before first active spindle

Use this to validate that the analyzer does not equate production run start with cycle start.

Run:

- `production_run_id`: `2532`
- organization: `cyient`
- metric machine: `VMC-21`
- part-operation: `DH756-0275-430-3MC`, operation `30`
- work order: `20048104`
- planned cycle duration: `35 min`
- reported quantity: `4`

Evidence:

| cycle | previous boundary | cycle end | inferred start | idle before spindle sec | inferred duration sec | prior spindle sample | following spindle sample |
|---:|---|---|---|---:|---:|---|---|
| 1 | `2026-07-17T17:09:43.745Z` | `2026-07-17T17:36:13.648Z` | `2026-07-17T17:21:48.653Z` | `725` | `865` | `2026-07-17T17:21:43.642Z = -2` | `2026-07-17T17:21:53.651Z = 1` |

Validation expectation:

- The start should be `2026-07-17T17:21:48.653Z`, not the run start.
- This is a good human-review case because there is a 12-minute gap before active spindle evidence.

### Case 4: Extremely long idle before first active spindle

Use this as an edge case for delayed work after run start.

Run:

- `production_run_id`: `2538`
- organization: `cyient`
- metric machine: `VMC-23`
- part-operation: `61707042AB-M`, operation `40`
- work order: `20047914`
- planned cycle duration: `40 min`
- reported quantity: `8`

Evidence:

| cycle | previous boundary | cycle end | inferred start | idle before spindle sec | boundary-to-end sec | inferred duration sec | prior spindle sample | following spindle sample |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | `2026-07-18T01:20:14.224Z` | `2026-07-18T05:25:18.878Z` | `2026-07-18T04:52:43.687Z` | `12749` | `14705` | `1955` | `2026-07-18T04:52:38.665Z = -1` | `2026-07-18T04:52:48.710Z = 1` |

Validation expectation:

- The analyzer should separate pre-spindle idle/burden from the actual spindle-inferred cycle window.
- This case should be reviewed manually because the run was open for hours before the first active spindle signal.

### Case 5: Suspicious short/impossible STANDARD event

Use this to validate that spindle-start inference alone is not enough to accept a cycle.

Run:

- `production_run_id`: `2394`
- organization: `cyient`
- metric machine: `VMC-24`
- part-operation: `DH70722942-1-MC`, operation `50`
- work order: `20047800`
- planned cycle duration: `200 min`
- reported quantity: `5`

Evidence:

| cycle | previous boundary | cycle end | inferred start | boundary-to-end sec | inferred duration sec | machine cycle time sec | prior spindle sample | following spindle sample |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | `2026-07-13T17:35:27.378Z` | `2026-07-13T17:37:13.667Z` | `2026-07-13T17:35:28.706Z` | `106` | `105` | `6298` | `2026-07-13T17:35:23.670Z = 1` | `2026-07-13T17:35:33.676Z = 1` |

Validation expectation:

- The inferred start is mechanically found, but the cycle should still be flagged as invalid/suspicious.
- `inferred_cycle_duration_sec = 105` is impossible against `machine cycle time sec = 6298` and planned `200 min`.
- This case should produce a cycle-level quality issue, not silently enter STANDARD pace.

### Case 6: First cycle with long run-open interval

Use this to test behavior when the production run was open much earlier than the first accepted part completion.

Run:

- `production_run_id`: `2581`
- organization: `cyient`
- metric machine: `VMC-24`
- part-operation: `DH70722942-1-MC`, operation `40`
- work order: `20047962`
- planned cycle duration: `45 min`
- reported quantity: `7`

Evidence:

| cycle | previous boundary | cycle end | inferred start | idle before spindle sec | boundary-to-end sec | inferred duration sec | prior spindle sample | following spindle sample |
|---:|---|---|---|---:|---:|---:|---|---|
| 1 | `2026-07-20T17:51:08.330Z` | `2026-07-20T21:10:28.653Z` | `2026-07-20T18:06:28.670Z` | `920` | `11960` | `11040` | `2026-07-20T18:06:23.665Z = 0` | `2026-07-20T18:06:33.655Z = -2` |

Validation expectation:

- The algorithm should use first active spindle after the run start.
- The resulting duration is still very long, so later classification/confidence logic should inspect whether this includes downtime, burden, or abnormal interruption.

## Notes for Dev A

### Required output per inferred cycle

For each inferred cycle start, emit enough evidence for Dev B/human review:

```ts
{
  productionRunId,
  cycleIndex,
  searchBoundary,
  searchBoundarySource: "production_runs.actual_start_time" | "previous_accepted_standard_cycle_end",
  cycleEnd,
  inferredCycleStart,
  inferenceSource: "spindle_state",
  firstActiveSpindleValue: 1,
  nearestPriorSpindleSample,
  nearestFollowingSpindleSample,
  totalSpindleSamplesInWindow,
  activeSpindleSamplesInWindow
}
```

### Expected issue behavior

- If a cycle has a valid spindle-inferred start but duration is impossible, emit the cycle-boundary evidence and a cycle-invalidity issue.
- If `spindle_state` is unavailable only after using the correct slug/name mapping, then use fallback logic and emit `spindle_start_inferred_from_fallback` or `no_defensible_cycle_start`.
- Run-level problems like quantity mismatch should reduce confidence but should not automatically discard otherwise defensible cycle-level evidence.

## Query Pattern Used

This is the safe pattern used to collect the above evidence:

```sql
SELECT m.sample_time, m.metric_value
FROM metrics m
WHERE m.organization_id = :organization_slug
  AND m.machine_id = :machine_name
  AND m.metric_name = 'spindle_state'
  AND m.metric_value = 1
  AND m.sample_time >= :search_boundary
  AND m.sample_time <= :cycle_end
ORDER BY m.sample_time ASC
LIMIT 1;
```

Do not query `metrics` by numeric `organization_id` or numeric `machine_id`.

## Fallback Evidence Check: July 21, 2026

Purpose:

- Verify whether non-spindle fallback paths are needed in real data before keeping them in the boundary tool.
- Avoid keeping weak fallback baggage if it does not materially improve coverage.

Scope:

- organization: `cyient`
- `organization_id`: `3`
- sampled windows: latest `3000` linked STANDARD cycle windows over roughly the last `180 days`
- window definition:
  - first STANDARD cycle: `production_runs.actual_start_time` to current `part_events.sample_time`
  - later STANDARD cycles: previous STANDARD `part_events.sample_time` to current `part_events.sample_time`
- metric IDs:
  - `metrics.organization_id = organizations.slug`
  - `metrics.machine_id = machines.name`

Aggregate result:

| evidence path | count |
|---|---:|
| total STANDARD cycle windows checked | 3000 |
| had active `metrics.spindle_state = 1` | 2912 |
| missing active spindle-state evidence | 88 |
| missing spindle-state but `cutting_time` fallback possible | 25 |
| missing spindle-state and `cutting_time`, but `spindle_time` uniquely useful | 0 |
| missing spindle-state, `cutting_time`, and `spindle_time`, but `spindle_speed` uniquely useful | 0 |

Machine-level result:

| machine | windows | had active spindle-state | missing active spindle-state | `cutting_time` fallback possible | `spindle_time` uniquely useful | `spindle_speed` uniquely useful |
|---|---:|---:|---:|---:|---:|---:|
| `VMC-23` | 447 | 425 | 22 | 22 | 0 | 0 |
| `VMC-19` | 21 | 0 | 21 | 0 | 0 | 0 |
| `VMC-24` | 309 | 306 | 3 | 3 | 0 | 0 |
| all other sampled machines | 2223 | 2223 | 0 | 0 | 0 | 0 |

VMC-19 note:

- The sampled `VMC-19` windows had no active spindle-state evidence, no `cutting_time`, no uniquely useful `spindle_time`, no uniquely useful `spindle_speed`, and no active availability evidence.
- Most of those windows could only fall back to `sample_time - cycle_time`.

Decision:

- Keep the fallback chain narrow:
  1. `metrics.spindle_state = 1`
  2. `cutting_time` counter movement
  3. `sample_time - cycle_time`
  4. search boundary
- Remove fallback usage of:
  - `spindle_time`
  - `spindle_speed`
  - `availability = ACTIVE`
- Keep spindle telemetry scoped to boundary reconstruction. The burden classifier should not query the full run window for spindle samples; if burden separation forces a later pace start, it should use the burden boundary as `search_boundary` fallback and emit reduced-confidence metadata.

Reason:

- Recent real data already has active spindle-state coverage for about `97%` of sampled cycle windows.
- `cutting_time` covers the observed missing-spindle cases where another telemetry fallback helps.
- `spindle_time` and `spindle_speed` added no unique fallback coverage in the sampled real data.
- Removing them reduces conceptual confusion and avoids weak starts from signals that are not needed for current evidence coverage.
