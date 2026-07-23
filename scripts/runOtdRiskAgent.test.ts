import { expect, test } from "bun:test";
import {
	buildFlueCommand,
	parseOtdRiskAgentOptions,
	parseOtdRuntimeEnvironment,
	validateStandaloneEnvironment,
} from "./runOtdRiskAgent.js";

test("selects the OTD runtime environment from CLI, env, or the live default", () => {
	expect(parseOtdRuntimeEnvironment(["--environment", "test"], { OTD_ENV: "live" })).toBe("test");
	expect(parseOtdRuntimeEnvironment([], { OTD_ENV: "test" })).toBe("test");
	expect(parseOtdRuntimeEnvironment([], {})).toBe("live");
	expect(() => parseOtdRuntimeEnvironment(["--environment", "staging"], {})).toThrow(
		'OTD environment must be either "live" or "test"',
	);
});

test("parses organization and output from command-line options", () => {
	expect(
		parseOtdRiskAgentOptions(["--organization-id", "3", "--output", "output/custom.html"], {}),
	).toEqual({
		organizationId: 3,
		outputPath: "output/custom.html",
	});
});

test("uses environment options and the organization-specific default output", () => {
	expect(parseOtdRiskAgentOptions([], { OTD_ORGANIZATION_ID: "3" })).toEqual({
		organizationId: 3,
		outputPath: "output/otd-risk-org-3.html",
	});

	expect(
		parseOtdRiskAgentOptions([], {
			OTD_ORGANIZATION_ID: "3",
			OTD_OUTPUT_PATH: "output/from-env.html",
		}),
	).toEqual({
		organizationId: 3,
		outputPath: "output/from-env.html",
	});
});

test("rejects a missing or invalid organization", () => {
	expect(() => parseOtdRiskAgentOptions([], {})).toThrow("Provide a positive organization ID");
	expect(() => parseOtdRiskAgentOptions(["--organization-id", "0"], {})).toThrow(
		"Provide a positive organization ID",
	);
});

test("standalone mode only requires database credentials", () => {
	expect(() =>
		validateStandaloneEnvironment({
			PGHOST: "db.example.com",
			PGPORT: "5432",
		}),
	).toThrow("Missing required environment variables: PGUSER, PGPASSWORD, PGDATABASE");
});

test("LLM mode additionally requires an OpenRouter key", () => {
	expect(() =>
		validateStandaloneEnvironment(
			{
				PGHOST: "db.example.com",
				PGPORT: "5432",
				PGUSER: "reader",
				PGPASSWORD: "secret",
				PGDATABASE: "machinezen",
			},
			true,
		),
	).toThrow("Missing required environment variables: OPENROUTER_API_KEY");
});

test("builds the Flue invocation with structured agent input", () => {
	expect(
		buildFlueCommand({
			organizationId: 3,
			outputPath: "output/otd-risk-org-3.html",
		}),
	).toEqual([
		"node",
		"node_modules/.bin/flue",
		"run",
		"otdRiskReportAgent",
		"--target",
		"node",
		"--input",
		'{"organizationId":3,"outputPath":"output/otd-risk-org-3.html"}',
	]);
});
