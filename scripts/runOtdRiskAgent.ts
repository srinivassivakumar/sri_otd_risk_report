import { parseEnv } from "./parseEnv.js";

export interface OtdRiskAgentOptions {
	organizationId: number;
	outputPath: string;
}

export type OtdRuntimeEnvironment = "live" | "test";

function readOption(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	if (index === -1) return undefined;
	const value = args[index + 1];
	if (!value || value.startsWith("--")) {
		throw new Error(`${name} requires a value.`);
	}
	return value;
}

export function parseOtdRuntimeEnvironment(
	args: string[],
	environment: Record<string, string | undefined>,
): OtdRuntimeEnvironment {
	const value = readOption(args, "--environment") ?? environment.OTD_ENV ?? "live";
	if (value !== "live" && value !== "test") {
		throw new Error('OTD environment must be either "live" or "test".');
	}
	return value;
}

async function loadRuntimeEnvironment(
	runtimeEnvironment: OtdRuntimeEnvironment,
	baseEnvironment: Record<string, string | undefined>,
): Promise<Record<string, string | undefined>> {
	if (runtimeEnvironment === "live") {
		return { ...baseEnvironment, OTD_ENV: runtimeEnvironment };
	}

	const testEnvironment = parseEnv(await Bun.file(`${import.meta.dir}/../.env.test`).text());
	const testOpenRouterKey = testEnvironment.OPENROUTER_API_KEY;
	return {
		...baseEnvironment,
		...testEnvironment,
		OTD_ENV: runtimeEnvironment,
		OPENROUTER_API_KEY:
			testOpenRouterKey && testOpenRouterKey !== "test"
				? testOpenRouterKey
				: baseEnvironment.OPENROUTER_API_KEY,
		OPENROUTER_MODEL: testEnvironment.OPENROUTER_MODEL ?? baseEnvironment.OPENROUTER_MODEL,
	};
}

export function parseOtdRiskAgentOptions(
	args: string[],
	environment: Record<string, string | undefined>,
): OtdRiskAgentOptions {
	const organizationIdText =
		readOption(args, "--organization-id") ?? environment.OTD_ORGANIZATION_ID;
	const organizationId = Number(organizationIdText);
	if (!Number.isInteger(organizationId) || organizationId < 1) {
		throw new Error(
			"Provide a positive organization ID with --organization-id or OTD_ORGANIZATION_ID.",
		);
	}

	return {
		organizationId,
		outputPath:
			readOption(args, "--output") ??
			environment.OTD_OUTPUT_PATH ??
			`output/otd-risk-org-${organizationId}.html`,
	};
}

export function validateStandaloneEnvironment(
	environment: Record<string, string | undefined>,
	requireOpenRouter = false,
): void {
	const required = ["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE", "OPENROUTER_API_KEY"];
	if (!requireOpenRouter) required.pop();
	const missing = required.filter((name) => !environment[name]?.trim());
	if (missing.length > 0) {
		throw new Error(
			`Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and configure it.`,
		);
	}
}

export function buildFlueCommand(options: OtdRiskAgentOptions): string[] {
	return [
		"node",
		"node_modules/.bin/flue",
		"run",
		"otdRiskReportAgent",
		"--target",
		"node",
		"--input",
		JSON.stringify(options),
	];
}

async function runDeterministicReport(
	options: OtdRiskAgentOptions,
	mode: "deterministic" | "fallback" = "deterministic",
	configuredModel?: string,
): Promise<number> {
	const [{ generateOrganizationRiskReport, OTD_EVIDENCE_COMPONENTS }, { endDb }] =
		await Promise.all([import("../tools/generateOtdRiskReport.js"), import("../db/client.js")]);
	try {
		const result = await generateOrganizationRiskReport({
			...options,
			metadata: {
				executionMode: mode,
				model:
					mode === "fallback" && configuredModel
						? `${configuredModel} (LLM failed; deterministic fallback used)`
						: "Not used (deterministic mode)",
				toolsUsed: ["generateOtdRiskReport"],
				evidenceComponentsUsed: [...OTD_EVIDENCE_COMPONENTS],
				modelRuntime: "Not used (deterministic calculation pipeline)",
				skillsUsed: [],
			},
		});
		console.log(
			[
				"OTD risk report complete.",
				`HTML: ${result.outputPath}`,
				`Open: ${result.openOperations}; flagged: ${result.flaggedOperations}; at risk: ${result.atRisk}; watch: ${result.watch}; failed: ${result.failedOperations}`,
			].join("\n"),
		);
		return 0;
	} finally {
		await endDb();
	}
}

async function verifyAndPrintLiveSource(organizationId: number): Promise<void> {
	const [{ verifyLiveDataSource }, { endDb }] = await Promise.all([
		import("../tools/verifyDataSource.js"),
		import("../db/client.js"),
	]);
	try {
		const source = await verifyLiveDataSource(organizationId);
		console.log(
			[
				`Database host: ${source.configuredHost}`,
				`Database: ${source.database}`,
				`Database user: ${source.user}`,
				`Organization: ${source.organizationId} — ${source.organizationName}`,
				`Database mode: ${source.isolationLevel}, ${source.readOnly ? "read only" : "write enabled"}`,
				`Preflight snapshot time: ${source.snapshotTime}`,
			].join("\n"),
		);
	} finally {
		await endDb();
	}
}

export async function runOtdRiskAgent(
	args = process.argv.slice(2),
	environment: Record<string, string | undefined> = process.env,
): Promise<number> {
	const runtimeEnvironment = parseOtdRuntimeEnvironment(args, environment);
	const selectedEnvironment = await loadRuntimeEnvironment(runtimeEnvironment, environment);
	const effectiveEnvironment = {
		...selectedEnvironment,
		OPENROUTER_MODEL: selectedEnvironment.OPENROUTER_MODEL ?? "openrouter/openai/gpt-oss-20b:free",
	};
	for (const [name, value] of Object.entries(effectiveEnvironment)) {
		if (value !== undefined) process.env[name] = value;
	}
	const options = parseOtdRiskAgentOptions(args, effectiveEnvironment);
	const withLlm = args.includes("--with-llm");
	validateStandaloneEnvironment(effectiveEnvironment, withLlm);

	console.log(
		`Starting OTD risk agent for organization ${options.organizationId}; environment: ${runtimeEnvironment}; report: ${options.outputPath}`,
	);
	console.log(
		withLlm
			? `OpenRouter model/router: ${effectiveEnvironment.OPENROUTER_MODEL}`
			: "OpenRouter model/router: none (deterministic direct mode)",
	);
	await verifyAndPrintLiveSource(options.organizationId);
	if (!withLlm) {
		return runDeterministicReport(options);
	}

	const child = Bun.spawn(buildFlueCommand(options), {
		cwd: `${import.meta.dir}/..`,
		env: effectiveEnvironment,
		stdout: "inherit",
		stderr: "inherit",
	});

	const exitCode = await child.exited;
	if (exitCode !== 0 && !args.includes("--strict-llm")) {
		console.warn(
			"OpenRouter workflow failed. Falling back to the deterministic report pipeline so HTML generation can complete.",
		);
		console.warn(
			"LLM skills used: none (provider unavailable). Policy implementations used: otd-risk-assessment, otd-risk-narrative.",
		);
		return runDeterministicReport(options, "fallback", effectiveEnvironment.OPENROUTER_MODEL);
	}
	if (exitCode === 0) {
		console.log(`HTML report: ${options.outputPath}`);
		console.log(`View it with: bun run serve:otd-risk --organization-id ${options.organizationId}`);
		console.log("The temporary Flue server URL is an internal API, not the HTML report.");
	}
	return exitCode;
}

if (import.meta.main) {
	process.exit(await runOtdRiskAgent());
}
