/**
 * Compact runtime forms of the two OTD SKILL.md policies. Keeping these as
 * ordinary strings lets the trusted workflow apply the skills in a narrative
 * prompt without asking the model to perform separate policy-loading turns.
 */
export const OTD_RISK_ASSESSMENT_POLICY = `OTD risk assessment skill policy:
- Use only supplied computed feature values; never invent, estimate, recalculate, or silently round evidence.
- notStarted=true and upstreamBlocked=true are independently decisive at-risk flags.
- Otherwise: hoursShort=0 is on track; 0<hoursShort<=2 is watch; hoursShort>2 is at risk.
- Escalate watch to at risk when upcomingUnavailabilityHours is positive. Do not escalate on-track work solely for upcoming unavailability.
- Preserve verdict but lower confidence when cycleTimeSource is estimated.
- Omit on-track operations and failed feature computations. Never alter trusted classifications.`;

export const OTD_RISK_NARRATIVE_POLICY = `OTD risk narrative skill policy:
- Write one to three concise complete sentences for every supplied watch or at-risk operation.
- Lead with the primary driver and copy numeric values exactly from supplied evidence.
- When unavailability and shortfall are both positive, lead with unavailability and put shortfall second.
- Mention at most one secondary factor: unavailability, then shortfall, then estimated-cycle-time confidence.
- For a relevant estimated cycle time, say: "Confidence is lower because the cycle time is estimated rather than observed."
- For not-started work, only state that it has not started after its planned start; do not speculate.
- Describe detection only. Never recommend a fix, intervention, or reschedule.`;
