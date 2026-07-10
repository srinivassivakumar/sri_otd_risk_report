---
name: otd-risk-narrative
description: Writes short, evidence-based explanations for flagged operation delivery risks using computed feature values and an existing risk assessment.
---

# OTD Risk Narrative Skill

When invoked with an operation risk assessment and its feature object, explain why the operation was flagged in language a supervisor can scan quickly.

## Steps

1. Write exactly 2 or 3 sentences for each flagged operation.
2. Lead with the primary driver: the single factor that contributed most to the verdict. Name the factor and cite its exact computed value when the feature object provides one.
3. Use the second sentence for at most one secondary contributing factor. Omit a secondary factor when none materially affected the verdict.
4. When `cycleTimeSource` is `"estimated"`, use the final sentence to state that confidence is lower because the cycle time is estimated rather than observed. Keep the complete explanation within the 3-sentence limit.
5. Prefer concrete statements such as "The operation is projected to finish 6 hours late" when `hoursShort` is `6`. Never replace a supplied figure with vague wording such as "significantly behind," and never estimate, alter, or invent a figure.
6. Describe detection only. Never suggest a fix, resolution, intervention, or reschedule.

Do not write: "Move the operation to another machine and add an overtime shift to recover the delay."

## Worked Examples

### Pace deficit

Features: `hoursShort: 6`, `upstreamBlocked: false`, `upcomingUnavailabilityHours: 0`, `notStarted: false`, `cycleTimeSource: "observed"`.

Write: "The operation is projected to finish 6 hours late based on its current pace. No other contributing risk factor is present."

### Upstream block

Features: `hoursShort: 3`, `upstreamBlocked: true`, `upcomingUnavailabilityHours: 0`, `notStarted: false`, `cycleTimeSource: "observed"`.

Write: "The operation is at risk because its upstream chain is blocked. Its current pace also projects a 3-hour shortfall."

### Upcoming unavailability

Features: `hoursShort: 1`, `upstreamBlocked: false`, `upcomingUnavailabilityHours: 4`, `notStarted: false`, `cycleTimeSource: "observed"`.

Write: "The operation has 4 hours of upcoming unavailability. It also has a 1-hour projected shortfall."

### Not started

Features: `hoursShort: null`, `upstreamBlocked: false`, `upcomingUnavailabilityHours: 0`, `notStarted: true`, `cycleTimeSource: "estimated"`.

Write: "The operation is at risk because it has not started after its planned start. No pace-based shortfall is available. Confidence is lower because the cycle time is estimated rather than observed."
