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

- 4 to 6 short sentences for the main explanation
- 1 sentence if only a compact summary is needed

Do not force all five parts when evidence is missing. Use only what is true and supported.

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

Do not copy it literally for all reports. Use it as a style and structure benchmark.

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

1. `main_issue`
2. `why_now`
3. strongest quantified driver such as `pace_vs_plan` or decisive shortfall
4. `history_comparison` when it strengthens the case that this is not normal
5. `downstream_effect`
6. `machine_conflict`
7. `customer_or_work_order_impact`
8. `risk_acceleration` or `micro_loss_pattern` when materially important
9. `data_quality_note`
10. `confidence_note`

When evidence is missing, omit the slot cleanly. Do not replace it with generic
phrases.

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

This is not optional for important metrics.

### Every hover should have 4 sections

- `Why`
- `Calculation`
- `Inputs used`
- `Source records`

These four sections are the minimum traceability requirement.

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
3. clearly mark the explanation as `deterministic fallback`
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
