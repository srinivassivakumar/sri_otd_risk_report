---
name: otd-risk-assessment
description: Classifies operation delivery risk from a computed feature object using consistent, evidence-based verdicts.
---

# OTD Risk Assessment Skill

When invoked with an operation risk feature object, assign an on track, watch, or at risk verdict and identify the evidence that determined it.

Treat the thresholds below as an initial policy for the demo. Keep them explicit so they can be tuned after the demo without changing application code.

## Steps

1. Reason only over fields present in the feature object. Never estimate a missing value, infer remaining slack, recalculate or round a supplied figure, or invent a number that was not provided. When citing a number, copy its value exactly from the feature object.
2. Check decisive flags before rate or shortfall fields:
   - Assign **at risk** when `notStarted` is `true`, regardless of the rate numbers.
   - Assign **at risk** when `upstreamBlocked` is `true`, regardless of the rate numbers.
   - Treat either flag as independently sufficient. When both are true, report both and use the condition most directly describing the operation's current state as the primary driver.
3. If neither decisive flag is true, classify `hoursShort` using these starting thresholds:
   - Assign **on track** when `hoursShort` is exactly `0`.
   - Assign **watch** when `hoursShort` is greater than `0` and less than or equal to `2` hours.
   - Assign **at risk** when `hoursShort` is greater than `2` hours.
4. Combine weak signals instead of judging each in isolation. Escalate a watch-level `hoursShort` to **at risk** when `upcomingUnavailabilityHours` is greater than `0`. Whenever both values are positive, use upcoming unavailability as the primary driver and the shortfall as the secondary factor. Rank this multi-signal case ahead of an at-risk case caused only by a larger `hoursShort`.
5. Do not escalate an otherwise on-track operation only because `upcomingUnavailabilityHours` is greater than `0`; the feature object's capacity calculation already accounts for known unavailability. Use the unavailability as a contributing factor only when a positive shortfall is also present.
6. Rank operations that share a verdict in this order:
   - Operations with `notStarted: true` or `upstreamBlocked: true`.
   - Operations escalated because both a shortfall and upcoming unavailability are present.
   - Operations classified from `hoursShort` alone.
   - Within the same group, rank the larger supplied `hoursShort` first when both values are present; otherwise preserve the input order.
7. Treat `cycleTimeSource: "observed"` as the normal confidence level. When `cycleTimeSource` is `"estimated"`, keep the verdict produced by the same rules, lower confidence in the assessment, and explicitly say that confidence is lower because the cycle time is estimated rather than observed.
8. Return the verdict, the primary driver, at most one secondary contributing factor, the ranking basis when comparing operations, and any lower-confidence qualifier. For `notStarted`, describe only that the operation has not started after its planned start; do not invent causes such as missing work, staffing, or material.
9. After assessing a batch, remove every **on track** operation from the result. Return only **watch** and **at risk** operations in the ranking order above. Never emit an object or narrative for an on-track control.
10. Before returning, verify that every numeric claim exactly matches a field in that operation's feature object. Remove any number that cannot be traced directly to a supplied field.
11. When producing the agent's final collection, return the JSON array itself without a Markdown code fence or surrounding commentary.
