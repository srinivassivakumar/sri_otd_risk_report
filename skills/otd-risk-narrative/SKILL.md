---
name: otd-risk-narrative
description: Writes dynamic, evidence-based work-order and operation OTD explanations in clear shop-floor language. Use when turning a trusted OTD evidence graph into supervisor-facing narratives.
---

# OTD Risk Narrative

## Write the operational story

- Write only for supplied watch or at-risk work orders and operations.
- Start with what is in danger and why it matters now.
- Identify the supplied driving operation when one exists.
- Explain the strongest measured contributor.
- Add the most important affected routing, machine, or commitment relationship.
- Add historical or trend evidence only when it materially changes the conclusion.
- End with the supplied confidence and its important limitation.

Use one connected paragraph of normally three to six short sentences. Build it
around the supplied primary risk nature and non-obvious supervisor finding,
then explain the strongest evidence, one distinct consequence when useful, and
the supplied claim-specific uncertainty.

Do not force every slot. Omit missing, weak, repetitive, or irrelevant evidence.
Never add generic unknown-cause wording merely to fill the paragraph. Treat the
benchmark as a standard of depth and clarity, never as fixed wording.

Keep the paragraph decision-dense:

- use no more than four decision-relevant metrics;
- use up to two complementary insights only when one explains the problem and the other explains its operational consequence;
- use the shop-floor operation number, not an internal scheduled-operation ID;
- use supervisor-ready dates with an explicit timezone, never raw ISO timestamps;
- leave quantities, rates, formulas, sample sizes, and intermediate values in hover proof unless they materially change the decision;
- do not repeat the work-order story inside every operation card.

## Select evidence dynamically

- Select only supplied candidate claims.
- Prefer direct and derived claims over inferred or correlated claims.
- Include multiple factors only when they are material and distinct.
- Mention machine contention only when supplied overlap evidence creates useful schedule context.
- Mention historical performance only when the supplied cohort passed its validity rules.
- Describe inferred routing as exposure or apparent waiting, not as a proven direct dependency.
- Describe a correlated machine signal as a possible contributor or warning signal, never as a proven cause.
- Use `longer` or `shorter` for cycle-duration comparisons. Use `slower`, `faster`, or `below pace` only for production-rate comparisons.
- Say `estimated` in the visible sentence whenever remaining duration uses planned rather than observed cycle time.
- When confidence differs by claim, state the important contrast, for example measured-slowdown confidence versus complete-routing-projection confidence.
- For not-started work, state the missed start condition and only those causes or effects separately supported by claims.

## Preserve factual integrity

- Copy every presentation-ready number, unit, operation, work order, machine, date, classification, and confidence level exactly as supplied in the approved supervisor brief.
- Never create a missing value or relationship.
- Never recompute supplied evidence.
- Never convert an indicator into a cause.
- Never describe a later operation as blocked when its dependency is inferred only from operation number.
- Never translate `NO LOAD` into a material shortage, `WTG FOR TOOLS` into a tool failure, or a stopped machine state into a failure mode.
- Never assign operator blame, an exact shift, a rework defect, or a maintenance cause without a supplied proven relationship.
- If you mention a low-confidence causal possibility, preserve the supplied reason and missing relationship; never weaken the limitation.
- Never recommend an intervention unless a separate validated recovery scenario supplies the action, constraints, and expected effect.
- Return only the connected supervisor paragraph. Do not return headings, JSON, proof sections, analysis, or commentary.

The workflow supplies one curated supervisor brief per model call. TypeScript validates the response and renders metric hover proof as `Why`, `Calculation`, `Inputs used`, and `Source records`. It renders entity hover proof as `What it is / does`, `Why it matters here`, `Current state`, and `Source records`. Both kinds may also include evidence level, claim-specific confidence, proven facts, inferred facts, unsupported conclusions, limitation reasons, missing relationships, data-quality issues, and reconciliation warnings. Invalid narratives fall back at the work-order level.
