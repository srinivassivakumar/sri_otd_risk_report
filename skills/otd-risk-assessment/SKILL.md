---
name: otd-risk-assessment
description: Governs evidence interpretation for operation- and work-order-level OTD risk reports. Use when classifying, prioritizing, reviewing, or explaining schedule risk from a trusted evidence graph.
---

# OTD Risk Assessment

## Trust the calculation layer

- Accept supplied operation and work-order classifications as final.
- Never invent, estimate, recalculate, round, raise, or lower a supplied value or verdict.
- Omit failed computations and on-track work unless the report contract explicitly requests them.
- Treat the evidence graph, claim identifiers, relationship strengths, confidence, and source records as the only factual basis.

The deterministic policy remains:

- Treat `notStarted: true` and `upstreamBlocked: true` as independently decisive `at risk` flags.
- Otherwise treat `hoursShort = 0` as on track, `0 < hoursShort <= 2` as watch, and `hoursShort > 2` as at risk.
- Escalate watch to at risk when upcoming unavailability is positive.
- Do not escalate on-track work solely for upcoming unavailability.

## Interpret relationship strength

- Treat `direct` evidence as recorded against the operation or run.
- Treat `derived` evidence as a trusted deterministic calculation.
- Describe `inferred` evidence cautiously with wording such as `appears`, `is exposed`, or `is planned to overlap`.
- Treat `correlated` evidence only as a warning signal. Never state that it caused the delay.
- Call an operation a driving or controlling step only when the supplied work-order impact identifies it.
- Distinguish operation lateness from work-order lateness. Never assume all local delay reaches the final commitment.

## Prioritize supervisor value

Rank candidate claims by:

1. commitment and work-order effect;
2. current urgency;
3. measured contribution;
4. evidence strength;
5. distinctiveness from other claims.

Prefer the strongest explanation of what is wrong, why it matters now, and what work is affected. Avoid double-counting the same lost time as downtime, slow pace, and capacity loss unless the supplied loss attribution separates those categories.

## Preserve confidence

- Use the supplied confidence level.
- Explain the actual evidence limitations instead of repeating a fixed confidence sentence.
- Treat missing quantity, missing start time, estimated cycle time, stale evidence, weak history, or inferred relationships as confidence limits only when supplied.

The `prepareOtdEvidenceGraph` tool performs database retrieval, calculations, classification, relationship building, and claim construction once for the complete batch. Do not rerun those calculations in the model.
