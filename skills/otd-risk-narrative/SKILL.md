---
name: otd-risk-narrative
description: Writes short, evidence-based explanations for flagged operation delivery risks using computed feature values and an existing risk assessment.
---

# OTD Risk Narrative Skill

When invoked with an operation risk assessment and its feature object, explain why the operation was flagged in language a supervisor can scan quickly.

## Steps

1. Write a narrative only for a **watch** or **at risk** operation. Omit **on track** operations entirely.
2. Write exactly 2 or 3 complete sentences for each flagged operation. Do not use fragments, labels, plus signs, parenthetical notes, or shorthand.
3. Lead with the primary driver: the single factor that contributed most to the verdict. Name the factor and cite its exact computed value when the feature object provides one.
4. When both `upcomingUnavailabilityHours` and `hoursShort` are positive, lead with the exact upcoming-unavailability value and use the exact shortfall value in the second sentence.
5. Use the second sentence for at most one secondary contributing factor. When no secondary factor exists and the cycle time is observed, state that no other contributing risk factor is present so the narrative still contains 2 sentences.
6. When `cycleTimeSource` is `"estimated"`, use the final sentence to state exactly: "Confidence is lower because the cycle time is estimated rather than observed." Keep the complete explanation within the 3-sentence limit.
7. Copy every number exactly from the feature object. Never recalculate, round, alter, or invent a figure. Before returning, verify that each numeral in the narrative appears in the supplied feature object; otherwise remove it.
8. For `notStarted: true`, say only that the operation has not started after its planned start. Do not speculate about missing work, materials, staffing, or any other cause.
9. Prefer concrete statements such as "The operation is projected to finish 6 hours late" when `hoursShort` is `6`. Never replace a supplied figure with vague wording such as "significantly behind."
10. Describe detection only. Never suggest a fix, resolution, intervention, or reschedule.
11. Before returning, count the sentences and confirm there are exactly 2 or 3, including the required confidence sentence when cycle time is estimated.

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

### Upcoming unavailability with estimated cycle time

Features: `hoursShort: 9.13`, `upstreamBlocked: false`, `upcomingUnavailabilityHours: 24`, `notStarted: false`, `cycleTimeSource: "estimated"`.

Write: "The operation has 24 hours of upcoming unavailability. It also has a 9.13-hour projected shortfall. Confidence is lower because the cycle time is estimated rather than observed."

### Not started

Features: `hoursShort: null`, `upstreamBlocked: false`, `upcomingUnavailabilityHours: 0`, `notStarted: true`, `cycleTimeSource: "estimated"`.

Write: "The operation is at risk because it has not started after its planned start. No pace-based shortfall is available. Confidence is lower because the cycle time is estimated rather than observed."
