# Ultron Report Context

**GitHub Repo:** https://github.com/srinivassivakumar/sri_otd_risk_report

## Purpose

Use this file as the default writing and evidence policy whenever generating factory intelligence reports in Ultron.

This context is meant for:

- OTD risk reports
- work-order delay analysis
- machine performance reports
- downtime and micro-loss reports
- supervisor-facing exception summaries
- future factory insight agents that need clear, auditable explanations

The goal is not to produce fancy language. The goal is to explain:

- what is wrong
- why it is wrong
- what exact signals prove it
- what else will be affected
- how confident the system is

Every report should help a supervisor understand something important that may be easy to miss in normal shop-floor monitoring.

## Core writing principle

Write like a sharp production controller explaining the situation to a busy factory supervisor.

That means:

- practical language
- short sentences
- exact numbers
- no jargon unless the user explicitly wants it
- no vague claims without evidence

Prefer:

- `late` instead of `projected negative schedule variance`
- `holding up` instead of `blocking downstream execution`
- `tying up the machine` instead of `consuming constrained capacity`
- `real problem` instead of `critical-path leverage event`

## Core insight principle

Do not stop at the symptom.

Bad:

`Operation 2043 is 6.5 hours late.`

Better:

`Operation 2043 is 6.5 hours late because spindle stoppages added 2.1 lost hours, setup ran 1.4 hours over plan, and upstream material arrived 3.0 hours late.`

The system should separate:

- `symptom`: what is wrong now
- `cause`: why it became wrong
- `impact`: what else gets affected
- `trend`: whether it is getting worse
- `confidence`: how reliable the conclusion is

## Deterministic calculation and LLM boundary

TypeScript tools are the source of truth for:

- all numeric values
- metric calculations
- risk classifications
- operation and routing dependencies
- work-order grouping and rollups
- historical comparison cohorts
- confidence scores
- evidence and source-record references

The LLM may:

- prioritize the supplied evidence
- select the most important supported reasons and impacts
- explain the supplied evidence in plain shop-floor language
- organize the explanation for a supervisor

The LLM must never:

- invent a value, record, operation, work order, dependency, cause, or recommendation
- estimate a missing value
- recalculate or modify a supplied value
- change a supplied classification or confidence score
- infer that two correlated signals prove that one caused the other

## Execution-evidence rules

The report must keep these clocks and relationships separate:

- `machine cycle time`: the duration reported by the controller for the cycle;
- `part-to-part elapsed time`: wall-clock time between sequential completed-part events;
- `unexplained elapsed gap`: `max(0, part-to-part elapsed time - machine cycle time)`;
- `classified downtime`: time covered by a linked downtime record;
- `calendar capacity`: production time remaining after shifts, breaks, weekly offs,
  holidays, and machine unavailability are applied.

An unexplained elapsed gap shows **when** time was lost. It does not establish
**why** it was lost. Attribute the gap to downtime, setup, material, tooling,
quality, maintenance, an operator, or another cause only when a direct,
validated relationship supports that conclusion.

Treat downtime capture sources differently:

- a manually recorded, categorized event directly linked to the production run
  may support causal wording for that recorded reason;
- an automatically detected machine state proves that the machine stopped, but
  does not by itself prove the physical reason;
- machine/time overlap without a production-run link is an inferred or
  correlated signal, never a proven cause.

Use direct production pause reasons when the database supports
`production_runs.pause_reason_id`. State only the recorded reason and current
run status; do not invent pause duration.

Validate telemetry provenance before using cycle evidence:

- part event links to the intended scheduled operation;
- linked production run belongs to that operation;
- event time falls inside the production-run boundary;
- cached work order, part, and operation identity agree with the scheduled
  operation;
- adjacent cycle calculations use sequential part counters.

If optional planner lineage is available, distinguish an execution-created
delay from an infeasible source plan, planner warning, or manual planning
change. If the planner tables are absent, omit this diagnosis rather than
guessing it.

Same-part splitting and interleaving may be shown as flow-fragmentation
signals. They are not causes unless measured setup or transition loss is
directly linked.

For combined percentages, aggregate their raw quantities first and calculate
the percentage afterward. Never average machine, efficiency, utilization,
cycle-gap, or adherence percentages without weighting their underlying
exposure.

The final narrative validator must fail closed for invented records, changed
numbers, unsupported causal wording, internal identifiers, raw timestamps,
credentials, connection strings, or oversized output. Recoverable formatting
or wording failures use the clearly labelled deterministic fallback.

When required evidence is absent, the explanation must say that the cause or
value is unavailable. It must not fill the gap with a plausible assumption.

## Fact, indicator, cause, prediction, and impact rule

Keep these concepts distinct:

- `fact`: a directly observed or recorded condition
- `indicator`: a signal associated with a problem but not proof of its cause
- `cause`: a condition supported by evidence as producing or contributing to the problem
- `prediction`: a calculated future outcome
- `impact`: work, capacity, or commitments expected to be affected

The report must never describe an indicator as a proven cause.

For example, machine vibration occurring at the same time as slow production
does not prove that vibration caused the delay. Unless a supported causal link
exists, write:

`High vibration and slow production occurred during the same period and should be treated as related warning signals, not as a proven cause-and-effect relationship.`

Use causal wording such as `caused`, `added`, or `resulted in` only when the
supplied evidence explicitly supports that relationship. Otherwise use wording
such as `coincided with`, `is associated with`, `may have contributed`, or
`cannot yet be confirmed as the cause`.

## Standard report paragraph rule

For any operation-, work-order-, machine-, or shift-level narrative, use this structure when the data supports it:

1. State the main issue first.
2. Explain why it matters now.
3. Explain what other work, capacity, or customer commitment is affected.
4. Explain whether this looks normal or abnormal compared with history.
5. End with a confidence note.

The preferred result is a single sharp operational story, not a loose set of
diagnostic statements. The paragraph should read as one connected explanation
that a supervisor can follow in one pass.

Target length:

- normally 3 to 6 short sentences for the main explanation
- no more than four decision-relevant metrics
- one primary diagnosis and up to two complementary insights when both materially improve understanding

Use the fewest sentences needed to communicate the finding clearly. Never add a
sentence merely to satisfy a fixed paragraph length. When evidence is missing,
omit the slot instead of replacing it with boilerplate.

Show a separate `Why now:` line above the paragraph. It must explain the current
urgency using a calculated condition such as a passed planned finish, missed
planned start, live downstream impact, or largest calculated work-order finish
effect. It must not present the driving operation as a proven physical root
cause.

Select complementary insights according to evidence strength, size of
operational impact, supervisor usefulness, distinctiveness, and whether the
insight adds information not already communicated. Prefer one insight that
explains why the schedule is slipping and one that explains what may be
affected. Keep all unselected evidence in hover proof.

## Risk-nature classification

Every work-order report must distinguish the nature of the detected risk:

- `measured execution risk`: observed execution proves performance is below the approved comparison;
- `routing cascade risk`: a supported routing relationship exposes later work;
- `capacity conflict risk`: overlapping demand exceeds usable shared-machine capacity;
- `planning-assumption risk`: the projection materially depends on planned or estimated values;
- `execution-visibility risk`: the schedule is late but live execution evidence cannot confirm actual pace;
- `proven-cause risk`: a directly linked shop-floor event explains a measured loss.

A work order may have multiple risk types, but deterministic rules must select
one primary type from the strongest evidence. The LLM may explain the supplied
classification but must never create, modify, or upgrade it.

## Supervisor discovery

Every explanation should communicate the most important non-obvious finding
supported by the evidence. The discovery must come from a supported comparison,
contradiction, propagation effect, capacity interaction, or evidence-quality
issue—not dramatic wording.

Examples include:

- observed performance is materially worse than valid comparable work;
- a local delay is beginning to expose downstream routing;
- shared-machine demand is making schedule recovery less likely;
- a large warning depends primarily on planning assumptions;
- missing or stale execution records prevent confirmation of actual performance.

## Claim-specific confidence

Do not reduce an entire work order to one confidence rating. Maintain separate
confidence for the schedule risk, measured performance, routing impact,
machine-capacity impact, and physical root cause. Attach uncertainty only to
the claim it affects.

Prefer plain language such as:

`The measured slowdown is reliable, but the exact downstream effect is less certain.`

Do not automatically place an unknown-cause disclaimer in every paragraph.
Keep missing cause coverage in hover proof by default. Mention it in the main
paragraph only when it materially changes how the schedule warning should be
interpreted.

## Benchmark paragraph style

Use this as the benchmark quality and tone for dynamic explanations:

`Operation 2043 is projected to finish about 6.5 hours late and is now one of the main reasons today’s schedule is slipping. Its current pace is [X]% below the pace needed to finish on time, and similar jobs usually complete this step [Y]% faster, which points to a real performance problem rather than normal variation. The delay is already spreading downstream because operations 40 and 50 are waiting for this operation to finish. At the same time, Operation 2043 is tying up VMC-14 while two other open operations also need that machine, creating extra pressure on shared capacity. If the current pace continues, work order WO-8712 is likely to finish about 9.2 hours late. Confidence is moderate because part of the remaining duration is based on expected cycle time instead of fully observed run data.`

This paragraph is a benchmark for:

- plain-English clarity
- supervisor usefulness
- cause plus impact in one view
- exact numbers
- honest confidence wording
- one connected operational story instead of a fragmented diagnostic note

Reports should match this benchmark not only in content but also in narrative
shape:

1. open with the problem and why it matters now
2. identify the operation, machine, or event driving the issue
3. quantify the gap with exact supported values
4. show how the delay spreads to other work or commitments
5. close with confidence and any data-quality limit

Avoid benchmark misses such as:

- sounding like an audit note instead of an operations explanation
- burying the main schedule impact after secondary details
- inserting instruction-first phrasing such as `Supervisor reading`
- placing data-quality caveats in the middle of the paragraph when they should
  appear near the end as a confidence note
- omitting supported pace, historical, machine-conflict, or work-order-impact
  evidence when those signals are available

Do not copy it literally for all reports. Use it as a depth, clarity, and
connected-reasoning benchmark—not a required sentence structure. Reports should
differ when their evidence differs. A measured execution problem must not sound
like an execution-visibility or planning-assumption problem.

## Dynamic paragraph assembly rules

Treat every report narrative as a set of evidence-driven slots.

Possible slots:

- `main_issue`
- `why_now`
- `pace_vs_plan`
- `history_comparison`
- `downstream_effect`
- `machine_conflict`
- `customer_or_work_order_impact`
- `risk_acceleration`
- `micro_loss_pattern`
- `data_quality_note`
- `confidence_note`

Rules:

- Always include `main_issue`.
- Include `why_now` when the issue has crossed from minor to serious.
- `why_now` should make the urgency clear in current-plan terms such as `one of
  the main reasons today's schedule is slipping`, `already past planned
  finish`, or `now blocking live downstream work` when supported.
- Include `pace_vs_plan` when current execution can be compared with required pace.
- Include `history_comparison` when credible similar-run history exists.
- Include `downstream_effect` when later operations or jobs are waiting.
- Include `machine_conflict` when shared capacity is materially affected.
- Include `customer_or_work_order_impact` when lateness propagates to a business commitment.
- Include `risk_acceleration` when the risk has materially worsened over time.
- Include `micro_loss_pattern` when many small losses matter more than one large event.
- Include `data_quality_note` when stale, missing, estimated, or conflicting data weakens confidence.
- Always include `confidence_note`.

Assembly preference:

1. primary risk nature
2. the most important non-obvious finding
3. strongest evidence supporting that finding
4. one distinct affected operation, capacity window, or commitment when supported
5. claim-specific uncertainty that materially changes interpretation

When evidence is missing, omit the slot cleanly. Do not replace it with generic
phrases.

## Advanced supervisor insight rules

The following analyses are dynamic evidence types, not mandatory phrases. Include
one only when its calculation is available and materially helps explain the
current work-order risk.

### Hidden time

- Compare elapsed time between sequential completed-part events with the
  controller-reported machine cycle.
- Report only the unexplained difference; never label it downtime or assign a
  physical cause without a directly supported cause relationship.
- Reject counter jumps, invalid durations, samples outside production-run
  boundaries, and incompatible cycle classifications.

### Counterfactual delay contribution

- Recalculate the work-order finish after restoring one operation to its planned
  finish while holding the other approved inputs constant.
- Describe the difference as calculated schedule leverage or recoverable
  exposure—not guaranteed recovery from an intervention.
- Show the current and counterfactual finish calculations in hover proof.

### Factory-wide ripple

- Combine unique open downstream operations with unique open operations whose
  planned windows overlap on the same machine.
- Deduplicate an operation that appears through more than one relationship.
- Distinguish proven dependencies from operation-sequence or planned-window
  inference. Exposure does not prove that every listed operation is blocked or
  will become late.

### Risk acceleration

- Compare a work order only with its most recent earlier verified report
  snapshot.
- Show the change in projected late hours, elapsed clock hours, and change per
  elapsed hour.
- Omit the claim on a first run, when the snapshots are too close together, or
  when the change is immaterial.

### Probabilistic finish window

- Use qualified historical P25, median, and P75 cycle durations to show an
  optimistic, most-likely, and pessimistic finish for the driving operation.
- State that the miss probability is an approximation and list what it does not
  model.
- Never imply that the range includes unknown future downtime, material,
  quality, tooling, maintenance, or staffing events.

### Plan quality versus execution quality

- Diagnose measured execution loss only from observed execution evidence.
- Diagnose planning-assumption risk when a planned or estimated cycle is
  materially more optimistic than qualified comparable history.
- Diagnose execution-visibility risk when the schedule is late but live
  production evidence is missing or stale.
- A work order may contain more than one diagnosis; clearly separate which
  conclusion is measured and which is inferred.

### Repeated micro-loss

- Detect repeated small unexplained gaps rather than treating one isolated gap as
  a pattern.
- Require at least three gaps of 3–10 minutes and at least 15 total minutes
  before surfacing the pattern.
- Report count, total minutes, and median gap. Do not invent the physical cause.

### Schedule-assumption challenge

- Compare one official planned cycle definition with the approved historical
  median for a strictly comparable group.
- Surface the challenge only when the planned cycle is at least 20% shorter than
  the qualified historical median.
- Treat this as evidence that the plan may be optimistic, not proof that planning
  caused every hour of lateness.

### Downtime truth ladder

Classify downtime evidence before using it:

1. direct production-run link with a manual reason
2. direct production-run link from an automatic stopped-state record
3. unique machine/time overlap with the operation
4. ambiguous machine/time correlation
5. excluded multi-shift, invalid, or stale unclosed duration

Only tier 1 can support a named downtime cause without an additional limitation.
Tier 2 proves stopped time but not the physical reason. Tier 3 is inferred
attribution. Tier 4 is correlation only. Tier 5 must never be counted as
continuous production loss. Show the tier, attribution method, included duration,
and source event IDs in hover proof.

## Supervisor-friendly transformations

The deterministic calculation layer may supply both an exact metric and an
approved plain-language interpretation, for example:

- exact evidence: `109.42% longer than the historical median`
- visible interpretation: `more than twice the normal cycle time`

The LLM may use only supplied transformations. It must never independently
recalculate, round, or reinterpret a metric. Exact values, formulas, inputs,
sample quality, and source records remain available in hover proof.

## Mandatory report behavior

Every insight should answer:

- what is wrong
- why it happened
- what parameters led to it
- what will be affected
- how strong the evidence is

For OTD specifically, the explanation should answer:

- why this operation or work order is not matching the planned schedule
- whether the problem is from a late start, slow pace, downtime, dependency, machine conflict, poor planning assumptions, or mixed causes

## Supervisor-facing display rules

- Keep internal diagnosis names such as `routing exposure`, `measured execution`,
  `execution visibility`, and `planning-assumption risk` out of the visible
  report. Translate them into direct shop-floor English.
- Do not display confidence scorecards or narrative-validation labels in the
  main work-order section. State whether a calculation uses recorded production
  or planned cycle time in ordinary language.
- Keep the visible work-order section to its identity, severity, main concern,
  projected effect, why-now statement, and one connected explanation.
- Do not render duplicate operation cards or generic supporting-evidence boards
  below the explanation. Detailed proof belongs in the relevant hover.
- Every hover source must identify an exact database location. Prefer
  `table.id=value`; for an aggregate, list the contributing row IDs and then its
  selection fields.
- An operation hover must explain what the manufacturing step physically does
  and why it was selected as the main concern using its calculated
  counterfactual finish effect.
- A `Watch` hover must show the exact watch rule, current values, and the
  conditions that would move it to `At risk`.

## Cross-work-order pattern rules

- Compare the driving operations across all work orders included in the report.
- Treat a repeat as an exact process pattern only when part number, operation
  number, operation name, and assigned machine all match.
- If only the operation number matches, state plainly that operation numbers are
  reused across routings and do not prove a shared process or cause.
- List every related work order and scheduled-operation row ID in hover proof.
- A repeated process location is useful evidence of a portfolio pattern, but it
  does not establish one physical root cause without linked event evidence.
- whether the delay is local or already spreading

For OTD explanations, the preferred paragraph should make these distinctions
clear:

- `current live execution problem`: the driving operation is already late,
  already past planned finish, or already blocking real downstream work
- `early warning`: the operation is not yet late but current evidence suggests
  the schedule is likely to slip
- `data-limited risk`: the schedule gap is real, but some explanation inputs are
  missing, estimated, stale, or incomplete

## Work-order-first report grouping

The primary report grouping is the work order.

The report must show:

- which work orders are at risk
- each work order's risk classification
- the operations contributing to that classification
- the main supported reason for the work-order risk
- the projected effect on the work-order completion time
- downstream, machine-capacity, and customer effects when supported
- the work-order confidence score and reason

Within each work order, group its operations and order them by operational
importance. Show the operations creating the largest schedule effect first.

Recommended work-order ordering:

1. highest risk classification
2. greatest projected work-order lateness
3. greatest downstream or machine-capacity effect
4. earliest point at which recovery becomes unlikely

Do not classify a work order by simply counting risky operations. TypeScript
must derive the work-order risk from the supplied operation evidence, routing
dependencies, remaining schedule, and configured work-order risk rules.

Each work-order section should follow this shape:

```json
{
  "workOrderId": "WO-8712",
  "risk": {
    "classification": "critical",
    "score": 91,
    "confidence": "moderate"
  },
  "projectedCompletion": "2026-07-23T19:12:00Z",
  "projectedLatenessHours": 9.2,
  "mainReason": "Operation 2043 is projected to finish 6.5 hours late.",
  "contributingOperations": [
    {
      "scheduledOperationId": 2043,
      "operationNumber": 30,
      "riskClassification": "at risk",
      "projectedLatenessHours": 6.5
    }
  ],
  "evidence": []
}
```

The LLM may explain why the supplied work-order classification matters, but it
must not create, raise, or lower the classification.

## Reason and hover policy

Visible report text should stay concise.

Whenever a claim contains a number or important reason, the UI should expose a hover panel, tooltip, or popover that explains the claim.

Important operational entities must also expose hover proof. This includes a
work order, operation, machine, part, customer, or routing step when it appears
in the supervisor narrative or report header.

This is not optional for important metrics.

### Every hover should have 4 sections

- `Why`
- `Calculation`
- `Inputs used`
- `Source records`

These four sections are the minimum traceability requirement.

### Entity hover sections

Entity hovers use these four sections:

- `What it is / does`
- `Why it matters here`
- `Current state`
- `Source records`

Supported entity types are:

- `work_order`
- `operation`
- `machine`
- `part`
- `customer`
- `routing_step`
- `metric`
- `cause_or_signal`

Use the shop-floor operation number in visible text. Keep the internal
`scheduled_operations.id` in `Source records`.

For a machine, state only its proven role and current evidence. If no linked
downtime, unavailability, or planned-window contention is proven, say:
`No additional machine constraint is proven by the supplied evidence.`

### Hover design rules

- The visible text should be short and scannable.
- The hover should explain why the claim is true.
- The hover should show the exact formula or calculation path.
- The hover should list which inputs were used.
- The hover should point to the underlying records or record groups.
- The hover should disappear when the mouse leaves and return when the mouse re-enters.
- The hover should never invent data that is not available.
- If the claim depends on weak or estimated data, the hover must say so.
- For this HTML proof of concept, evidence interaction must remain hover-only.
- The hover should disappear when the pointer leaves the claim and reappear when
  the pointer returns.
- Do not add click-to-pin, touch, keyboard, print, PDF, drawer, or modal behavior
  unless the proof-of-concept requirements change.

## Number traceability rule

Every important number should answer three questions:

1. What does this number mean?
2. How was it calculated?
3. Which records were used?

Examples of numbers that should support hover traceability:

- hours late
- pace gap %
- historical difference %
- number of blocked operations
- number of competing jobs on the same machine
- projected work-order delay
- probability of missing plan
- hours lost to downtime, setup overrun, or upstream wait

## Supervisor narrative density rule

The main paragraph should normally contain no more than four
decision-relevant metrics:

1. work-order lateness or schedule consequence
2. the driving operation's main measured gap
3. one useful historical or pace percentage
4. the projected completion date or one material affected relationship

Do not expose raw ISO timestamps, internal scheduled-operation IDs, formulas,
remaining quantities, rates, sample sizes, or intermediate calculation values
in the main paragraph. Keep them in hover proof.

Dates must be formatted for a supervisor and include an explicit timezone,
for example `27 Jul 2026, 00:30 UTC`. When the organization timezone is
available, prefer that configured local timezone.

Do not repeat the work-order explanation inside every operation card. The
work-order paragraph carries the operational story; operation cards identify
the step, machine, risk state, and dates, with details available through hover.

## Official metric definition rule

Every important metric must have exactly one official definition used across
all reports. Do not let individual prompts, agents, report types, or models
define the same metric differently.

Each official metric definition must include:

- stable metric identifier
- metric version
- plain-language meaning
- exact formula or deterministic logic
- unit
- required inputs
- validity conditions
- rounding and display rules
- treatment of missing, zero, stale, or invalid inputs
- source data domains

Example:

```json
{
  "metricId": "pace_gap_percent",
  "version": "1.0",
  "meaning": "How far the observed production pace is below the pace required to finish on time.",
  "formula": "(required_pace - observed_pace) / required_pace * 100",
  "unit": "percent",
  "requiredInputs": [
    "remaining_quantity",
    "remaining_available_hours",
    "produced_quantity",
    "observed_run_hours"
  ],
  "validWhen": [
    "remaining_quantity > 0",
    "remaining_available_hours > 0",
    "observed_run_hours > 0"
  ],
  "rounding": "one decimal place",
  "invalidResult": "unavailable"
}
```

The LLM must copy the supplied metric value and unit exactly. It must not apply
the formula itself.

## Reason-chip pattern

Prefer layered explanations instead of one dense paragraph.

Recommended layout:

- one-line summary
- bold cause labels
- hover proof for each label or number
- impact lines
- confidence line

Example:

`Operation 2043 is projected to finish 6.5 hours late.`

`Why:`

- `**Slow cycle pace**`
- `**Repeated spindle stoppages**`
- `**Machine conflict**`

`Impact:`

- `Operations 40 and 50 are waiting`
- `WO-8712 may slip by 9.2 hours`

`Confidence:`

- `Moderate`

## Cause ranking rule

Do not list all causes equally.

When several causes contribute, rank them by contribution or importance.

Preferred order:

1. Main cause
2. Secondary cause
3. Additional pressure or contributing condition

If contribution can be quantified, show it in hours, percent, or probability terms.

Example:

- `Main cause: spindle stoppages added 2.1 lost hours`
- `Secondary cause: setup ran 1.4 hours over plan`
- `Additional pressure: upstream material arrived 3.0 hours late`

## Direct impact vs spread impact

When possible, separate:

- `Direct impact`: what is happening to the current operation, machine, or work order
- `Spread impact`: what else is affected downstream or around it

Example:

- `Direct impact: Operation 2043 is projected to finish 6.5 hours late`
- `Spread impact: Operations 40 and 50 are waiting, VMC-14 remains tied up, and WO-8712 may finish 9.2 hours late`

## Historical comparison rule

Do not say only:

`Similar jobs usually run faster.`

Prefer:

`Similar jobs usually complete this step 32% faster based on 14 comparable runs on the same part and operation family.`

Historical comparisons should say:

- comparison group
- baseline statistic used
- sample size when possible
- whether the current run is within normal variation or outside it

### Comparable-job eligibility

A historical run may be included only when the configured comparison rules
confirm the required match for:

- same part or an explicitly mapped part family
- same operation
- same machine or an explicitly mapped machine family
- quantity within the configured comparable range
- same material or an explicitly mapped equivalent material
- same rework status
- minimum valid sample size
- maximum permitted history age

TypeScript must construct and validate the comparison cohort. The LLM must not
choose comparable jobs.

Every historical comparison must expose:

- exact cohort filters
- baseline statistic, such as median or percentile
- current value
- historical baseline value
- difference and unit
- valid sample size after exclusions
- date range used
- excluded-record count and exclusion reasons when available

If any required eligibility rule fails, do not make the historical comparison.
Say that there is not enough comparable history.

## Risk acceleration rule

Report not only current risk but also whether risk is worsening.

Example:

`Projected lateness increased from 2.0 hours to 6.5 hours in the last 3 hours.`

Use this especially when:

- a small issue has become serious quickly
- the recovery window has closed
- the rate of deterioration matters more than the current value alone

## Small-loss accumulation rule

Humans often miss repeated small losses.

The system should catch patterns like:

- many short stoppages
- repeated minor setup overruns
- frequent feed holds
- repeated quality interruptions
- many brief operator absences

Preferred explanation style:

`No single stop was severe, but 19 short stoppages under 6 minutes created 1.8 hours of lost time.`

## Data quality and confidence rule

Never hide data weakness.

Confidence wording should reflect:

- live observed data coverage
- estimated versus observed cycle time
- stale telemetry
- conflicting records
- small or weak historical sample
- missing links between telemetry and run context

Example:

`Confidence is moderate because part of the remaining duration is based on expected cycle time instead of fully observed run data.`

Example:

`Confidence is low because no recent observed cycle data exists for this part on this machine, so the estimate depends mainly on historical expectations.`

## Probability rule

When a probabilistic model exists, prefer probability-aware statements over binary statements.

Example:

`There is a 78% chance this operation misses plan by more than 4 hours.`

Probability claims must also follow the same hover traceability rules.

## Recommendation rule

The agent should recommend an action only when the supplied data supports it.

A recommendation must include:

- the supported problem it addresses
- the operational action
- the expected effect, when deterministically calculated
- important constraints or conflicts
- evidence strength

The LLM must not invent an expected benefit or guarantee an outcome. If the
tools have not calculated the effect of an action, the agent may present it only
as a review option, not as a proven fix.

Prefer:

`Review whether Operation 2071 can use VMC-09; current records show that VMC-09 has a free capacity window from 13:00 to 15:30. The effect on work-order completion has not been calculated.`

Do not write:

`Move Operation 2071 to VMC-09 and the delay will be resolved.`

## LLM output validation and deterministic fallback

Validate every LLM explanation before displaying it.

Validation must confirm that:

- every numeric value occurs in the supplied evidence
- every unit matches the supplied evidence
- every referenced operation exists in the supplied evidence
- every referenced work order exists in the supplied evidence
- no unsupported cause is stated as fact
- no affected operation or work order is omitted when the output contract
  requires it
- no operation, work order, machine, customer, or dependency is invented
- confidence wording matches the supplied evidence quality and score
- every important claim has an evidence object
- the explanation preserves the supplied risk classification
- the explanation follows the benchmark paragraph shape when enough evidence is
  available
- data-quality limitations appear near the end rather than interrupting the
  main narrative
- recommendation or instruction language is not inserted unless the output type
  explicitly asks for an action section

Validation should use structured identifiers and values rather than only
searching the final prose for matching text.

If validation fails:

1. reject the LLM explanation
2. generate a deterministic explanation from the validated evidence
3. clearly display `Explanation source: Validated fallback`
4. record which validation rules failed
5. preserve the original calculated classification, values, and evidence

Deterministic fallback should still aim for the same benchmark structure:

1. main issue
2. why it matters now
3. quantified impact
4. downstream or machine effect when supported
5. confidence or data limitation note

Fallback text may be simpler than the LLM version, but it must not collapse
into an unstructured list of facts.

Recommended provenance metadata:

```json
{
  "explanationSource": "llm",
  "model": "openrouter/provider/model",
  "validation": {
    "passed": true,
    "rulesChecked": [
      "numbers",
      "units",
      "record references",
      "causal support",
      "coverage",
      "confidence",
      "evidence objects"
    ],
    "failures": []
  }
}
```

For a fallback:

```json
{
  "explanationSource": "deterministic fallback",
  "validation": {
    "passed": false,
    "failures": [
      "unsupported cause",
      "missing evidence object"
    ]
  }
}
```

## Recommended evidence panel content

For each hovered metric or reason, the evidence panel should follow this structure:

### Why

- what this claim means in plain language
- why it matters operationally

### Calculation

- exact formula, calculation path, or logic used
- intermediate values when useful

### Inputs used

- planned values
- observed live values
- historical baseline values
- dependency or capacity values
- any assumptions or fallback values

### Source records

- source table names or data domains
- record identifiers when appropriate
- whether the value came from live telemetry, transactional execution data, planning data, or derived analytics

## Suggested evidence JSON contract

Use this contract whenever a number or reason needs traceable hover support:

```json
{
  "label": "Current pace is 18% below required pace",
  "summary": "Current run rate is slower than the rate needed to finish by planned completion.",
  "why": [
    "The operation is not producing fast enough to recover the planned finish time."
  ],
  "calculation": {
    "formula": "(required_pace - actual_pace) / required_pace * 100",
    "steps": [
      "required_pace = remaining_quantity / remaining_available_hours",
      "actual_pace = produced_quantity / observed_run_hours",
      "difference_percent = (required_pace - actual_pace) / required_pace * 100"
    ]
  },
  "inputsUsed": {
    "remainingQuantity": 120,
    "remainingAvailableHours": 2.86,
    "requiredPaceUnitsPerHour": 42.0,
    "producedQuantity": 86,
    "observedRunHours": 2.5,
    "actualPaceUnitsPerHour": 34.4
  },
  "sourceRecords": [
    "scheduled_operations.id=2043",
    "production_runs.id=7812",
    "production_time_logs.run_id=7812"
  ],
  "confidence": {
    "level": "moderate",
    "reason": "Remaining time partly depends on estimated cycle time."
  }
}
```

The same contract can support:

- lateness values
- pace comparisons
- historical comparisons
- machine conflict counts
- blocked operation counts
- customer or work-order delay projections
- probability scores

## Suggested summary schema

Use this shape for report-level reasoning output:

```json
{
  "summary": "Operation 2043 is projected to finish about 6.5 hours late and is now one of the main reasons today’s schedule is slipping.",
  "reasons": [
    {
      "label": "Late by 6.5 hours",
      "severity": "high",
      "evidence": {}
    },
    {
      "label": "Current pace is 18% below required pace",
      "severity": "high",
      "evidence": {}
    },
    {
      "label": "Similar jobs usually complete this step 32% faster",
      "severity": "medium",
      "evidence": {}
    }
  ],
  "impact": [
    "Operations 40 and 50 are waiting for this operation to finish.",
    "VMC-14 is tied up while two other open operations also need that machine.",
    "WO-8712 is likely to finish about 9.2 hours late if the current pace continues."
  ],
  "confidence": {
    "level": "moderate",
    "reason": "Part of the remaining duration is based on expected cycle time instead of fully observed run data."
  }
}
```

## High-value insight families

Future factory reports should prioritize these insight types:

1. `Risk acceleration`
2. `Upstream and downstream cascade risk`
3. `Historical comparison and abnormality detection`
4. `Small recurring losses that create big total loss`
5. `Unreliable data or weak evidence`
6. `Probabilistic completion and confidence-aware forecasting`

Additional useful families:

- cause contribution scoring
- machine-specific degradation
- operator-machine-context effects
- planning realism gaps
- recovery window closure
- intervention value ranking

## Final rule of thumb

Every strong factory insight should let a supervisor say:

`I can see what is wrong, why it is happening, what proves it, what else it will affect, and how much I should trust this conclusion.`

If a report cannot answer those five things, it is not yet intelligent enough.

## Evidence relationship and confidence policy

The TypeScript pipeline calculates and verifies every number, cohort, classification, dependency, confidence score, and relationship that the report may mention. The LLM writes only the short supervisor paragraph from approved evidence. It must not calculate lateness, select comparison cohorts, create joins, decide routing dependencies, invent root causes, modify values, or turn an indicator into a proven cause.

Use these evidence levels consistently:

- `proven`: a direct transactional relationship establishes the claim;
- `recorded`: a person or source system recorded the claim, without necessarily proving causation;
- `inferred`: one unambiguous relationship is derived from verified records; confidence is moderate at most;
- `correlated`: events occurred near one another but attribution or causation is not established; confidence is low;
- `unavailable`: the required relationship or data does not exist; no causal conclusion is permitted.

Render the evidence level and claim confidence as badges at the top of every
hover. A proven numerical metric may use the display label `Calculated`.
Fallback prose must be visibly labelled `Explanation source: Validated
fallback`; accepted model prose must be labelled `Explanation source: Validated
LLM`.

Every important visible claim must have its own confidence and hover evidence. Do not let one overall work-order confidence hide differences between measured cycle performance, remaining-duration estimates, routing projection, machine pressure, and root-cause attribution.

For `correlated` and `unavailable` evidence, the hover must always state:

- what the database proves;
- what it suggests;
- what cannot be concluded;
- why confidence is low or no conclusion is allowed;
- which exact relationship or source record is missing.

Use explicit wording: `Confidence is low to declare [conclusion] because [required relationship or data] is missing.`

This limitation wording is conditional, not boilerplate. Create and show it only
when the report checked that domain and found a relevant record or signal for
the operation, machine, run, or time window. Examples include a matching
downtime interval, an actual setup session, `NO LOAD`, rework status,
`WTG FOR TOOLS`, a stopped state, or a maintenance-labelled event. Planned setup
alone, operator identity alone, and a run timestamp alone are context—not
evidence of a setup, operator, or shift problem. If no relevant anomaly signal
exists, omit that cause domain entirely. Absence of a signal is not evidence
that a cause was checked and disproved.

## Delay reconciliation policy

The projected work-order lateness hover must reconcile:

`accumulated lateness + future routing exposure + separately counted waiting or unavailability - overlap adjustment + unattributed remainder = projected lateness`

Do not count machine unavailability twice when the calendar projection already includes it. When sequential versus parallel routing is not proven, do not add every operation duration. Preserve uncertainty as `unattributedHours`, explain it, and reduce routing-projection confidence. If the result does not reconcile within the explicit rounding tolerance, show a warning and do not render it as a high-confidence claim.

## Historical comparison terminology and cohort policy

Cycle duration uses `longer` or `shorter`. Production rate uses `slower`, `faster`, or `below pace`. Never say a cycle time is `slower`.

The deterministic cohort selector must document current observed cycle, median, percentile range, sample size, history dates, inclusion criteria, exclusion reasons, unavailable criteria, confidence, and source records. It should consider exact or approved part family, operation number and type, exact or approved machine family, comparable quantity, material, rework status, NC program, minimum sample size, maximum history age, and data quality. Missing material, family, or NC-program relationships must be disclosed rather than silently treated as matches.

Use an adaptive bounded history policy rather than loading all available
history. Check 30, 60, 90, then 180 days; use the shortest window containing at
least 30 valid comparable cycles; retain no more than the 50 most recent valid
cycles, with no more than 15 cycles from one completed operation; and withhold
the comparison when fewer than 8 valid cycles or fewer than 3 distinct
completed operations exist after all filters. A lookback window qualifies only
when both the cycle target and distinct-operation minimum are met. Many cycle
events from one job must not be presented as many comparable jobs. The hover
must show the selected lookback, cycle sample size, distinct
completed-operation count, per-operation cap, maximum lookback, overall sample
cap, and why that window was selected.

## Working-calendar capacity policy

Remaining capacity must be calculated in the effective factory-calendar
timezone and must use active `shifts`, shift-linked `shift_breaks`, active
organization-wide `breaks`, the single effective `holiday_calendars` record for
each date, its `weekly_off_rules` and `holiday_dates`, and
`machine_unavailabilities`. Merge overlapping shifts before summing capacity and
merge overlapping break intervals before subtracting them so shared windows are
not double-counted. A machine-unavailability date removes the full local
production day because the source table has date grain, not an hourly interval.

The capacity or shortfall hover must expose the timezone, calendar and shift
records used, number of both break types applied, weekly-off dates, holiday
dates, machine-unavailable dates, and any calendar ambiguity. Do not call an
unavailability record maintenance unless a separate maintenance relationship
supports that conclusion.

## Routing reliability policy

A greater operation number suggests a later routing position but does not prove a blocking dependency. Check confirmed predecessor links, planned-date contradictions, actual starts, produced quantity, and possible parallel execution. Use `may also be affected` for inferred routing. Never say `blocked`, `cannot start`, or `must wait` unless a confirmed dependency supports it.

When predecessor data is missing, say: `Confidence is low to declare Operation [N] as blocked because the database does not contain a confirmed predecessor relationship.`

## Estimated-data policy

When observed cycle time is absent and planned cycle time supplies remaining duration, the visible sentence must say `estimated`. The hover must show planned cycle time, missing observed cycle time, remaining quantity, deterministic calculation, confidence reduction, and source records.

## Root-cause boundaries

Check downtime, machine stoppage, setup, material, quality, tooling, alarms, maintenance, operator, shift, and rework. Keep these limits:

- downtime without a direct production-run link is inferred only when exactly one run overlaps; multiple overlaps are correlated and receive no lost-hours attribution;
- planned setup without an actual setup session cannot prove overrun;
- `NO LOAD` does not prove a material shortage;
- rework status does not prove a defect or responsible process;
- `WTG FOR TOOLS` does not prove a tool failure;
- `STOPPED`, `FEED_HOLD`, `OPTIONAL_STOP`, `PROGRAM_STOPPED`, or `INTERRUPTED` does not identify a failure mode;
- machine unavailability does not prove maintenance;
- operator identity is execution context, not blame;
- timestamp overlap does not prove an exact shift when shift ID, timezone, or non-overlapping windows are missing.

The `main concern` hover must separate proven facts, indicators checked, conclusions not proven, missing relationships, and confidence in the measured problem versus confidence in its cause.

## Rendering and validation policy

Keep formulas, intermediate values, raw IDs, and source-record details out of the visible paragraph. Every important entity and metric must open a structured, keyboard-accessible evidence popover. Metric proof retains `Why`, `Calculation`, `Inputs used`, and `Source records`; entity proof retains `What it is / does`, `Why it matters here`, `Current state`, and `Source records`. Add evidence level, confidence, proven/inferred facts, unsupported conclusion, limitation reason, missing relationships, data-quality issues, and warnings when relevant.

Reject an LLM paragraph that invents a number, operation, work order, machine, relationship, cause, or recommendation; exposes an internal scheduled-operation ID or raw ISO timestamp; uses duration/rate terminology incorrectly; omits `estimated` for estimated remaining duration; presents inferred routing as confirmed blocking; blames an operator; or converts machine-state evidence into a root cause. Use the deterministic work-order fallback and record the rejection reason.
