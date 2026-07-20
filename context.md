# Ultron Working Context

## Current objective

Capture the current business, data, and product thinking so work can branch without losing the reasoning flow.

The main direction is:

- understand the manufacturing data model from a business perspective
- move beyond simple sums/averages into qualitative, decision-ready insights
- use the data to generate recommendations that management may choose to execute

This is explicitly a recommendation system, not an auto-control system.

## Business framing

The core business problem is:

- manufacturing companies plan work one way
- reality on the floor is more inefficient and variable than planned
- they usually lack data-driven intelligence to explain the gap and improve future decisions

The value proposition is not just reporting what happened. It is:

- explain why schedule reality differs from the plan
- predict likely issues earlier
- recommend better assignments, buffers, sequencing, and interventions

Primary users:

- CEO / top management
- planners / schedulers
- shop-floor supervisors

Operators are not the current focus.

## Management needs by level

### Executive / CEO

Needs:

- on-time-delivery visibility
- why OTD is slipping
- whether misses are driven by planning, execution, machine instability, or mixed causes
- recurring structural patterns worth management action

Does not need:

- low-level per-part or per-operator operational detail unless it rolls up into a pattern

### Supervisors / planners

Needs:

- which jobs are likely to go late
- what historical behavior is relevant for this job
- best operator / machine / assignment recommendation
- best recovery or mitigation action
- what should change in the next schedule

## Operating model for insights

The operational loop has been reframed as:

- `Plan the work`
- `Run the work`
- `Observe the floor`

This was added as a dedicated HTML graph tab to isolate the main business-operational flow.

## Data understanding

Important note:

- the `data/` folder is empty
- schema understanding comes from `docs/tables/*.md`
- this work is documentation-driven right now, not live DB introspection

### Main operational domains

The three main domains for insight generation are:

- `Planning`
- `Execution`
- `Telemetry / floor observation`

But supporting context still matters:

- machines
- shifts and breaks
- holidays / weekly offs / machine unavailability
- users / operator assignments
- zones / tags where useful

Reason:

- without those tables, planning vs execution vs telemetry cannot be interpreted properly

## Key schema interpretation

### Planning

Main tables:

- `public.scheduled_operations`
- `public.downtime_reasons`

Supporting planning/capacity context:

- `public.shifts`
- `public.shift_breaks`
- `public.holiday_calendars`
- `public.weekly_off_rules`
- `public.holiday_dates`
- `public.machine_unavailabilities`

### Execution

Main tables:

- `public.production_runs`
- `public.production_time_logs`
- `public.downtime_events`

### Observe the floor / telemetry

Main tables:

- `public.machine_events`
- `public.metrics`
- `public.part_events`

### Asset / assignment context

Relevant tables:

- `public.machines`
- `public.machine_operators`
- `public.machine_supervisors`
- `public.users`
- `public.zones`
- `public.tags`
- `public.machine_tags`

## High-value insight direction

The target is to generate insights that map to real management decisions, not just descriptive metrics.

Each insight should ideally map to one of:

- a scheduling decision
- a machine assignment decision
- an operator assignment decision
- a maintenance / service decision
- a recovery / escalation decision
- a policy change for future planning

## Important example from the discussion

Example pattern:

- planned cycle time = `20 min`
- actual cycle sequence = `50, 40, 30, 20, 21, 20, 20`

Interpretation:

- this should not be treated as simply "average cycle time"
- this indicates a repeatable ramp-up or first-piece penalty
- the first 3 operations take materially longer before steady-state production begins

Potential recommendation:

- if this operation or a similar one appears again, schedule extra allowance for the first 3 pieces
- separate `startup / ramp-up time` from `steady-state cycle time`

This is the style of business insight the product should aim for.

## Emerging insight families

### 1. Planning realism insights

Examples:

- first-piece / first-N-piece ramp-up penalty
- setup burden hidden inside cycle assumptions
- part-operation combinations that are consistently underplanned
- machine-specific cycle inflation for the same operation
- jobs that are feasible only after adding realistic historical buffer
- schedule assumptions that ignore repeated downtime patterns

### 2. Execution effectiveness insights

Examples:

- late start vs slow running vs stop-start execution
- operators who are strong or weak in specific contexts
- rework-heavy operations
- jobs where downtime clustering drives lateness more than base cycle time
- operators who are slower but more stable

### 3. Machine behavior insights

Examples:

- machines whose performance degrades as load rises
- machines that show growing variability before formal maintenance need
- machines that are better for some part/operation families than others
- hidden micro-stoppages before downtime is formally logged
- recurring first-piece delays on specific machines

### 4. Assignment intelligence insights

Examples:

- best operator for a part-operation family
- best machine for a part-operation family
- best operator-machine pairing
- pairings to avoid due to slow ramp-up or unstable execution
- jobs that recover fastest when reassigned early

### 5. Flow and recovery insights

Examples:

- if one operation slips, which downstream work orders are impacted
- which delay must be escalated now
- where resequencing or reassignment will recover the most schedule
- which bottleneck point has the highest leverage

## Design principles established

### 1. Similarity should not rely on work order labels

Work orders are just labels/containers.

Repeated manufacturing should likely be reasoned about using things like:

- `part_no`
- operation
- machine context
- operator context
- possibly part family / process family later

The exact similarity definition is still open.

### 2. The system should move beyond tribal knowledge

Current state in many plants:

- generic beliefs like "this operator is bad"
- generic maintenance schedules
- static schedule assumptions

Desired future state:

- context-specific intelligence
- evidence-based assignment recommendations
- historically grounded planning assumptions

### 3. Insights should be categorized by decision type

Each insight should act as one of:

- `diagnostic` - why it happened
- `predictive` - what is likely to happen
- `prescriptive` - what should be done now
- `policy` - what should become standard planning logic next time

The ramp-up example is especially a `policy insight`.

## Tools and agents already implemented

There is already a concrete business workflow in the repo: `OTD / operation delivery risk`.

### Implemented tools

- `tools/getOpenOperations.ts`
  - finds operations still in play
  - includes scheduled/released operations and those with active/paused production runs

- `tools/getOperationProgress.ts`
  - returns quantity produced, downtime, actual start time
  - derives observed cycle time from recent `part_events`

- `tools/getRemainingCapacity.ts`
  - computes remaining available machine hours
  - uses shifts, breaks, holidays, weekly offs, and machine unavailability

- `tools/getUpcomingUnavailability.ts`
  - returns upcoming machine unavailability records

- `tools/getUpstreamChainStatus.ts`
  - checks whether an operation is blocked by incomplete prior operations in the same work order

- `tools/computeOperationRiskFeatures.ts`
  - orchestrates the above tools
  - outputs deterministic delivery-risk features for one operation

- `tools/generateOtdRiskHtml.ts`
  - converts flagged operations into a static HTML report grouped by machine

- `docs/tools/generateDbBusinessGraphHtml.ts`
  - generates the interactive schema/business graph HTML

- `tools/sayHello.ts`
  - non-business scaffold/demo tool

### Implemented agents

- `agents/otdRiskAgent.ts`
  - uses tools and skills to assess open operations
  - returns watch / at-risk results
  - generates HTML output

- `agents/hello.ts`
  - scaffold/demo agent

### Implemented skills

- `skills/otd-risk-assessment/SKILL.md`
  - classifies `on track` / `watch` / `at risk` from feature objects

- `skills/otd-risk-narrative/SKILL.md`
  - writes short supervisor-facing explanations for flagged operations

- `skills/hello/SKILL.md`
  - scaffold/demo skill

### Current product implication

The repo already supports one real, decision-oriented business workflow:

- identify open operations at delivery risk
- explain the likely reason
- surface results in an HTML report

What is not yet built:

- broader qualitative business insight tools across planning, execution, telemetry, assignment, and recovery

## Graph/documentation work already done

Interactive documentation artifact:

- `docs/db-business-graph.html`

Generator:

- `docs/tools/generateDbBusinessGraphHtml.ts`

Key UI behavior implemented:

- interactive node graph of tables
- click a node to inspect table purpose and columns
- click a node to reveal only its relevant connections
- floating inspector instead of persistent sidebar
- simplified layout to reduce clutter
- third tab for `Plan / run / observe`

Source of truth:

- generated from `docs/tables/*.md`

## User preferences / intent observed

- wants deeper business interpretation, not shallow BI metrics
- wants help thinking in terms of management-impact insights
- values concrete recommendation logic
- does not want to lose flow while branching work
- is open to questions that sharpen the business meaning of recommendations

## Open questions that were being shaped

These still need better business definition:

1. Similarity definition
- what best defines "same job comes again"?
- same part number?
- same operation type?
- same part family/process family?

2. Optimization target
- best average performance?
- most predictable performance?
- lowest rework?
- fastest recovery under delay?

3. Highest-value supervisor recommendations
- if a supervisor only gets 3 recommendations per shift, which 3 matter most?

4. Attribution model
- when management asks "who or what was responsible", how should causality be framed?
- planning assumption
- machine condition
- operator execution
- supervision / assignment choice
- upstream dependency
- mixed / unknown

5. Recommendation posture
- conservative / safest
- aggressive / fastest
- context-dependent

## Suggested next continuation point

Continue from:

- define the recommendation taxonomy
- define similarity logic for repeat jobs
- define how to separate executive insights from supervisory insights
- identify which insights can already be supported by current tables and tools
- identify which require additional derived features or historical modeling
