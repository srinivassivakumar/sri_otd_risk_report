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
- End with the important data limitation when it materially changes how the result should be read.

Use one connected paragraph of normally six to seven short sentences when the
approved evidence supports that depth. Use a shorter paragraph rather than inventing
or repeating information. Build it
around the supplied primary risk nature and non-obvious supervisor finding,
then explain the strongest evidence, one distinct consequence when useful, and
the supplied claim-specific uncertainty without displaying a confidence grade.

Do not force every slot. Omit missing, weak, repetitive, or irrelevant evidence.
Never add generic unknown-cause wording merely to fill the paragraph. Treat the
benchmark as a standard of depth and clarity, never as fixed wording.

Keep the paragraph decision-dense:

- use no more than four decision-relevant metrics;
- use up to two complementary insights only when one explains the problem and the other explains its operational consequence;
- use the shop-floor operation number, not an internal scheduled-operation ID;
- use supervisor-ready dates with an explicit timezone, never raw ISO timestamps;
- leave quantities, rates, formulas, sample sizes, and intermediate values in click-open proof unless they materially change the decision;
- do not repeat the work-order story inside every operation card.

## Select evidence dynamically

- Select only supplied candidate claims.
- Prefer direct and derived claims over inferred or correlated claims.
- Include multiple factors only when they are material and distinct.
- Never leave a projected-lateness number unexplained. Connect it to the strongest supported operation condition and the calculation basis.
- Make every work-order paragraph answer: what creates the schedule risk, what records support it, and what remains unproven.
- For a capacity shortfall, explain whether remaining production uses measured or planned cycle time. For upstream exposure, name the earlier open step and preserve any inferred-routing limitation.
- Use an evidence bridge such as `because`, `which means`, or `therefore`; never invent a physical cause to complete the sentence.
- When the supplied root-cause status is visible, state its specific limitation. Clearly distinguish a proven schedule reason from an unproven physical cause.
- Never say delay is inherited or transferred from a smaller-numbered operation without a confirmed predecessor relationship and supporting planned dates.
- For future operations, describe only future exposure; never call them currently blocked or delayed.
- When the work-order late-hour total is unavailable, say it was not calculated because routing and parallel-operation relationships are unconfirmed. Do not create or imply a substitute total.
- Never attribute the complete work-order delay to one operation when the supplied impact covers only part of the total.
- Mention machine contention only when supplied overlap evidence creates useful schedule context.
- Mention historical performance only when the supplied cohort passed its validity rules.
- Describe inferred routing as exposure or apparent waiting, not as a proven direct dependency.
- Describe a correlated machine signal as a possible contributor or warning signal, never as a proven cause.
- Use `longer` or `shorter` for cycle-duration comparisons. Use `slower`, `faster`, or `below pace` only for production-rate comparisons.
- Say `estimated` in the visible sentence whenever remaining duration uses planned rather than observed cycle time.
- When confidence differs by claim, state the important contrast, for example measured-slowdown confidence versus complete-routing-projection confidence.
- For not-started work, state the missed start condition and only those causes or effects separately supported by claims.
- Describe a missing actual start as `no linked production start` or `no linked production run`; never say the machine did not produce unless the supplied evidence proves inactivity.
- When unlinked machine part activity is supplied, state that the machine recorded part events but they cannot be attributed to the operation or work order.
- Use the supplied missed-start cause review to separate proven schedule conflicts from possible machine-level contributors and unsupported explanations.
- State a recorded weekly-off or holiday conflict directly. Describe unlinked downtime and stale paused runs only as items to investigate, not as proven causes.
- If the previous completed run ended before the planned start, say that a previous-job overrun is not supported.
- Never infer that no operator was available. Operator assignment does not prove attendance, and missing attendance or leave evidence cannot prove absence.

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

The workflow supplies one curated supervisor brief per model call. TypeScript validates the response and renders metric click-open proof as `Why`, `Calculation`, `Inputs used`, and `Source records`. It renders entity click-open proof as `What it is / does`, `Why it matters here`, `Current state`, and `Source records`. Both kinds may also include evidence level, claim-specific confidence, proven facts, inferred facts, unsupported conclusions, limitation reasons, missing relationships, data-quality issues, and reconciliation warnings. Invalid narratives fall back at the work-order level.
