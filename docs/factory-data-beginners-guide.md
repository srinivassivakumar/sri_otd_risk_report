# Factory Data: A Beginner's Guide for Ultron / MachineZen

This guide is a plain-English map of the manufacturing terms, data, and relationships used in the Ultron repository and MachineZen application. Use it to follow factory meetings, understand dashboards, and ask better questions.

It is a learning guide, not an operating standard. A value is only truly “good” or “bad” after considering the part, operation, machine, shift, production stage, and factory-approved targets.

## Where to start

- In a meeting now? Read the **60-second mental model** and **meeting cheat sheet**.
- Learning the system? Read **How the data relates** and the **worked example**.
- Looking at a dashboard? Read **The main KPIs** and **Good and bad values**.
- Investigating a strange number? Read **Data provenance**, **Ultron data caveats**, and **A safe analysis method**.
- Need a calculation? Jump to the **Quick formula reference**.

## The 60-second mental model

Almost every factory discussion fits into four questions:

1. **What did we promise?** The plan: work order, quantity, routing, machine, dates, setup time, and expected cycle time.
2. **What did we actually do?** The run: who started it, when, how many parts were produced, pauses, rework, and downtime.
3. **What did the machine report?** The evidence: machine state, spindle state, cutting time, part counter, cycle time, and events.
4. **Will we finish on time, and why or why not?** Compare remaining work and actual pace with remaining usable capacity.

In short:

> **Plan → Run → Observe → Decide**

Many disagreements happen because one person quotes the **plan**, another quotes an **operator entry**, and another quotes **machine telemetry**.

## Meeting cheat sheet

| Term | Plain meaning | Useful follow-up question |
|---|---|---|
| Work order (WO) | The production job or business request | Which part, quantity, due date, and operations belong to it? |
| Part number | Identity of the item being made | Is the number exact, including revision and suffix? |
| Operation | One manufacturing step | Which operation number, machine, and predecessor? |
| Routing | Ordered path of operations | Is an earlier operation blocking this one? |
| Target quantity | Required acceptable output | Is this gross output or good/accepted output? |
| Setup time | Time to prepare the machine/process | Is it separated from per-piece cycle time? |
| Cycle time | Time associated with one unit/cycle | Planned, machine cutting, or full elapsed cycle? |
| Production run | Actual execution of an operation | When did it start and what is its status? |
| Production session | Setup, production, or rework segment | Were pauses and shift changes recorded? |
| Throughput/rate | Good units produced per unit of time | Is actual rate at least the required rate? |
| Downtime | Time when expected production cannot occur | Planned or unplanned, and why? |
| Availability | Portion of planned time able to run | Raw state or percentage over a window? |
| Spindle efficiency | Spindle activity relative to observed time | What numerator and denominator are used? |
| Rework | Corrective processing of a nonconforming part | Is it separated from normal output? |
| WIP | Work started but not fully completed | Where is it waiting? |
| Bottleneck | Step constraining the whole flow | Chronic capacity issue or temporary disruption? |
| OTD | On-time delivery | Which milestone and due date define “on time”? |
| OEE | Availability × performance × quality | Are all three components reliable? |
| Baseline | Historical comparison point | How many comparable runs support it? |
| Variance | Difference or spread around a baseline | One-off or repeating pattern? |

## How the main data objects relate

```text
Organization
├── Zones ── Machines ── Tags
├── Users ── operator/supervisor assignments ── Machines
├── Shifts ── Shift breaks
├── Holiday calendars ── Weekly offs / Holiday dates
├── Machine unavailability ── Machines
└── Scheduled operation (the plan)
    ├── belongs to a Work order + Part number
    ├── has an Operation number and target quantity
    ├── is assigned to a Machine
    └── Production run(s) (actual execution)
        ├── Production time log(s) (sessions)
        ├── Downtime event(s) ── Downtime reason
        └── Part event(s) (machine evidence)

Machine
└── Raw metrics (high-frequency telemetry)
    ├── contribute to Part events
    ├── can trigger Downtime events
    └── can trigger dashboard Machine events
```

The most important path is:

> **Work order → scheduled operation → production run → session / downtime / part evidence**

### What one row means

The **grain** tells you what one database row represents. Never add or average a field before knowing its grain.

| Table | One row represents | Layer |
|---|---|---|
| `scheduled_operations` | One operation within a work order | Plan |
| `production_runs` | One execution of a scheduled operation | Run |
| `production_time_logs` | One setup, production, or rework session | Run |
| `downtime_events` | One machine stoppage | Run / Observe |
| `part_events` | One machine part snapshot at a sample time | Observe |
| `metrics` | One metric sample from a machine | Observe |
| `machine_events` | One significant dashboard notification | Observe |
| `machines` | One physical machine | Context |
| `machine_operators` | One operator-assignment period | Context |
| `shifts` | One reusable shift definition | Capacity |
| `shift_breaks` | One planned break within a shift | Capacity |
| `machine_unavailabilities` | One unavailable machine date | Capacity |

## A worked example from plan to risk

Imagine this operation:

| Field | Example |
|---|---:|
| Work order | `WO-5001` |
| Part | `BRACKET-A` |
| Operation | `30 — Finish milling` |
| Target | 10 good parts |
| Planned cycle | 20 minutes/part |
| Planned setup | 60 minutes |
| Machine | `VMC-20` |
| Usable capacity before deadline | 5 hours |

At noon, four parts are complete. Six remain.

### Case A: actual cycle is 30 minutes

- Actual rate = `60 / 30 = 2 parts/hour`.
- Time needed = `6 / 2 = 3 hours`.
- Available capacity = 5 hours.
- Capacity margin = `5 - 3 = 2 hours`.

This looks feasible if there is no uncounted setup, rework, upstream block, or downtime.

### Case B: actual cycle is 60 minutes

- Actual rate = `60 / 60 = 1 part/hour`.
- Time needed = 6 hours.
- Available capacity = 5 hours.
- Shortfall = `6 - 5 = 1 hour`.

The useful conversation is now specific: add capacity, improve pace, remove a constraint, reassign work, or change the commitment.

## Core factory nouns

### Organization, zone, machine, and tags

- **Organization** is the factory/customer boundary. Never mix records from different organizations.
- **Zone** is a physical or functional area, such as a CNC cell.
- **Machine** is the physical asset doing the work.
- **Tag** is a flexible label such as `Critical`, `5-axis`, or `High precision`.

Machines in the same category are not automatically interchangeable. Capability, tooling, NC program, tolerances, operator skill, and historical behavior can differ.

### Work order, part, operation, and routing

- A **work order** is the job/container imported from ERP.
- A **part number** identifies what is being made.
- An **operation** is one manufacturing step.
- The **operation number** expresses sequence: operation 20 normally precedes 30, subject to local routing rules.
- **Routing** is the entire ordered path through those operations.

In this repo, a scheduled step is practically identified by:

```text
organization + work order + part number + operation number
```

For historical comparison, the work-order label is usually less useful. Start with:

```text
part number + operation number
```

Then add machine, program, tooling, operator, or process family when relevant.

### Status lifecycles

```text
Scheduled operation: scheduled → released → completed
                                  ↘ cancelled

Production run:       active ↔ paused → completed
```

- **Scheduled**: planned but not available for execution.
- **Released**: authorized to start.
- **Active**: currently executing.
- **Paused**: temporarily stopped but unfinished.
- **Completed**: execution finished.
- **Cancelled**: withdrawn from the plan.

An old “active” run with no recent events may be a run-lifecycle problem rather than real current production.

### Production run versus production session

A **production run** connects actual execution to the scheduled operation. It tracks start/end, operator, quantity, status, and downtime totals.

A **production time log** is a smaller session within that run:

- `setup` — preparation;
- `production` — normal production;
- `rework` — corrective processing.

One operation may have several runs because of shifts, operator changes, pauses, or restarts. Multiple runs are not automatically bad; understand why the work was segmented.

## Time terms that are often confused

### Setup time

Setup includes fixture preparation, tools, program loading, offsets, first-piece checks, and similar preparation. It is usually a **per-batch or per-run burden**, not a per-part time.

If a 60-minute setup is counted for every piece, the plan is too conservative. If setup is omitted, the plan is too optimistic.

### Planned cycle time

`estimated_cycle_time_minutes` is the plan's expected time per unit. In Ultron it is stored in **minutes** and must be positive.

It answers “What pace did the plan assume?” It does not prove that pace was achieved.

### Machine cycle time

`part_events.cycle_time` is controller-reported cycle data stored in **seconds**. It may represent controller/cutting activity rather than the full wall-clock time consumed by one part.

### Full cycle duration

Full cycle duration is elapsed time from a defensible boundary to accepted part completion. It may include loading, unloading, inspection, inter-cycle delay, and interruptions.

```text
Machine cycle time = controller/cutting evidence
Full cycle duration = elapsed time consumed per accepted part
```

Full duration is often better for capacity and finish prediction. Machine cycle is useful for diagnosing the process itself.

### Lead time, processing time, and waiting time

- **Processing time**: time actively transforming the part.
- **Waiting/queue time**: time before the next activity.
- **Lead time**: total elapsed time from the chosen start to finish.

A part can have a short machining time but a long lead time due to queues between operations.

## Quantity and quality terms

- **Target quantity** is planned required output.
- **Quantity produced** is business/operator-reported progress in the current schema.
- **STANDARD part events** represent normal production evidence.
- **REWORK part events** represent corrective work.
- **Good quantity** should mean accepted conforming units.
- **Scrap** is unusable output. The documented core schema does not expose a complete dedicated scrap model.

Cycle analysis currently assumes:

```text
1 accepted STANDARD machine cycle = 1 produced part
```

The schema has no explicit parts-per-cycle, cavity count, or fixture multiplier. Multi-part cycles need confirmation.

### Cumulative part counter

`part_events.part_count` is a cumulative controller counter. A change from 1,989 to 1,995 suggests six increments. It does **not** mean the current work order produced 1,995 parts.

Counter differences must account for resets, rollovers, rework, missing samples, and job changes.

## Downtime and loss terms

### Planned versus unplanned downtime

- **Planned downtime/unavailability** is known in advance, such as maintenance. It reduces schedulable capacity.
- **Unplanned downtime** is unexpected, such as a breakdown, tool failure, feed hold, or material shortage.

The repo documents:

- `total_downtime_minutes` as expected/planned downtime;
- `actual_downtime_minutes` as unexpected downtime.

The names are easy to misunderstand, so confirm the live application's definition before reporting externally.

### Downtime event

A downtime event contains a start, optional end, machine, source, optional reason, and optional production-run link.

- `end_time = null`: still ongoing.
- `source = auto`: detected by telemetry/service.
- `source = manual`: entered by a person.
- Missing reason: uncategorized, not “no downtime.”
- Missing run link: the affected job is not directly known.

### Frequency versus duration

One 60-minute stop and twenty 3-minute stops lose the same total time but tell different stories. Track both:

```text
Downtime duration = end time - start time
Downtime frequency = event count in a selected window
MTTR = total restoration time / repair events
MTBF = operating time / failures
```

MTTR and MTBF require consistent definitions of failure, repair, and operating time.

## Main KPIs and how to read them

### Progress

```text
Progress % = quantity produced / target quantity × 100
Remaining quantity = max(0, target - produced)
```

Progress alone is neither good nor bad. Forty percent is healthy if 35% of usable time has elapsed, but concerning if 90% has elapsed.

### Actual rate and required rate

Ultron's current risk logic uses:

```text
Actual rate = 3,600 / observed cycle time in seconds
Required rate = remaining quantity / remaining available hours
```

- **Healthy:** actual rate comfortably exceeds required rate.
- **Watch:** actual rate is close to required rate.
- **Concerning:** actual rate is below required rate.

Use compatible units and good/accepted output where possible.

### Projected finish and hours short

```text
Remaining production hours = remaining quantity / actual rate
Projected finish = now + remaining production hours
Hours short = max(0, production hours needed - available hours)
```

`hours_short = 0` means the arithmetic fits current calculated capacity. It does not guarantee success if setup, rework, upstream blocking, breaks, shared-machine demand, or missing data are uncounted.

### Capacity

Calendar time is not productive capacity. Ultron calculates available hours using:

```text
active shifts
- shift breaks
- weekly offs
- holidays
- whole-day machine unavailability
= remaining available hours
```

A powered-on machine does not necessarily have free capacity, and a free slot does not guarantee material, tooling, or an operator.

### Availability

The percentage form is commonly:

```text
Availability % = run time / planned production time × 100
```

Example: seven running hours in eight planned hours gives 87.5% availability.

Raw MachineZen telemetry may instead contain an **availability state code**. The repo trace shows `1` as active and `2` as inactive. Never treat a raw code as a percentage; dashboards can aggregate states into percentages.

Higher is generally better, but honest low availability is more useful than false 100% caused by missing stop data.

### Performance and spindle efficiency

A common performance definition is:

```text
Performance = ideal cycle time × count / run time
```

The repo's part-downtime tool calculates a narrower value:

```text
Machine-cycle efficiency % = total machine cycle time / total full duration × 100
```

Spindle efficiency conceptually compares spindle-active time with a chosen elapsed or powered-on window. The denominator is crucial. Low spindle efficiency may reflect setup, loading, inspection, planned breaks, missing material, or downtime—not automatically poor operator performance.

### Quality

```text
Quality % = good quantity / total produced quantity × 100
```

This requires trustworthy good, rework, and scrap data. Ultron distinguishes STANDARD and REWORK events but does not expose a complete scrap model in the documented core schema.

### OEE

```text
OEE = Availability × Performance × Quality
```

If availability is 90%, performance 80%, and quality 95%:

```text
OEE = 0.90 × 0.80 × 0.95 = 68.4%
```

Do not average the three values. Spindle efficiency alone is not OEE.

### OTD

```text
OTD % = on-time completed deliveries / total due deliveries × 100
```

Agree on the due date, finish milestone, partial deliveries, cancellations, and reschedules before comparing OTD numbers.

### Utilization versus availability

- **Availability** asks how much planned production time the machine could run.
- **Utilization** asks how much a broader total time window was actually used.

A machine may be highly available but underutilized because little work is assigned. It may be heavily utilized but unreliable because frequent stops consume planned time.

## “Good” and “bad” without misleading yourself

Use comparisons in this order:

1. Approved customer or factory commitment.
2. Same part-operation baseline.
3. Comparable machine/process-family baseline.
4. Stable recent history.
5. Temporary starter bands for triage.

| Measure | Healthy signal | Watch signal | Concerning signal |
|---|---|---|---|
| Actual vs required rate | Clearly above | Close | Below |
| Projected finish | Before deadline with buffer | Near deadline | After deadline |
| Hours short | `0`, credible inputs | `0`, little buffer | Greater than `0` |
| Cycle vs baseline | Within normal variation | Repeatedly above typical | Sustained large inflation |
| Rework | Rare and stable | Rising or clustered | Repeated/systemic |
| Downtime | Low and understood | Increasing | Long active/repeating cause |
| Telemetry | Recent and continuous | Delayed/intermittent | Missing or stale |
| Quantity vs cycles | Expected match | Explainable difference | Large unexplained mismatch |
| Historical confidence | 5+ usable runs | 3–4 usable runs | 0–2 usable runs |

As a temporary cycle triage only, “near plan” might mean within roughly ±10%, “watch” 10–25% slower, and “investigate” more than 25% slower. Replace these with real part-operation distributions when available. Very fast cycles can also be invalid, incomplete, or incorrectly linked.

### Historical strength in Ultron

- 0 comparable runs: no baseline; low confidence.
- 1–2: limited history.
- 3–4 defensible runs: usable history.
- 5+: strong history.

The historical implementation uses relative IQR (`IQR / median`):

| Relative IQR | Stability |
|---:|---|
| Up to 0.15 | Stable |
| Above 0.15 to 0.30 | Variable |
| Above 0.30 | Highly variable |

Confidence labels are:

| Score | Label |
|---:|---|
| 0.75–1.00 | High |
| 0.45–0.74 | Medium |
| Below 0.45 | Low |

Confidence says how trustworthy the evidence is, not whether performance is good. There can be high-confidence bad performance or low-confidence apparent good performance.

## Patterns hidden by averages

### Ramp-up or first-piece penalty

Suppose planned cycle is 20 minutes and actual full cycles are:

```text
50, 40, 30, 20, 21, 20, 20 minutes
```

The average is about 29 minutes, but the better insight is a first-three-piece ramp-up followed by stable ~20-minute production. Future planning may need an explicit first-piece or first-N allowance.

### Late start versus slow execution

- **Late start:** began after planned start but ran at a healthy pace.
- **Slow running:** began on time but cycle duration was too high.
- **Stop-start execution:** base pace was fine but interruptions caused the miss.

These need different actions: release/material discipline, process improvement, or downtime reduction.

### Stable but slow versus fast but variable

A stable 25-minute cycle against a 20-minute plan is predictably underplanned. Cycles of 12, 18, 35, 60, and 15 minutes may average reasonably but are hard to schedule reliably.

### Bottleneck and downstream impact

If operation 30 is incomplete, operation 40 may be upstream blocked even if its machine is idle. The best recovery action is at the constraint that changes final delivery, not necessarily the machine showing the reddest local metric.

## Data provenance: where did the number come from?

| Source | Example | Strength | Common weakness |
|---|---|---|---|
| ERP/plan | target, date, estimated cycle | Business commitment | Can be stale or optimistic |
| Operator entry | quantity, start/pause/end | Adds business context | Can be late or inconsistent |
| Machine telemetry | spindle, counter, cutting | Physical high-frequency evidence | Can be absent, noisy, or unlinked |
| Derived analytics | rate, projection, risk | Combines evidence | Only as sound as inputs/formula |

A good statement includes provenance:

> The operator reports 25 completed parts, but only 19 linked STANDARD cycles are present, so business progress is usable while cycle-based pace has reduced confidence.

Do not blame a person when sources disagree. First check the data model, run links, counter behavior, timestamps, multi-part fixtures, and entry workflow.

## Important Ultron / MachineZen data caveats

The repository's `data-flow-trace.md` is a point-in-time investigation, not a guarantee about current live data.

### Missing telemetry does not mean no production

A traced machine had manually reported output but no raw metrics or part events. Say “telemetry unavailable,” not “produced nothing,” unless output is independently confirmed as zero.

### Telemetry may not be linked to the run

The trace found weak run linkage for part and downtime events. Time overlap can support an inference, but confidence should be reduced—especially when multiple runs overlap on one machine.

### Machine identifiers have different types

Business tables use integer `machines.id`. Raw `metrics` and `part_events` use text identifiers that may match machine names such as `VMC-20`. A failed join can produce false missing data.

### Part-number typos split history

A missing zero, suffix, or revision can create separate histories and apparent duplicates. Normalize only with controlled rules.

### Part-event count is not necessarily output quantity

Part events may be sparse snapshots and their counter is cumulative. Operator quantity, STANDARD event count, and counter increments can disagree. Use business quantity for remaining progress and machine cycles for pace only when defensible.

### Session duration may not equal spindle time

The trace found examples where spindle time equaled full session duration, implying the spindle ran every minute. Validate this against raw telemetry before comparing people or machines.

### Shift breaks may be missing

If shifts exist but breaks are absent, capacity can be overstated and a “fits before deadline” result can be too optimistic.

### Planned unavailability may be incomplete

No unavailability row may mean “available” or merely “not maintained in this system.”

### Units differ

- planned cycle: minutes;
- machine cycle: seconds;
- CNC counters: machine-native units requiring confirmation;
- many core timestamps: time-zone-aware;
- shift start: local time without a date.

A 20-minute plan and 1,200-second observation are equal.

### Very short cycles are not automatically excellent

The cycle-quality design flags durations below 25% of baseline as suspicious and below 10% as very suspicious. A roughly one-minute spindle episode below 5% of plan may be a warmup/setup candidate when context supports it.

Duration alone is insufficient. Check position, spindle behavior, rework, counter changes, and the surrounding normal pattern.

## A safe way to analyze any operation

### 1. Identify the exact work

- organization;
- work order;
- exact part number/revision;
- operation number/name;
- assigned machine;
- target and due time.

### 2. Reconstruct the plan

- planned start/finish;
- setup allowance;
- planned cycle and unit;
- quantity;
- shifts, breaks, holidays, and unavailability;
- upstream dependencies.

### 3. Check execution

- actual start/end;
- status;
- produced and remaining quantity;
- operator/session changes;
- setup, normal production, and rework.

### 4. Check physical evidence

- latest telemetry timestamp;
- machine and spindle states;
- STANDARD and REWORK events;
- counter increments;
- observed cycles;
- downtime and reasons.

### 5. Check data quality before performance

- missing links;
- stale telemetry;
- quantity/cycle mismatch;
- units and time zones;
- overlapping runs;
- suspicious short cycles;
- part-number variations.

### 6. Compare demand with capacity

```text
Remaining work = remaining quantity × credible cycle duration
Available capacity = usable shift time before deadline
Margin = available capacity - remaining work
```

Then include setup, likely downtime, rework, upstream constraints, and confidence.

### 7. Separate decision, evidence, and confidence

> **Decision:** Watch; little schedule buffer remains. **Evidence:** Six parts remain, observed pace needs 4.8 hours, and usable capacity is 5 hours. **Confidence:** Medium because breaks are not configured and only three comparable historical runs exist.

## Decoding common meeting statements

### “Availability is down, but performance is okay.”

The machine runs at an acceptable pace when running, but stops consume too much planned time. Investigate stop causes before cycle optimization.

### “Efficiency is high, but output is low.”

Possible causes include low utilization, insufficient scheduled work, small targets, long setup, blocked material, or a narrow efficiency denominator.

### “Average cycle is on plan, but the job is late.”

Check late start, setup, waiting, rework, downtime, breaks, and queues. Cutting pace alone may be healthy.

### “The machine is the bottleneck.”

Ask whether demand exceeds sustainable capacity and downstream flow is constrained. A busy machine is not automatically the bottleneck.

### “The operator is slow.”

Control for part, operation, machine, program, tooling, shift, setup, rework, and data quality before comparing operators.

### “We need more buffer.”

Ask which measured variation the buffer covers. Arbitrary buffer can hide process or data problems.

### “The dashboard says zero.”

Ask whether it means a measured zero, missing data converted to zero, no linked records, stale telemetry, or an empty time window.

## Questions worth asking in meetings

- Which exact part and operation?
- Is the number planned, human-entered, machine-observed, or calculated?
- What is the unit and time window?
- Does cycle time mean cutting time or full elapsed time?
- Are setup, breaks, rework, and planned downtime included?
- Is quantity good output, total output, or a cumulative counter?
- Is the job late from a late start, slow pace, or frequent stops?
- Is an upstream operation blocking it?
- How many comparable runs support the baseline?
- Is telemetry current and linked to this run?
- What action changes the delivery outcome?
- How confident are we, and what fact could change the conclusion?

## Quick formula reference

```text
Remaining quantity = max(0, target - produced)

Progress % = produced / target × 100

Actual rate (parts/hour) = 3,600 / cycle time in seconds

Required rate = remaining quantity / remaining available hours

Remaining production hours = remaining quantity / actual rate

Hours short = max(0, production hours needed - available hours)

Availability % = run time / planned production time × 100

Quality % = good quantity / total quantity × 100

OEE = availability × performance × quality

Downtime minutes = (end time - start time in seconds) / 60

Machine-cycle efficiency % = machine cycle time / full duration × 100

Relative historical IQR = (75th percentile - 25th percentile) / median
```

## Repository source map

- [`context.md`](../context.md) — business framing and insight direction.
- [`data-flow-trace.md`](../data-flow-trace.md) — plan/run/observe trace and broken links.
- [`cycle-data-quality-analysis-spec.md`](../cycle-data-quality-analysis-spec.md) — evidence and confidence rules.
- [`docs/tables/index.md`](./tables/index.md) — table-by-table dictionary.
- [`tools/computeOperationRiskFeatures.ts`](../tools/computeOperationRiskFeatures.ts) — rate and finish-risk calculations.
- [`tools/getRemainingCapacity.ts`](../tools/getRemainingCapacity.ts) — capacity calculations.
- [`tools/computeHistoricalBaseline.ts`](../tools/computeHistoricalBaseline.ts) — stability and confidence.
- [`tools/calculatePartDowntime.ts`](../tools/calculatePartDowntime.ts) — cycle and downtime calculations.

## Final rule of thumb

When someone presents a factory number, mentally complete:

> For **this part and operation**, on **this machine and time window**, the **planned / human-entered / machine-observed / calculated** value is **X with this unit**, compared with **this target or credible baseline**, based on **this amount and quality of evidence**, so the decision is **Y**.

If those blanks cannot be filled, clarify the data before judging the factory, machine, or person.
