---
name: otd-risk-assessment
description: Applies the OTD operation-risk classification policy and verifies that report verdicts are evidence-based.
---

# OTD Risk Assessment

Use this skill whenever generating or reviewing an OTD risk report.

## Policy

1. Use only computed feature values. Never invent, estimate, recalculate, or silently round evidence.
2. Treat `notStarted: true` and `upstreamBlocked: true` as independently decisive **at risk** flags.
3. Otherwise classify `hoursShort` as:
   - exactly `0`: **on track**;
   - greater than `0` and at most `2`: **watch**;
   - greater than `2`: **at risk**.
4. Escalate a watch-level positive shortfall to **at risk** when `upcomingUnavailabilityHours` is also positive.
5. Do not escalate an otherwise on-track operation solely for upcoming unavailability because capacity already accounts for it.
6. Rank decisive flags first, combined shortfall and unavailability second, and shortfall-only risks last. Within a group, rank larger supplied shortfalls first.
7. Preserve the verdict when `cycleTimeSource` is `estimated`, but explicitly lower confidence.
8. Omit on-track operations. Never invent a result for an operation whose feature computation failed.

## Optimized agent workflow

The `prepareOtdRiskReport` tool implements classification deterministically for the complete batch. The trusted workflow invokes this skill first, prepares evidence once, asks the selected model only for narratives, and renders with `generateOtdRiskHtml`. Do not reload operations, recompute features, or reassess classifications in the model.

The trusted workflow loads this policy directly into each single-operation narrative session. Do not spend a separate model call merely confirming that the policy is loaded. Detailed assessments remain in the generated HTML and are intentionally omitted from model context.
