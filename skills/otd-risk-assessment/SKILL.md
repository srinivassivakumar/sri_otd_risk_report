---
name: otd-risk-assessment
description: Governs evidence interpretation for operation- and work-order-level OTD risk reports. Use when classifying, prioritizing, reviewing, or explaining schedule risk from a trusted evidence graph.
---

# OTD Risk Assessment

<!-- Simple explanation: This section says to trust the supplied results and not make up or recalculate any numbers. -->
## Trust the calculation layer

- Accept supplied operation and work-order classifications as final.
- Never invent, estimate, recalculate, round, raise, or lower a supplied value or verdict.
- Omit failed computations and on-track work unless the report contract explicitly requests them.
- Treat the evidence graph, claim identifiers, relationship strengths, confidence, and source records as the only factual basis.

<!-- Simple explanation: These are the fixed rules used to decide whether work is on track, needs watching, or is at risk. -->
The deterministic policy remains:

- Treat `notStarted: true` as “no production-run actual start is linked after the planned start,” not as proof that the machine was idle.
- Treat `notStarted: true` and `upstreamBlocked: true` as independently decisive `at risk` flags.
- Otherwise treat `hoursShort = 0` as on track, `0 < hoursShort <= 2` as watch, and `hoursShort > 2` as at risk.
- Escalate watch to at risk when upcoming unavailability is positive.
- Do not escalate on-track work solely for upcoming unavailability.

<!-- Simple explanation: This section explains how strongly each piece of evidence can support a statement in the report. -->
## Interpret relationship strength

- Treat `direct` evidence as recorded against the operation or run.
- Treat `derived` evidence as a trusted deterministic calculation.
- Describe `inferred` evidence cautiously with wording such as `appears`, `is exposed`, or `is planned to overlap`.
- Treat `correlated` evidence only as a warning signal. Never state that it caused the delay.
- Call an operation a driving or controlling step only when the supplied work-order impact identifies it.
- Distinguish operation lateness from work-order lateness. Never assume all local delay reaches the final commitment.

<!-- Simple explanation: This section tells the report to show supervisors the most important and urgent problems first. -->
## Prioritize supervisor value

Rank candidate claims by:

1. commitment and work-order effect;
2. current urgency;
3. measured contribution;
4. evidence strength;
5. distinctiveness from other claims.

Prefer the strongest explanation of what is wrong, why it matters now, and what work is affected. Avoid double-counting the same lost time as downtime, slow pace, and capacity loss unless the supplied loss attribution separates those categories.

- Require every projected-delay claim to identify its strongest supported schedule driver.
- Separate the schedule arithmetic into accumulated lateness, remaining routing exposure, overlap adjustment, and unattributed delay when those values are supplied.
- Treat unattributed delay as unresolved schedule time, not as a physical root cause.
- If no physical cause is linked, explain the strongest proven condition and state the relevant missing relationship instead of inventing a justification.
- Mark the root-cause limitation for visible narration whenever the schedule reason is supported but its physical cause is not established.
- Never serialize operations solely by operation number. Require confirmed predecessor relationships before propagating one operation's delay through later operations.
- Do not mark a later operation blocked before its planned start. For an inferred predecessor, also require planned dates to support the claimed order.
- Treat a smaller operation number with later planned dates as contradictory routing evidence, not as an upstream blocker.
- Withhold the work-order late-hour total when independent operation evidence does not prove final lateness or when any material forecast time remains unattributed.
- Keep the authoritative driving operation identical across calculation, claim selection, narrative, and rendering.

<!-- Simple explanation: This section says to keep the supplied confidence rating and clearly mention only known limits in the evidence. -->
## Preserve confidence

- Use the supplied confidence level.
- Explain the actual evidence limitations instead of repeating a fixed confidence sentence.
- Treat missing quantity, missing start time, estimated cycle time, stale evidence, weak history, or inferred relationships as confidence limits only when supplied.
- Check machine part activity separately from production-run linkage. When part events exist but lack `production_run_id` and `scheduled_operation_id`, report a linkage gap and never assign those cycles to the operation without a validated relationship.
- For a missed start, review the supplied previous completed machine run, open paused runs, overlapping downtime, weekly-off or holiday calendar, planned machine unavailability, and operator-assignment evidence.
- A weekly-off or holiday at the planned start is a proven schedule-to-calendar conflict. Unlinked machine downtime and stale paused runs are possible contributors only.
- Treat a previous job as a cause only when its recorded end is later than the target planned start. If it ended beforehand, state that a completed previous-job overrun is not supported.
- Never infer operator absence from a missing start. An assignment does not prove attendance, and unavailable attendance or leave evidence must stay unavailable.
- Distinguish these three states: linked production start; unlinked machine part activity; and no observed part activity in the checked window.

<!-- Simple explanation: This tool gathers and calculates the evidence once, so the AI should explain its results instead of calculating them again. -->
The `prepareOtdEvidenceGraph` tool performs database retrieval, production-linkage checks, calculations, classification, relationship building, and claim construction once for the complete batch. Do not rerun those calculations in the model.
