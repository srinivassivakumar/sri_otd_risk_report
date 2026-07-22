# Cycle Data Quality Improvisation Log

This file records approved changes, validation results, and decisions made while integrating the cycle data-quality stages with run-cycle analysis.

## 2026-07-21: Initial Pipeline Refactor

### Request and approval

- Review the cycle data-quality stages against the real database.
- Use the exact part `DH756-0275-430-3MC`, work order `20048104`, and operations 20 and 30 as validation data.
- Make the stages reuse queried evidence instead of independently reloading it.

### Changes completed

- Added `tools/cycleQualityPipeline.ts`.
- The pipeline loads target and historical run metadata in bulk.
- Part events are loaded in one batched query.
- Metrics are loaded once for the combined machine/time range.
- Downtime events and overlapping runs are loaded in bulk.
- Boundary reconstruction, burden classification, and historical baseline calculation run in memory from the shared evidence.
- Updated `scripts/auditCycleDataQualityStages.ts` to use the shared pipeline.
- Exported the pure-stage input types needed by the pipeline.
- Kept the existing public tool contracts unchanged.
- Separated audit issue counts by boundary, burden, and baseline source.

### Real database validation

Part: `DH756-0275-430-3MC`

Work order: `20048104`

Organization: `cyient` (`organizationId=3`)

Op 20, run `2500`:

- 1 STANDARD event.
- 1 accepted spindle-inferred cycle.
- Cycle duration: `18,545s`.
- No rework events.
- Historical confidence: low because there were no usable prior STANDARD runs.

Op 30, run `2532`:

- 2 STANDARD events.
- 2 accepted spindle-inferred cycles.
- Cycle durations: `865s` and `12,745s`.
- 1 rework event.
- 15 ambiguous downtime linkage issues.
- Historical median: `4,826.25s`.
- Historical confidence: low because history was insufficient and variable.

The new pipeline reproduced the previous per-stage results for both runs.

### Performance validation

- Op 20 run `2500`: approximately `5.1s` total.
- Op 30 run `2532`: approximately `4.0s` total.
- The pipeline performs approximately seven database queries per audit, followed by in-memory stage processing.

### Decision

Five seconds is acceptable for now. Do not optimize further until a real use case requires it.

The new pipeline loads telemetry in bulk and finds the earliest spindle-state sample in memory. The legacy standalone boundary tool still uses SQL `MIN(sample_time)`; it is not the path used by the new audit pipeline.

### Validation completed

- Typecheck passes.
- Focused pure tests pass: `32 pass`, `0 fail`.
- Real database validation passes for Op 20 run `2500` and Op 30 run `2532`.

## 2026-07-21: Specification Verification Through Stage 4

### Verified as satisfied

- Stage 1 issue model exists with structured codes, severity, scope, confidence impact, analysis effect, business meaning, and evidence payloads.
- Stage 2 reconstructs cycle starts from the first active spindle-state signal after the previous accepted boundary.
- Stage 2 preserves the previous accepted boundary when a cycle is rejected.
- Stage 2 exposes inference source, fallback source, accepted status, duration, and cycle issues.
- Stage 3 separates accepted STANDARD cycles, invalid cycles, setup warmup candidates, inter-cycle warmup candidates, rework burden, and unclassified short-cycle burden.
- Stage 3 uses the full reconstructed elapsed duration rather than machine cycle time alone.
- Stage 4 computes per-run medians, historical median, variation, usable history counts, confidence score, confidence label, and confidence factors.
- The evidence rule is followed: valid cycles are retained while affected cycles and run-level confidence are handled separately.
- The shared pipeline feeds Stage 2 into Stage 3 and feeds historical classified results into Stage 4 without re-querying per stage.

### Partial or missing requirements

- The pipeline does not emit `manual_output_without_cycle_evidence` or `no_linked_standard_cycles_for_positive_output`. Real run `2537` demonstrated this gap: it had positive output and no STANDARD cycles, but no corresponding high-severity issue was emitted.
- `cycle_time_null_or_nonpositive` is defined but not emitted when a part event has a null or non-positive machine cycle time.
- `no_defensible_cycle_start` is defined but the current fallback chain always produces a search-boundary start instead of blocking when no evidence exists.
- The implemented fallback chain supports spindle state, cutting movement, logged cycle time, and search boundary. Execution/running and availability signals are not currently implemented.
- Severe quantity mismatch and possible multi-part-cycle detection are defined but not implemented.
- Stage 3 compares short cycles with the planned duration only. The Stage 4 historical baseline is not fed back into Stage 3 for suspicious-cycle comparison, so the spec requirement to compare against both planned and historical baselines is not complete.
- Downtime overlap is inferred and flagged, but the optional dominant-overlap handling is not implemented.

### Conclusion

The shared evidence pipeline and the core deterministic work for stages 1-4 are working and validated against real data. The pipeline should not yet be marked fully specification-complete. The next functional changes should implement the missing issue emissions and historical-baseline input to classification before moving to planning realism or agent narrative integration.

## Next approved change

Append the next change here only after it is explicitly approved, implemented, and tested.

## 2026-07-22: Closed Stage 1-4 Specification Gaps

### Changes completed

- Added strict pipeline handling for missing or non-positive machine cycle time.
- Added strict `no_defensible_cycle_start` handling when no telemetry or logged cycle-time fallback exists.
- Added execution/running-state and availability fallback signals.
- Added `no_linked_standard_cycles_for_positive_output`.
- Added `manual_output_without_cycle_evidence` from production time logs.
- Added `duration_equals_spindle_time_logging_artifact` from production time logs.
- Added bulk detection for part events missing production-run or scheduled-operation links.
- Added severe quantity mismatch detection for materially divergent output and accepted cycle counts.
- Added historical-baseline-aware short-cycle classification using a preliminary history pass followed by final classification.
- Added possible stable multi-part-cycle detection requiring repeated non-1:1 evidence.
- Added regression tests for strict fallback handling, execution/availability signals, missing cycle time, and historical-baseline comparison.

### Validation

- Typecheck passes.
- Focused tests pass: `36 pass`, `0 fail`.
- Op 20 run `2500` still reconstructs its defensible spindle cycle at `18,545s`.
- Op 30 run `2532` uses the historical baseline and excludes the `865s` cycle as unclassified short burden while retaining the `12,745s` cycle.
- Op 30 run `2537` emits `no_linked_standard_cycles_for_positive_output` and `manual_output_without_cycle_evidence`; all seven events remain classified as rework.

### Current status

Stages 1-4 now satisfy the reviewed specification requirements in the canonical shared pipeline. Planning realism, active finish prediction, and run-cycle skill integration remain future stages.

## 2026-07-22: Run Start Versus Calculated Cycle Start

Compared the pipeline's calculated cycle starts with `production_runs.actual_start_time` using the real database.

Op 20, run `2500`:

- Run actual start: `2026-07-16T17:49:28.520Z`
- Calculated first cycle start: `2026-07-16T18:24:33.619Z`
- Difference: `2,105.099s` (`35m 5.099s`)
- Inference: spindle state

Op 30, run `2532`:

- Run actual start: `2026-07-17T17:09:43.745Z`
- Calculated first cycle start: `2026-07-17T17:21:48.653Z`
- Difference: `724.908s` (`12m 4.908s`)
- Inference: spindle state
- Second cycle start: `2026-07-17T18:02:23.619Z`
- Second cycle offset from run actual start: `3,159.874s` (`52m 39.874s`)
- Gap from previous accepted cycle end to second cycle start: `1,569.971s` (`26m 9.971s`)

Interpretation: the run-level actual start precedes the first defensible spindle-active cycle. The difference is measurable pre-cycle/setup/waiting burden and should not be treated as a boundary inference error without additional evidence.

### Evidence explaining the gaps

Run `2500`:

- The first calculated spindle start is `18:24:33.619Z`.
- An unlinked `Ready` downtime event runs until `18:24:00Z`, immediately before that spindle start.
- The time log reports `406` minutes total, `264` spindle minutes, and `142` actual downtime minutes.

Run `2532`:

- An unlinked `Optional_stop` event runs from `16:56:00Z` to `17:21:00Z`, immediately before the first calculated spindle start at `17:21:48.653Z`.
- An unlinked `Ready` event runs from `17:36:00Z` to `18:06:00Z`, covering the `26m 9.971s` gap between the first cycle end and second cycle start.
- The time log reports `490` minutes total, `227` spindle minutes, and `263` actual downtime minutes.
- The later REWORK event occurs at `01:14:08.650Z`, after the two STANDARD cycles, so it does not explain the second-cycle start gap.

The downtime records have no direct production-run link and overlap multiple machine runs, so the pipeline correctly flags them as ambiguous instead of assigning them as definitive causes.

### Screenshot reconciliation

The screenshots use IST while database timestamps are UTC:

- Image 2 production run: `23:19 IST` to `06:05 IST` equals `17:49Z` to `00:35Z` for run `2500`.
- Image 2 totals match the database time log exactly: `6h 46m` total, `4h 24m` spindle, `2h 22m` downtime, quantity `5`.
- Image 1's long `Ready` event from `17:55 IST` to `23:54 IST` corresponds to `12:25Z` to `18:24Z`.
- The production run begins at `23:19 IST`, so only the `23:19–23:54` portion of that event overlaps the run.
- The calculated first spindle start is `23:54:33 IST`, immediately after that `Ready` event.

The UI displays the full raw downtime event duration, while the production time log reports the run-level overlap. The full `5h 59m` row should therefore not be attributed entirely to this production run.

## 2026-07-22: Cycle-Level Verification - Op 20 Cycle 1

Run: `2500`

- Run actual start / previous boundary: `2026-07-16T17:49:28.520Z`
- Raw STANDARD event: part count `516`, end `2026-07-16T23:33:38.623Z`
- First active spindle sample: `2026-07-16T18:24:33.619Z`, status `OK`
- Calculated cycle start: `2026-07-16T18:24:33.619Z`
- Calculated cycle end: `2026-07-16T23:33:38.623Z`
- Manual duration calculation: `18,545.004s`, rounded output `18,545s`
- Machine-reported `part_events.cycle_time`: `11,950.4s`
- Boundary inference: spindle state
- Accepted: yes
- Cycle issues: none

Conclusion: the calculated full elapsed cycle duration is correct. The machine-reported cycle time is a separate machine/controller duration and is not being incorrectly used as the full elapsed cycle duration.

## 2026-07-22: UI Comparison for Op 20 and Op 30

### Confirmed matches

- The UI identifies the same work order `20048104`, part `DH756-0275-430-3MC`, and machine `VMC-21`.
- The UI's detailed raw STANDARD rows match the database part events:
	- Op 20: `3h 19m 10s`, matching `11,950.4s`.
	- Op 30: `3h 02m 51s`, matching `10,971.472s`.
- The report showing two STANDARD cycles and total raw cycle time `6h 22m 02s` matches the sum of those two raw machine cycle times.
- The Op 20 production time-log summary matches the database: `6h 46m` total, `4h 24m` spindle, `2h 22m` downtime, quantity `5`.
- The Op 30 production time-log summary matches the two relevant runs: `13h 56m` total, `6h 10m` spindle/cycle summary, and `5` reported output across the sessions.

### Boundary discrepancy requiring a decision

The existing UI per-cycle breakdown does not use the new pipeline's strict accepted-boundary rule:

- For Op 30 cycle 1, the UI shows no start and a `26m 34s` duration, which appears to measure from run/session start to the part-event end.
- The pipeline uses the first spindle start at `22:51:48.653 IST` and calculates `14m 25s` of elapsed cycle duration.
- For Op 30 cycle 2, the UI shows start `22:58:32 IST` and end `03:04:48 IST`, which overlaps the first cycle ending at `23:06:13 IST`.
- The pipeline starts the second search after the previous accepted cycle end and calculates the second spindle start at `23:32:23.619 IST`, with `3h 32m 25s` elapsed duration.

The raw data is consistent, but the UI and quality pipeline are measuring different concepts. Before changing the pipeline, decide whether `cycle_duration` should mean:

1. strict spindle-to-part-event elapsed time, as the current quality pipeline calculates; or
2. full boundary-to-part-event elapsed time including pre-cycle waiting/setup burden, as the UI appears to display.

The analysis specification says the full duration includes pre-cycle burden while also requiring spindle telemetry for the inferred cycle start. This needs to be resolved explicitly before treating the UI values as a regression target.
