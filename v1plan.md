# Planning Realism V1 Plan

## Objective

Build a `planning realism intelligence layer` that helps planners, supervisors, and management understand when the current planned duration for a scheduled operation is unrealistic, why it is unrealistic, and what historically grounded duration should be used instead.

This system is a recommendation layer. Management may choose to execute or ignore its outputs.

It does **not** replace the existing planning AI. It provides better realism inputs to improve planning quality.

## Business problem

Manufacturing plans are usually optimistic. Real execution is more variable and inefficient than planned because of stoppages, dependencies, setup-like early-run burden, and other repeatable operational effects.

The result is:

- jobs finish late
- downstream jobs slip
- supervisors firefight all day
- operators wait or get reshuffled
- customer commitments get missed

The stakeholders want to tackle `planning realism` first because better planning assumptions are directly aligned to their requirements.

## Scope of V1

V1 focuses on:

- `operation duration realism`
- explainable reasons for deviation from current plan
- historically grounded scenario durations
- dependency-aware planning warnings
- in-progress likely finish forecasting when relevant

V1 does **not** focus first on:

- operator assignment
- similar-parts inference
- detailed root-cause attribution not supported by captured data
- machine recommendation as the primary output

Machine-specific recommendations may exist later, but they are explicitly a later layer.

## Planning unit

Planning is currently done at the `part + operation` level, represented through `scheduled_operations`.

The planner needs:

- the total allocated duration to finish the scheduled operation

This duration should reflect:

- setup-like burden
- expected stoppages
- normal execution inefficiency
- historical repeatable operational behavior

It should **not** try to include rare black-swan failures like unexpected catastrophic machine breakdowns.

## Core output philosophy

The system should not just output “a new cycle time.”

It should produce:

- a better total planned duration
- explainability for why the recommendation differs from the current plan
- scenario-aware duration guidance
- warnings when the schedule is fragile because of upstream dependencies

## Scenario definitions

### Best-case duration

Definition:

- the duration seen when the job runs cleanly with minimal interruption
- still grounded in historical evidence
- not a fantasy or ERP ideal

If historical good runs are `118` minutes and the current plan is `100`, best-case should still be `118`.

### Most-likely duration

Definition:

- the most typical real-world outcome
- the best estimate of what normally happens
- the primary duration for:
  - pre-run planning
  - in-progress likely finish forecasting

### Safe duration

Definition:

- a conservative duration that protects against normal variability
- not intended to absorb black-swan events
- useful when downstream commitments are tight or the operation is historically unstable

### Why safe may be higher than most likely

Because operations can be historically variable even under similar conditions. “Unstable” means the same run does not always produce the same timing outcome naturally.

## Core outputs per scheduled operation

V1 should aim to produce a rich realism object with as much underlying detail preserved as possible.

Candidate fields:

- `planned_duration_minutes`
- `best_case_duration_minutes`
- `most_likely_duration_minutes`
- `safe_duration_minutes`
- `best_case_uplift_minutes`
- `most_likely_uplift_minutes`
- `safe_uplift_minutes`
- `reason_codes`
- `reason_breakdown`
- `instability_level`
- `confidence_level`
- `dependency_risk_level`
- `dependency_note`
- `in_progress_finish_forecast`
- `supporting_evidence`

Downstream products can later decide what to show to each stakeholder.

## Priority order for V1

1. `Duration realism`
2. `Reason decomposition`
3. `Scenario framing` (`best-case`, `most-likely`, `safe`)
4. `Dependency-aware planning signal`
5. `Resequencing guidance`
6. `Machine recommendation` later, not first

## Planning realism reason taxonomy for V1

### 1. Early-run burden

Meaning:

- extra time is consistently consumed early in the run
- may show up as slow first few pieces or high inter-operation time early
- the system should not overclaim physical root causes like tool warmup unless the data supports it

### 2. Intra-operation stop burden

Meaning:

- repeatable interruptions while the operation is actively running
- downtime or stoppage during production of the part or during the run itself

### 3. Inter-operation delay burden

Meaning:

- repeatable delay between cycles, between parts, or between operation segments
- can include setup-like gaps, handling gaps, waiting gaps, or break-like effects as they appear operationally

### 4. Planning-definition mismatch

Meaning:

- the current planned duration for the part-operation is systematically too optimistic relative to history
- the planning assumption itself is too coarse or idealized

### 5. Batch-size effect

Meaning:

- duration behavior changes materially with lot size
- small batches may suffer fixed overhead
- large batches may show later slowdown or accumulated inefficiency

### 6. Dependency burden

Meaning:

- upstream dependency patterns make this operation likely to start late or absorb waiting
- must be considered using both historical dependency behavior and in-progress upstream state

### 7. Historical instability

Meaning:

- outcomes are too spread to justify a single confident expectation
- the same job can show materially different realized durations under apparently similar conditions

Historical instability can be expressed with averages and other spread indicators, but it should mean more than “the average is different.” It means the operation is too variable to treat as highly predictable.

## Important modeling split

The realism engine should conceptually separate two things:

### Intrinsic duration realism

How long the operation itself usually takes.

Driven by:

- early-run burden
- intra-operation stop burden
- inter-operation delay burden
- planning-definition mismatch
- batch-size effect
- historical instability

### Schedule fragility realism

How likely surrounding schedule conditions are to distort actual timing.

Driven by:

- dependency burden
- in-progress upstream status
- resequencing feasibility

Dependency impact should appear in both:

- the recommended planning duration when relevant
- a separate warning / fragility signal

## Recommendation philosophy

The system should not become the planner.

It should feed better assumptions into the planner or planning AI by providing:

- duration realism
- scenario realism
- dependency fragility realism
- explainable evidence

## Allowed planning actions in current scope

Recommendations may support:

- change sequence
- add time buffer
- choose a better machine later as a refinement layer
- possibly change batching

Not currently in scope:

- operator changes
- shift-based recommendations as a primary focus

## Explanation requirement

“Why” is essential. Stakeholders want to know why the recommendation differs from the current plan.

Therefore V1 should preserve detailed evidence and not collapse too early into a single opaque number.

The system should support downstream views that can show:

- just the top reasons
- arithmetic uplift components
- detailed evidence traces

## Confidence philosophy

Low confidence must be explicit when evidence is thin.

Examples:

- strong direct history for the same part-operation should support higher confidence
- insufficient direct history should reduce confidence
- more advanced fallback logic using similar parts should be deferred to later versions

The exact confidence model is still to be designed.

## Similarity scope for V1

For now, keep similarity narrow and defensible:

- same `part + operation`

Do **not** broaden to similar parts or process families in V1. That can come later.

## In-progress operations

The realism layer must support both:

- pre-run planning recommendations
- in-progress likely finish forecasting

For in-progress operations, the system may not be telling planners what duration to use; instead it may tell them when the current job is most likely to actually finish.

## Stakeholder views

### Management / executives

Need:

- whether plans are realistic
- why OTD is slipping structurally
- recurring planning burden patterns
- aggregated instability and realism issues

Do not need:

- granular low-level detail unless it rolls up into a meaningful pattern

### Supervisors / planners

Need:

- whether the current plan is unrealistic
- what duration should be used instead
- why
- how fragile the schedule is because of dependency context
- what can be changed in sequence / buffer / batching

## What V1 should avoid

Avoid building V1 as:

- a simple historical average duration calculator
- a root-cause engine that claims causes not supported by the data
- a machine recommender first
- a labor/assignment recommender

V1 should be strong at:

- duration realism
- explainability
- dependency-aware warnings
- scenario framing
- preserving maximum evidence for downstream consumers

## Current open design areas

These still need deeper definition before coding:

1. exact evidence rules for each reason category
2. exact confidence model
3. exact scenario computation logic for `best-case`, `most-likely`, `safe`
4. exact dependency-to-duration treatment
5. exact raw evidence fields to preserve
6. exact resequencing recommendation logic

## Recommended next step

Define the `evidence framework` reason-by-reason:

- what data points each reason needs
- what patterns qualify
- what minimum history is needed
- what confidence should be assigned
- what fallback should happen when evidence is thin

Suggested order:

1. `Early-run burden`
2. `Intra-operation stop burden`
3. `Inter-operation delay burden`
4. `Historical instability`
5. `Dependency burden`
6. `Planning-definition mismatch`
7. `Batch-size effect`
