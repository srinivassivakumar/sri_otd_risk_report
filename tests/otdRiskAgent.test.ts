import { expect, test } from "bun:test";
import { normalizeModelExplanation } from "../workflows/otdRiskReportAgent.js";

test("normalizes a single plain-text model explanation without JSON", () => {
	expect(normalizeModelExplanation("Explanation: The upstream chain is blocked")).toBe(
		"The upstream chain is blocked.",
	);
	expect(normalizeModelExplanation('"The operation has not started."')).toBe(
		"The operation has not started.",
	);
	expect(normalizeModelExplanation("```text\nThe operation is 9 hours short.\n```")).toBe(
		"The operation is 9 hours short.",
	);
	expect(normalizeModelExplanation("   ")).toBe("");
});

test("wires the work-order evidence agent with its tool and domain skills", async () => {
	const projectRoot = `${import.meta.dir}/..`;
	const agentSource = await Bun.file(`${projectRoot}/agents/otdRiskAgent.ts`).text();
	const assessmentSkill = await Bun.file(
		`${projectRoot}/skills/otd-risk-assessment/SKILL.md`,
	).text();
	const narrativeSkill = await Bun.file(`${projectRoot}/skills/otd-risk-narrative/SKILL.md`).text();
	const workflowSource = await Bun.file(`${projectRoot}/workflows/otdRiskReportAgent.ts`).text();
	const runtimePolicies = await Bun.file(`${projectRoot}/skills/otdRiskPolicies.ts`).text();
	const openRouterSource = await Bun.file(`${projectRoot}/openRouter.ts`).text();

	expect(agentSource).toContain("skills: [otdRiskAssessment, otdRiskNarrative]");
	expect(agentSource).toContain("tools: [generateOtdRiskReport]");
	expect(agentSource).toContain("invoke the otd-risk-assessment skill");
	expect(agentSource).toContain("invoke the otd-risk-narrative skill");
	expect(agentSource).toContain("generateOtdRiskReport exactly once");
	expect(agentSource).toContain("optimized batch computation");
	expect(assessmentSkill).toContain("name: otd-risk-assessment");
	expect(narrativeSkill).toContain("name: otd-risk-narrative");
	expect(workflowSource).toContain("OTD_RISK_ASSESSMENT_POLICY");
	expect(workflowSource).toContain("OTD_RISK_NARRATIVE_POLICY");
	expect(runtimePolicies).toContain("notStarted=true");
	expect(runtimePolicies).toContain("Never recommend an intervention");
	expect(workflowSource).toContain("prepareOtdRiskReport.run");
	expect(workflowSource).toContain("session.prompt(");
	expect(workflowSource).toContain("normalizeModelExplanation(response.text)");
	expect(workflowSource).toContain("workOrderRef: evidence.workOrderRef");
	expect(workflowSource).toContain(
		"Return only one connected plain-text paragraph, normally three to six concise complete sentences",
	);
	expect(workflowSource).toContain(
		"const { whyNow: _whyNow, ...promptEvidence } = evidence.narrativeBrief",
	);
	expect(workflowSource).toContain("Do not expose internal scheduled-operation IDs");
	expect(workflowSource).toContain("evidenceComponentsUsed");
	expect(workflowSource).not.toContain("parseNarrativeBatchResponse");
	expect(workflowSource).not.toContain("narrativeBatchSchema");
	expect(workflowSource).toMatch(/harness\.session\(`work-order-\$\{evidence\.workOrderRef\}`\)/);
	expect(workflowSource).toContain('thinkingLevel: "minimal"');
	expect(workflowSource).toContain("generateOtdRiskHtml.run");
	expect(workflowSource).toContain("model: env.OPENROUTER_MODEL");
	expect(workflowSource).toContain("configureOpenRouter()");
	expect(openRouterSource).toContain("OTD_OPENROUTER_MAX_TOKENS = 1536");
	expect(openRouterSource).toContain('registerProvider("openrouter"');
	expect(workflowSource.indexOf("prepareOtdRiskReport.run")).toBeLessThan(
		workflowSource.indexOf("session.prompt("),
	);
	expect(workflowSource.indexOf("session.prompt(")).toBeLessThan(
		workflowSource.indexOf("generateOtdRiskHtml.run"),
	);
});
