# Cycle Data Quality Work Split

## Purpose

This document splits the cycle data-quality work so two developers, or multiple agents, can work in parallel without blocking each other unnecessarily.

The core rule is:

> Build deterministic analysis first, then agent interpretation and narrative on top of stable structured outputs.

## High-Level Execution Order

1. Define the data-quality issue model.
2. Reconstruct cycle boundaries using spindle-state telemetry.
3. Classify cycles and separate burden categories.
4. Build historical baselines and confidence scoring.
5. Add planning realism and active finish-time prediction.
6. Integrate structured findings into agent-facing explanations.
7. Validate with unit tests, DB-backed examples, and human-auditable traces.

## Recommended Parallel Ownership

### Developer / Agent A: Deterministic Analysis Layer

Owns the factual computation layer.

Responsibilities:

- define structured issue codes
- define evidence payloads for each issue
- infer cycle start from raw `metrics.spindle_state`
- compute cycle duration from accepted boundaries
- classify short cycles, warmup/setup candidates, rework burden, and invalid cycles
- compute usable STANDARD cycle evidence
- compute historical baseline inputs
- compute planning realism and active finish prediction inputs
- expose fallback source and confidence-impact metadata

### Developer / Agent B: Validation and Agent Interpretation Layer

Owns validation, reviewability, and business-facing interpretation.

Responsibilities:

- select representative real production runs for audit
- create expected human-auditable notes for cycle-start inference
- define business-facing explanations for issue categories
- define confidence label behavior
- review false-positive risk
- update skill/narrative behavior once structured outputs stabilize
- build regression checklist
- validate outputs against real DB examples

## Phase Breakdown

| Phase | Work Item | Owner A | Owner B | Dependency |
|---|---|---|---|---|
| 1 | Issue model | Define issue codes, severity, confidence impact, evidence shape | Review issue names and business meaning | None |
| 2 | Cycle boundary reconstruction | Implement spindle-state start inference and fallback metadata | Build real-run audit cases for expected starts | Issue model |
| 3 | Cycle classification | Classify STANDARD, warmup, rework, invalid short cycles | Draft business-facing meaning of each classification | Cycle boundaries |
| 4 | Baseline and confidence | Compute defensible STANDARD cycle evidence and historical baselines | Define confidence labels and penalty review rules | Cycle classification |
| 5 | Prediction | Build planning realism and active finish prediction calculations | Review explanation requirements and fallback clarity | Baseline + confidence |
| 6 | Agent integration | Provide structured output contract | Integrate findings into agent/skill narratives | Stable structured output |
| 7 | Verification | Support testability and evidence dumps | Run DB-backed validation and human-auditable reviews | All core outputs |

## Detailed Task Order

### 1. Define Data-Quality Issue Model

Must be done first because every later layer should emit and consume the same issue codes.

Deliverables:

- issue code list
- severity definition based on analysis impact
- confidence impact model
- evidence payload shape
- business-facing meaning for each issue

Initial issue categories:

- critical cycle invalidity
- missing cycle/run association
- quantity-cycle mismatch
- short-cycle/warmup candidates
- downtime missing or ambiguous run link
- fallback telemetry usage
- limited or unstable history

Owner split:

- Owner A defines the structured schema.
- Owner B reviews whether each code can be explained clearly to supervisors/planners.

### 2. Reconstruct Cycle Boundaries

This is the most important technical foundation.

Primary rule:

> Search forward from the previous accepted cycle boundary and use the first `metrics.spindle_state = 1` event as `cycle_start`.

Deliverables:

- inferred `cycle_start`
- accepted `cycle_end`
- previous accepted boundary
- inference source
- fallback source, if used
- confidence impact from fallback or missing telemetry

Fallback priority:

1. `metrics.spindle_state = 1`
2. cutting-active or cutting counter movement
3. execution/running signal, if available
4. `availability = ACTIVE`
5. logged `sample_time - cycle_time`

Owner split:

- Owner A builds the inference logic.
- Owner B prepares audit cases showing whether the inferred starts are defensible.

### 3. Classify Cycles and Burden

This phase prevents warmup/setup/rework from polluting STANDARD production pace.

Deliverables:

- accepted STANDARD cycles
- invalid cycles
- setup/warmup candidates
- inter-cycle warmup candidates
- rework burden
- unclassified short-cycle burden

Important warmup rejection rule:

- spindle-active time must be `1 minute ± 20%`, roughly `48–72 seconds`
- and the same spindle-active time must be `< 5%` of planned cycle duration
- context is still required; duration alone is not enough

Owner split:

- Owner A implements classification rules.
- Owner B checks whether classifications create false positives on short planned operations.

### 4. Compute Historical Baseline and Confidence

This phase creates the basis for planning realism and finish prediction.

Rules:

- valid STANDARD cycles are usable evidence
- hard-invalid cycles are excluded at cycle level
- run-level issues reduce confidence rather than excluding all cycles
- 3+ comparable prior runs with defensible STANDARD cycle-duration evidence = usable history
- 5+ comparable prior runs = strong history

Deliverables:

- historical median cycle duration
- variation/spread indicators
- usable history count
- confidence score
- confidence label
- confidence explanation factors

Owner split:

- Owner A computes baseline evidence.
- Owner B reviews confidence labels and explanation clarity.

### 5. Add Planning Realism and Active Finish Prediction

Keep these outputs separate.

#### Planning realism estimate

Answers:

> What duration should we plan for this part-operation in future?

Inputs:

- historical cycle duration
- setup/warmup burden
- inter-cycle burden
- downtime burden
- rework burden
- confidence penalties

#### Active finish prediction

Answers:

> Given the current run, when is this job most likely to finish?

Fallback order:

1. current run defensible STANDARD cycle-duration evidence
2. same part-operation history
3. same part-operation on same/similar machine
4. planned cycle duration plus setup estimate
5. manual elapsed pace as weak evidence only

Owner split:

- Owner A computes estimates and fallback source.
- Owner B reviews whether explanations correctly describe why each estimate was chosen.

### 6. Integrate Agent Explanations

Do this only after structured outputs are stable.

Rules:

- default explanation should be business-facing
- issue codes should remain available for audit/debug
- avoid operator blame
- avoid generic “data quality issue”
- explain what data supports and what it does not support

Example:

> The reported output does not match the machine cycle evidence. The run shows 25 completed parts but only 19 linked standard production cycles, so cycle-based estimates should be treated with reduced confidence.

Owner split:

- Owner A provides stable structured output.
- Owner B owns skill/narrative updates.

### 7. Verification and Review

This work is not complete until cycle-start inference is human-auditable.

Required verification cases:

- normal 1:1 STANDARD cycles with clear spindle-state transitions
- first cycle after run/session start
- cycles after setup/warmup spindle activity
- cycles after REWORK events
- short cycles clustered near setup
- short planned operations where 1-minute spindle time should not be rejected
- missing spindle-state data with fallback usage
- logger delay where naive `sample_time - cycle_time` overlaps previous cycle
- quantity greater than STANDARD cycle count
- positive manual output with no linked cycle events
- downtime overlapping exactly one run
- downtime overlapping multiple runs

For each case, verify:

- inferred cycle start
- accepted cycle end
- previous accepted boundary
- classification
- issue codes
- confidence impact
- business-facing explanation

## Dependency Rules

- Do not start finish prediction until cycle-duration reconstruction is stable.
- Do not write final agent narratives until issue codes are stable.
- Do not trust historical baselines until short-cycle/warmup classification exists.
- Do not treat downtime burden as clean unless missing/ambiguous run links are accounted for.
- Do not mark the work complete until real event sequences can justify inferred cycle starts.

## Suggested First Parallel Tasks

### Owner A starts with:

1. Draft the issue-code schema and evidence payload.
2. Build spindle-state cycle-start inference.
3. Return source and fallback metadata per inferred cycle.

### Owner B starts with:

1. Select 10–20 representative production runs from the live DB.
2. Write expected audit notes for cycle starts, short cycles, quantity mismatches, and downtime overlaps.
3. Draft business-facing wording for each issue category.

Once Owner A has first-pass inference output, Owner B should validate it against the audit cases before more prediction logic is built.
