/**
 * Compact runtime forms of the two OTD SKILL.md policies. Keeping these as
 * ordinary strings lets the trusted workflow apply the skills in a narrative
 * prompt without asking the model to perform separate policy-loading turns.
 */
export const OTD_RISK_ASSESSMENT_POLICY = `OTD risk assessment skill policy:
- Accept supplied operation and work-order classifications, values, relationships, confidence, and claim identifiers as final. Never invent, estimate, recalculate, round, or reclassify.
- notStarted=true and upstreamBlocked=true are independently decisive at-risk flags.
- Otherwise: hoursShort=0 is on track; 0<hoursShort<=2 is watch; hoursShort>2 is at risk.
- Escalate watch to at risk when upcomingUnavailabilityHours is positive. Do not escalate on-track work solely for upcoming unavailability.
- Read relationshipStrength exactly: direct is recorded, derived is calculated, inferred requires cautious wording, and correlated never proves causation.
- Evidence levels are proven, recorded, inferred, correlated, and unavailable. Never upgrade inferred, correlated, or unavailable evidence.
- Distinguish operation delay from work-order impact. Call an operation driving or controlling only when the supplied work-order evidence does.
- Rank claims by commitment impact, urgency, measured contribution, evidence strength, and distinctiveness.
- Preserve supplied confidence and explain its actual evidence limitations.`;

export const OTD_RISK_NARRATIVE_POLICY = `OTD risk narrative skill policy:
- Write one connected shop-floor paragraph for the supplied at-risk work order.
- Use normally three to six short sentences. Lead with the supplied primary risk nature and non-obvious finding, explain its strongest evidence, add one distinct consequence when supplied, and close with claim-specific uncertainty.
- Include up to two complementary insights only when one explains the problem and the other explains what may be affected.
- Use only the curated supervisor brief. Omit weak, missing, repetitive, or irrelevant evidence; never copy a fixed benchmark template.
- Copy every presentation-ready value and label exactly. Use no more than four decision-relevant metrics.
- Use shop-floor operation numbers, not internal scheduled-operation IDs. Never expose raw ISO timestamps, formulas, remaining quantities, rates, sample sizes, or intermediate calculation values.
- Describe inferred routing or machine overlap cautiously. Never turn correlated evidence into a proven cause.
- Use longer or shorter for cycle-duration comparisons. Use slower, faster, or below pace only for production-rate comparisons.
- Say estimated whenever a remaining duration uses planned rather than observed cycle time.
- Never describe a later-numbered operation as blocked unless the brief supplies a confirmed predecessor relationship.
- Never translate NO LOAD into material shortage, WTG FOR TOOLS into tool failure, or a stopped machine state into a failure mode. Never blame an operator.
- Preserve claim-specific confidence differences, especially measured slowdown versus the complete routing projection.
- Do not add a generic unknown-cause disclaimer. Mention missing cause evidence only when the brief says it materially changes interpretation.
- If mentioning a low-confidence causal possibility, preserve the supplied limitation and missing relationship.
- Never recommend an intervention unless a separate validated recovery scenario supplies its effect.
- Return only the paragraph, without JSON, headings, proof sections, analysis, or commentary.`;
