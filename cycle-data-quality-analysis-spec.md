# Cycle Data Quality Analysis Spec

## Purpose

Production analysis must not treat all collected data as equally reliable. The data combines machine telemetry with human-in-the-loop production reporting, so it can contain missing run associations, late/manual quantity entry, short non-production spindle activity, unlinked downtime, and inconsistent cycle evidence.

The goal of this design is to let the agent do two things at the same time:

- produce better cycle-duration and finish-time analysis despite imperfect data
- clearly flag the exact data issues that reduce confidence, so supervisors can understand and eventually correct them

The agent should avoid generic explanations like “data quality issue.” It should identify the specific inconsistency, explain its business impact, and state how it affected the analysis.

## Core Definitions

### Machine cycle time

`machine_cycle_time` is the machine/controller-reported cycle or cutting duration for a part event.

In current data this is primarily represented by:

- `part_events.cycle_time`
- unit: seconds

This is not the same as full production elapsed time. It should not be used alone as the total time required to produce a part.

### Cycle duration

`cycle_duration` is the full elapsed duration attributable to one accepted STANDARD produced part.

It includes:

- pre-cycle burden after the previous accepted boundary
- load/unload or operator handling time
- waiting/restart time
- actual spindle/cutting time
- intra-cycle stoppage or interruption

It should be calculated from defensible cycle boundaries, not only from `part_events.cycle_time`.

### Cycle start

`cycle_start` should be inferred from spindle telemetry.

The preferred rule is:

> Search forward from the previous accepted cycle boundary and use the first active spindle event as the cycle start.

Primary signal:

- `metrics.metric_name = 'spindle_state'`
- active when `metric_value = 1`

Fallback signals may be used only when spindle-state evidence is unavailable, and should reduce confidence:

1. cutting-active or cutting counter movement
2. execution/running signal if available
3. `availability = ACTIVE`
4. logged `sample_time - cycle_time`

The fallback used should be visible in the evidence/confidence explanation.

### Cycle end

`cycle_end` is the accepted part completion timestamp, normally:

- `part_events.sample_time`

If the part event itself is not defensible, the cycle should not be treated as a reliable STANDARD cycle.

### Previous accepted boundary

For the first accepted STANDARD cycle, the previous boundary is the production run/session start.

For later accepted STANDARD cycles, the previous boundary is the previous accepted STANDARD cycle end.

Rework, setup warmup, and invalid short events between accepted STANDARD cycles should not be silently absorbed into the next STANDARD cycle. They should be classified separately as burden or data-quality evidence.

## Baseline Strategy

Suspicious cycle duration should be compared against both:

- planned cycle duration from `estimated_cycle_time_minutes`
- historical full cycle duration for the same `part_no + operation_number`

Historical evidence should be preferred when enough comparable history exists, because planned values can be optimistic or stale.

History thresholds:

- `0` comparable prior runs: no historical baseline; use plan/current data only; low confidence
- `1–2` comparable prior runs: weak history
- `3–4` comparable prior runs with defensible STANDARD cycle-duration evidence: usable history
- `5+` comparable prior runs with defensible STANDARD cycle-duration evidence: strong history

Confidence still depends on variation and data-quality penalties.

## Short or Impossible Cycle Rules

Cycle-duration checks should operate on full `cycle_duration`, not just machine cutting time.

Initial thresholds:

- hard invalid: `cycle_duration <= 0`
- suspicious short: `cycle_duration < 25%` of baseline
- very suspicious: `cycle_duration < 10%` of baseline
- short setup/warmup candidate: spindle-active time around 1 minute with tolerance, and materially tiny relative to the planned cycle duration, only when supported by context

For spindle warmup rejection, use both checks together:

- spindle-active time is approximately 1 minute, using `1 minute ± 20%` as the initial band, meaning roughly `48–72 seconds`
- the same spindle-active time is also `< 5%` of the planned cycle duration

This prevents short planned operations from being misclassified. For example, if the planned cycle duration is 2 minutes, a 1-minute spindle event is 50% of planned time, so it should not be rejected as spindle warmup on duration alone.

Duration alone is not enough to classify a cycle as warmup/setup. The agent must use context.

Useful context:

- occurs before the first normal production cycle
- occurs between accepted STANDARD cycles
- no corresponding manual quantity increase
- part count does not advance as expected
- explicitly classified as `REWORK`
- repeated short cluster near setup/startup
- brief spindle/cutting activity without normal production pattern

Suggested classifications:

- `setup_warmup_candidate`
- `inter_cycle_warmup_candidate`
- `rework_burden`
- `invalid_short_standard_cycle`

Warmup/setup/rework-like events should be excluded from STANDARD production pace, but their elapsed time should remain in the run as separately classified burden.

## Quantity and Cycle Count Principle

For now, assume:

> `1 STANDARD cycle = 1 produced part`

There is no explicit schema field for `parts_per_cycle`, fixture count, cavity count, or quantity-per-cycle multiplier.

If `quantity_produced != STANDARD cycle count`, this should be treated as a data-quality issue, but not as operator blame.

Business-facing explanation:

> The reported output does not match the machine cycle evidence. The run shows 25 completed parts but only 19 linked standard production cycles, so cycle-based estimates should be treated with reduced confidence.

If future data shows a stable repeated non-1:1 ratio for a part-operation, classify it as:

- `possible_multi_part_cycle_needs_confirmation`

Do not automatically treat it as valid master data unless explicitly configured or confirmed.

## Manual Quantity vs Machine Evidence

Manual operator/supervisor quantity should be treated as the business-reported output.

Machine STANDARD cycles should be treated as telemetry evidence for pace and cycle duration.

If they disagree:

- do not overwrite either source mentally
- use manual quantity for remaining quantity/business progress
- use machine cycles for pace only when the cycles are defensible
- reduce confidence
- explain that reported output and machine cycle evidence disagree

## Downtime Association

Downtime events can have `production_run_id = null`.

The analysis should infer associations by machine and time overlap without writing back to the database.

Rules:

- If a null-run downtime event overlaps exactly one production run on the same machine, treat it as associated for analysis and flag `downtime_missing_run_link`.
- If it overlaps multiple runs, flag `downtime_ambiguous_run_link`.
- If there is a clearly dominant overlap, it may be used for analysis with reduced confidence.
- If no clear association exists, do not force the downtime into a run.

The agent should note that multiple overlapping runs on one machine are themselves worth investigating. This may indicate run lifecycle issues, paused/split-run modeling, or overlapping production records.

## Data-Quality Issue Taxonomy

Severity should mean analysis impact, not blame or operational seriousness.

### Critical

Critical issues make a specific cycle unusable or make a direct calculation impossible.

Examples:

- `cycle_duration_nonpositive`
- `cycle_time_null_or_nonpositive`
- `cycle_start_after_cycle_end`
- `missing_cycle_end`
- `no_defensible_cycle_start`

Impact:

- exclude the affected cycle from cycle-duration baseline
- do not use it for finish-time pace

### High

High issues materially weaken run-level interpretation but may still allow valid STANDARD cycles to be used.

Examples:

- `manual_output_without_cycle_evidence`
- `no_linked_standard_cycles_for_positive_output`
- `part_events_missing_run_link`
- `part_events_missing_scheduled_operation_link`
- `severe_quantity_cycle_mismatch`

Impact:

- valid STANDARD cycles may still be used if present
- confidence is materially reduced
- agent must explain the exact inconsistency

### Medium

Medium issues reduce confidence or affect a portion of the analysis.

Examples:

- `quantity_cycle_mismatch`
- `downtime_missing_run_link`
- `downtime_ambiguous_run_link`
- `spindle_start_inferred_from_fallback`
- `duration_equals_spindle_time_logging_artifact`
- `suspicious_short_cycle`
- `setup_warmup_candidate`
- `inter_cycle_warmup_candidate`

Impact:

- use available evidence with caveats
- reduce confidence
- keep burden categories separate from STANDARD production pace

### Low

Low issues are informational but should remain available for audit.

Examples:

- `limited_history`
- `high_historical_variation`
- `estimated_baseline_used`
- `fallback_to_planned_cycle_duration`

Impact:

- may reduce confidence slightly
- should be mentioned only when relevant to the decision

## Evidence Usage Rule

The system should not exclude an entire run just because the run has some data-quality issues.

Instead:

- use valid STANDARD cycles when they exist
- exclude only hard-invalid cycle records at the cycle level
- let run-level issues reduce confidence
- preserve separate burden categories for warmup, setup, rework, downtime, and ambiguous evidence

This is important because the data is messy. Over-filtering would discard useful signal.

## Confidence Model

The agent should maintain both:

- internal numeric confidence: `0–1`
- user-facing label: `high`, `medium`, `low`

The business-facing explanation should state why confidence changed.

Confidence should decrease when:

- current run has too few defensible STANDARD cycles
- same part-operation history is limited
- history has high variation
- manual quantity and machine cycles disagree
- spindle start had to use fallback evidence
- downtime linkage is inferred or ambiguous
- short cycles cannot be confidently classified
- part events are unlinked from production runs or scheduled operations
- manual elapsed pace is the only available signal

Confidence should increase when:

- current run has defensible spindle-derived cycle starts
- current STANDARD cycles agree with manual progress
- historical same part-operation runs are available
- historical variation is low
- downtime burden is clearly attributable
- warmup/rework/setup burden is separated from production pace

## Planning Realism Estimate

The planning realism estimate answers:

> What duration should we plan for this part-operation in future?

It should use:

- defensible STANDARD cycle durations
- same `part_no + operation_number` history
- setup/warmup burden patterns
- downtime burden patterns
- machine-specific differences when visible
- confidence penalties from data-quality findings

It should not flatten everything into one average. The estimate should distinguish:

- steady-state production cycle duration
- first-piece/setup/warmup burden
- inter-cycle burden
- downtime burden
- rework burden
- unexplained or low-confidence burden

Output should explain why the suggested duration differs from the current plan.

## Active Finish Prediction

The active finish prediction answers:

> Given the current run, when is this job most likely to finish?

Recommended outputs:

- most likely finish time
- conservative finish time
- confidence label
- explanation of the basis

Fallback order:

1. current run defensible STANDARD cycle-duration evidence
2. same part-operation history
3. same part-operation on same/similar machine if available
4. planned cycle duration plus setup estimate
5. manual elapsed pace only as weak evidence

Manual elapsed pace should not dominate if the operator may have started late, completed late, or entered output after the fact.

Remaining quantity should be based on business-reported manual quantity, while pace should prefer defensible machine cycle evidence.

## Supervisor/Planner Explanation Style

Default explanations should be business-facing.

Good:

> The reported output does not match the machine cycle evidence. The run shows 25 completed parts but only 19 linked standard production cycles, so cycle-based estimates should be treated with reduced confidence.

Avoid:

> `quantity_cycle_mismatch`: quantity_produced != standard_event_count.

Structured issue codes should still exist underneath for audit/debug, but the default narrative should explain the operational meaning.

The agent should not blame operators or supervisors. It should describe what the data supports and what it does not support.

## Verification Philosophy

Cycle-start inference needs extensive verification.

This should include more than ordinary unit tests. The system needs human-auditable examples where a reviewer can inspect the event sequence and decide whether the inferred start is defensible.

Important verification cases:

- normal 1:1 STANDARD cycles with clear spindle-state transitions
- first cycle after run/session start
- cycles after setup/warmup spindle activity
- cycles after REWORK events
- short cycles clustered near setup
- missing spindle-state data with fallback usage
- logger delay where naive `sample_time - cycle_time` overlaps the previous cycle
- quantity greater than STANDARD cycle count
- positive manual output with no linked cycle events
- downtime overlapping exactly one run
- downtime overlapping multiple runs

For each test case, verify:

- inferred `cycle_start`
- accepted `cycle_end`
- previous accepted boundary
- burden classification
- whether the cycle is usable for pace
- issue codes emitted
- confidence impact
- business-facing explanation

The key question for verification is not only “does the math pass?” It is:

> Would a supervisor or analyst agree that this inferred start time and explanation are justified by the underlying event sequence?

## Current Known Data Signals

Read-only aggregate checks on the live database showed the following patterns:

- most `part_events` are not linked to `production_run_id` or `scheduled_operation_id`
- some runs have positive produced quantity but no linked part events
- many runs have reported quantity different from linked STANDARD cycle count
- all checked downtime events had null `production_run_id`
- many null-run downtime events overlap exactly one production run
- many null-run downtime events overlap multiple production runs
- raw `metrics` contains `spindle_state`, `spindle_speed`, `spindle_time`, `cutting_time`, `cycle_time`, and `availability`
- `spindle_state = 1` is available as the preferred cycle-start signal

These signals support the need for explicit data-quality classification and confidence-aware cycle analysis.
