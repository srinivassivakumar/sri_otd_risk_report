import { expect, test } from "bun:test";
import {
	assertModelRequestIsAffordable,
	buildReportAgentCommand,
	formatAgentFailure,
	isAgentCompatibleModel,
	normalizeOpenRouterModel,
	renderModelSelectorPage,
} from "./serveOtdRiskReport.js";

test("explains upstream free-model throttling without calling it a credit failure", () => {
	const message = formatAgentFailure(
		1,
		"429: google/gemma:free is temporarily rate-limited upstream.",
	);
	expect(message).toContain("temporarily rate-limited by its upstream provider");
	expect(message).toContain("Free Models Router");
	expect(message).not.toContain("currently available OpenRouter credits");
});

test("rejects paid models before launch when OpenRouter credits are insufficient", () => {
	const paidModel = {
		id: "anthropic/example",
		name: "Paid example",
		supportedParameters: ["tools", "response_format"],
		pricing: { prompt: "0.000005", completion: "0.000025" },
	};
	expect(() =>
		assertModelRequestIsAffordable(paidModel, {
			creditRemaining: 0.01,
			dailyKeyLimitRemaining: 1,
		}),
	).toThrow("Insufficient OpenRouter balance");
	expect(() =>
		assertModelRequestIsAffordable(
			{ ...paidModel, pricing: { prompt: "0", completion: "0" } },
			{ creditRemaining: 0, dailyKeyLimitRemaining: 0 },
		),
	).not.toThrow();
});

test("only offers models that support agent tools and structured responses", () => {
	expect(
		isAgentCompatibleModel({ supported_parameters: ["tools", "response_format", "max_tokens"] }),
	).toBe(true);
	expect(
		isAgentCompatibleModel({ supported_parameters: ["max_tokens", "temperature", "top_p"] }),
	).toBe(false);
});

test("builds an LLM-backed report command before serving", () => {
	expect(buildReportAgentCommand(3, "/tmp/otd-risk-org-3.html", [])).toEqual([
		"bun",
		"run",
		"run:otd-risk:agent",
		"--organization-id",
		"3",
		"--output",
		"/tmp/otd-risk-org-3.html",
		"--with-llm",
		"--environment",
		"live",
	]);
});

test("normalizes an OpenRouter model specifier", () => {
	expect(normalizeOpenRouterModel("deepseek/deepseek-v4-pro")).toBe(
		"openrouter/deepseek/deepseek-v4-pro",
	);
	expect(normalizeOpenRouterModel("openrouter/anthropic/claude-haiku-4.5")).toBe(
		"openrouter/anthropic/claude-haiku-4.5",
	);
});

test("renders a model selector without embedding the API key", () => {
	const html = renderModelSelectorPage(
		3,
		"otd-risk-org-3.html",
		"openrouter/deepseek/deepseek-v4-pro",
	);
	expect(html).toContain("Select an available model");
	expect(html).toContain("/api/models");
	expect(html).toContain("/api/generate");
	expect(html).toContain("Unavailable: insufficient credits");
	expect(html).toContain("Models that cannot afford one request are disabled");
	expect(html).toContain("Print / Save PDF");
	expect(html).toContain("frame.contentWindow.print()");
	expect(html).toContain("deepseek/deepseek-v4-pro");
	expect(html).not.toContain("OPENROUTER_API_KEY");
});

test("passes test environment and strict LLM mode through to the agent", () => {
	expect(
		buildReportAgentCommand(3, "/tmp/report.html", ["--environment", "test", "--strict-llm"]),
	).toEqual([
		"bun",
		"run",
		"run:otd-risk:agent",
		"--organization-id",
		"3",
		"--output",
		"/tmp/report.html",
		"--with-llm",
		"--environment",
		"test",
		"--strict-llm",
	]);
});
