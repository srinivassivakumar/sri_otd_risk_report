---
name: otd-risk-narrative
description: Applies concise, evidence-based narrative rules to flagged OTD operations and verifies generated explanations.
---

# OTD Risk Narrative

Use this skill whenever generating or reviewing explanations in an OTD risk report.

## Narrative rules

1. Write narratives only for **watch** or **at risk** operations.
2. Use one to three complete sentences that a supervisor can scan quickly.
3. Lead with the primary driver and copy every numeric value exactly from computed features.
4. When both upcoming unavailability and shortfall are positive, lead with unavailability and put the shortfall second.
5. Mention at most one secondary contributing factor. Prefer positive upcoming unavailability, then a positive shortfall, then estimated-cycle-time confidence.
6. For estimated cycle time, when confidence is relevant and fits the three-sentence limit, end with: "Confidence is lower because the cycle time is estimated rather than observed."
7. For a not-started operation, state only that it has not started after its planned start. Do not speculate about causes.
8. Describe detection only. Never recommend a fix, intervention, or reschedule.

## Optimized agent workflow

The trusted workflow computes features and classifications deterministically with `prepareOtdRiskReport`, then supplies exactly one flagged operation to the selected model per narrative call. Return only the explanation text; TypeScript retains and attaches the known operation ID. The workflow validates sentence counts, numeric evidence, and non-intervention language before `generateOtdRiskHtml`; invalid or missing explanations fall back individually to deterministic wording. Never recompute features or alter classifications.

The trusted workflow loads this policy directly into each single-operation narrative session. Do not spend a separate model call merely confirming that the policy is loaded. The workflow provides that operation's evidence in the same prompt.
