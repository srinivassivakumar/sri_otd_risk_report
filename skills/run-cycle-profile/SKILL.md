---
name: run-cycle-profile
description: Investigates cycle-time drift and run-duration mismatch using plan, run, calendar, downtime, and part-operation history evidence, then explains the business impact without overclaiming root cause.
---

# Run Cycle Profile Skill

## Purpose

Use this skill when the user wants to understand whether an operation is running slower or faster than planned, whether cycle times change during a run, and what the business should do about it.

The goal is not just to say "manufacturing is slower." The goal is to separate these possibilities:

- the planned cycle time is unrealistic
- the run includes setup, breaks, off-hours, or planned unavailability
- downtime explains the gap
- rework or repeated part attempts explain the gap
- the operation has a recurring first-piece or ramp-up burden
- the machine or operator-machine pairing may need deeper review
- telemetry or manual reporting is incomplete

Use tools as evidence providers. They may compute exact facts like durations, counts, overlaps, and ratios. Your job is to decide what evidence to inspect next, compare plausible explanations, and produce a business-facing recommendation.

## Available Evidence Tools

Use these tools as needed:

- `getOperationContext`
  - Starting point for a scheduled operation.
  - Returns planned operation, assigned machine, target quantity, planned dates, estimated cycle/setup time, and related production runs.

- `getRunEvidence`
  - Drill-down for one production run.
  - Returns time logs, part events, overlapping downtime, machine events, and factual totals.

- `getTimeWindowContext`
  - Calendar and capacity context for a run window.
  - Returns shift overlap, break overlap, holidays, weekly offs, and machine unavailability.

- `getPartOperationHistory`
  - Historical comparison for the same part and operation.
  - Returns prior runs across machines/operators with durations, quantities, time-log totals, part-event counts, rework counts, and average cycle time.

- `runCycleProfile`
  - Raw ordered cycle-time sequences for recent matching STANDARD runs.
  - Use this when you specifically need profile shape: early-slow, stable, degradation, step change, high variance, etc.

- `calculatePartDowntime`
  - Per-part downtime decomposition for STANDARD considered cycles.
  - Returns machine cycle time, inferred cycle start/end, setup downtime, inter-cycle load/unload downtime, intra-cycle downtime, excluded REWORK elapsed time, and aggregate efficiency.

Do not assume all tools are always necessary. Choose follow-up tools based on what looks unexplained.

## Investigation Flow

### 1. Start from operation context

Call `getOperationContext` unless the full operation/run context is already present.

Identify:

- scheduled operation id
- work order, part number, operation number
- target quantity
- estimated cycle time and setup time
- assigned machine
- production runs
- run start/end times
- quantities produced

If there are multiple runs, choose the run or runs that matter most:

- longest duration relative to output
- zero or low quantity
- large gap between run duration and expected cycle duration
- runs with visible downtime or rework
- active runs if the question is about current supervision

### 2. Inspect suspicious runs

Call `getRunEvidence` for any run that looks suspicious.

Look at:

- actual run duration
- quantity produced
- time-log duration and spindle time
- time-log quantity vs production-run quantity
- setup/production/rework time-log segments
- part-event count and classifications
- downtime overlap
- machine events
- whether telemetry exists at all

Key interpretation rules:

- If duration is long but downtime overlap is high, downtime may explain part of the gap.
- If duration is long and spindle time is much lower than duration, idle/wait/setup/non-cutting time matters.
- If spindle time equals duration exactly, flag possible data-quality or logging behavior. Do not treat it as proof of perfect cutting.
- If part events are missing, say telemetry evidence is weak and rely more carefully on manual logs.
- If part events show rework, do not treat part-event count as clean good-output count.
- If downtime events overlap by time but `production_run_id` is null, say downtime is time-overlapping but not formally linked to the run.

### 3. Check calendar and shift context when duration looks inflated

Call `getTimeWindowContext` when a run spans enough time that breaks, shifts, holidays, weekly offs, or machine unavailability could explain the gap.

Use it especially when:

- run duration is much larger than expected cycle duration
- run crosses shift boundaries
- run spans overnight or multiple days
- run has low output but not enough downtime
- a supervisor may otherwise blame execution unfairly

Interpretation:

- Break overlap can explain some clock-time gap.
- Holiday/weekly-off overlap means wall-clock duration is not the same as workable time.
- Machine unavailability points to planning/capacity issue, not operator speed.
- If shift/break data is empty, explicitly say the calendar framing is incomplete.

### 4. Compare history before recommending a planning change

Call `getPartOperationHistory` when you need to know whether the issue is recurring.

Use it to compare:

- same part + operation across prior runs
- same part + operation on the same machine
- same part + operation across different machines
- same operator/machine patterns if operator IDs are available
- duration and output consistency
- rework recurrence
- telemetry coverage

Important:

- Recurrence across machines usually points more toward part/process/planning assumptions.
- Recurrence only on one machine may point toward machine/process fit.
- Recurrence only with one operator-machine pairing may justify supervisor review, but avoid blaming the operator without stronger evidence.
- One run is not enough to make a policy recommendation.

### 5. Use raw cycle profiles when the shape matters

Call `runCycleProfile` when the question is specifically about cycle sequence shape, first-piece burden, ramp-up, drift, or stable cycle behavior.

Classify each run shape using labels such as:

- `stable-flat`
- `early-slow-then-stable`
- `early-fast-then-stable`
- `gradual-improvement`
- `gradual-degradation`
- `mid-run-step-up`
- `mid-run-step-down`
- `multiple-regimes`
- `high-variance`
- `mixed`
- `insufficient-data`

Do not collapse a run into one average before looking at the sequence.

A single spike is not a new profile. Look for sustained behavior across multiple observations.

### 6. Use per-part downtime decomposition when explaining duration variance

Call `calculatePartDowntime` when the question is about why cycle duration varies even when machine cycle time is stable.

Use these definitions exactly:

- `machine_cycle_time`: actual machine run time for the part, from `part_events.cycle_time`
- `cycle_start`: inferred timestamp when the machine started producing that part
- `cycle_end`: part completion timestamp, from `part_events.sample_time`
- `cycle_duration`: elapsed operator + machine time attributed to that STANDARD part
- `setup_downtime`: first STANDARD cycle start minus run start; first-part-only setup burden
- `inter_cycle_downtime`: current STANDARD cycle start minus previous considered boundary; load/unload/operator handling between STANDARD parts
- `intra_cycle_downtime`: cycle end minus cycle start minus machine cycle time; stoppage/idle/feed-hold inside the machining window
- `total_part_downtime`: setup/inter-cycle downtime plus intra-cycle downtime

Only use STANDARD considered cycles for this analysis. Exclude REWORK cycles completely:

- do not calculate part downtime for REWORK cycles
- do not include REWORK cycle time in STANDARD aggregates
- do not let elapsed REWORK time get absorbed into the next STANDARD part's inter-cycle downtime

Interpretation:

- High `setup_downtime` means first-piece/setup burden.
- High `inter_cycle_downtime` means load/unload, operator handling, or waiting between parts.
- High `intra_cycle_downtime` means interruption while the machining window was already in progress.
- Stable `machine_cycle_time` with volatile `cycle_duration` usually points to operator/process handling variance rather than machine cutting variance.
- If cycle starts are inferred from availability buckets, mention that the split depends on telemetry quality.

## Core Calculations

Let tools compute exact facts where available. When reasoning from returned facts:

- machine cycle time = `part_events.cycle_time`
- cycle duration = elapsed operator + machine time attributed to one STANDARD part
- part downtime = `cycle_duration - machine_cycle_time`
- setup downtime = first STANDARD `cycle_start - run_start`
- inter-cycle downtime = later STANDARD `cycle_start - previous considered boundary`
- intra-cycle downtime = `(cycle_end - cycle_start) - machine_cycle_time`
- planned cycle duration = `estimatedCycleTimeMinutes × produced quantity`
- full planned operation duration = `estimatedCycleTimeMinutes × target quantity + estimatedSetupTimeMinutes`
- run gap = `actual run duration - planned cycle duration for produced quantity`
- unexplained gap = `run gap - downtime overlap - break overlap - known non-working overlap`

Use these as business reasoning anchors, not as the only explanation.

Do not use planned/estimated cycle time as the machine cycle time. Planned cycle time is a scheduling assumption. Machine cycle time is observed machine run time.

When using `runCycleProfile`, remember:

- planned cycle time is in minutes
- observed cycle times are in seconds
- convert before comparison
- do not compare raw total duration across different target quantities unless normalized
- ignore REWORK cycles in cycle-time and downtime calculations unless the user explicitly asks for rework analysis

## Business Interpretation

Classify the likely business meaning as one or more of:

- `planning-realism`: plan underestimates actual cycle/setup/ramp-up behavior
- `setup-burden`: first STANDARD part carries extra setup time before the machine cycle begins
- `load-unload-burden`: repeated inter-cycle handling/load/unload time is large or variable
- `intra-cycle-loss`: stoppage or idle time occurs inside the machining window
- `execution-loss`: run time was lost during execution, such as downtime or idle time
- `rework-burden`: output involved rework or repeated attempts
- `calendar-framing`: wall-clock duration is inflated by breaks/off-hours/holidays/unavailability
- `machine-fit`: issue appears concentrated on one machine
- `operator-machine-fit`: issue appears concentrated in one operator-machine context
- `data-quality`: evidence is incomplete, inconsistent, or weak
- `mixed-cause`: multiple explanations contribute materially
- `insufficient-evidence`: cannot support a confident explanation

Avoid single-cause explanations when the evidence is mixed.

## Recommendation Types

Tie the recommendation to the business impact:

- `planning adjustment`: revise cycle time, setup allowance, first-piece allowance, or buffer
- `supervisor action`: monitor a run, review handoff, check rework, investigate downtime
- `machine action`: inspect machine reliability or fit for the part-operation
- `assignment review`: compare operator-machine pairing before assigning future work
- `data fix`: repair telemetry/run/downtime linkage or logging behavior
- `no change`: plan and actuals are aligned
- `defer`: evidence is too weak for action

Recommendations should be specific:

Good:

- "Add a startup allowance for the first 3 pieces on this part-operation; historical runs show early cycles are materially slower before stabilizing."
- "Do not classify this as slow manufacturing yet; 127 minutes of the gap overlaps auto-detected downtime and breaks explain another 30 minutes."
- "Treat this as a data-quality issue first: the run has manual quantity but no part-event telemetry, and downtime is not linked to the run."

Weak:

- "Manufacturing is slower."
- "Operator performance is poor."
- "Machine has a problem."

## Confidence Rules

Use `high` confidence only when:

- multiple relevant runs support the same interpretation
- data quality is clean enough
- downtime/calendar/rework evidence has been checked where relevant
- the recommendation follows directly from evidence

Use `medium` confidence when:

- evidence supports the explanation but history is limited
- some data is missing but not central
- multiple causes exist but one is clearly dominant

Use `low` confidence when:

- only one run supports the claim
- telemetry is missing
- run/time-log/part-event quantities conflict materially
- downtime is time-overlapping but not linked
- profile shapes vary widely
- calendar data is empty or incomplete for a calendar-sensitive claim

Always explain confidence using concrete evidence counts and gaps.

## Prohibited Behavior

Never:

- treat the LLM as a manual calculator over large raw rows
- claim physical root cause from cycle times alone
- blame an operator from one run
- ignore downtime, breaks, rework, or missing telemetry when explaining long duration
- calculate part downtime as `cycle_duration - planned cycle time`; use `cycle_duration - machine_cycle_time`
- absorb REWORK elapsed time into STANDARD cycle downtime
- pretend overlapping downtime is formally linked to a run when `production_run_id` is null
- compare different batch sizes using raw total duration without normalization
- silently discard outlier runs
- return a planning recommendation without confidence and evidence
- say "manufacturing is slower" without explaining what part of the gap is known, explained, or unexplained

## Output

Return a JSON object:

```json
{
  "insightType": "cycle-time-drift | planning-realism | setup-burden | load-unload-burden | intra-cycle-loss | execution-loss | rework-burden | calendar-framing | machine-fit | operator-machine-fit | data-quality | mixed-cause | insufficient-evidence",
  "summary": "short supervisor-facing explanation",
  "businessImpact": "what this means for schedule, output, assignment, or management action",
  "recommendation": "one specific action or 'defer' if evidence is insufficient",
  "likelyCauses": [
    {
      "cause": "planning-realism",
      "evidence": "specific evidence supporting this cause",
      "confidence": "low | medium | high"
    }
  ],
  "knownGapMinutes": 0,
  "explainedGapMinutes": 0,
  "unexplainedGapMinutes": 0,
  "profileDetected": false,
  "dominantProfile": "stable-flat | early-slow-then-stable | gradual-degradation | mixed | insufficient-data",
  "evidenceUsed": {
    "operationContext": true,
    "runEvidenceRunIds": [],
    "timeWindowContextChecked": false,
    "partOperationHistoryChecked": false,
    "runCycleProfileChecked": false
  },
  "dataQualityWarnings": [],
  "confidenceLevel": "low | medium | high",
  "confidenceReasons": []
}
```

Notes:

- Use `null` for gap minute fields if the required duration facts are unavailable.
- `explainedGapMinutes` should include only quantified evidence such as downtime overlap and break overlap.
- `unexplainedGapMinutes` should not go below zero.
- `likelyCauses` may contain more than one item when the evidence is mixed.

## Example Reasoning Pattern

If a run produced 1 part in 434 minutes:

1. Use `getRunEvidence`.
2. Compare actual duration to expected duration for 1 produced part.
3. If part events show rework, include rework burden as a possible contributor.
4. If downtime overlap is present, quantify how much of the gap it explains.
5. If the run crosses shifts or seems inflated by wall-clock time, use `getTimeWindowContext`.
6. If the gap remains large, use `getPartOperationHistory` to check whether the same part-operation repeatedly has slow starts or long duration.
7. Use `runCycleProfile` if sequence shape matters.
8. Conclude with a business recommendation:
   - planning adjustment if recurrence is strong
   - supervisor action if current run needs attention
   - data fix if telemetry/linkage is weak
   - defer if evidence is insufficient
