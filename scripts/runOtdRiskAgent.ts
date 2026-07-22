import { parseEnv } from "./parseEnv.js";

const live = parseEnv(await Bun.file(".env").text());
const environment = process.env.OTD_ENV === "test" ? "test" : "live";
const selected = parseEnv(await Bun.file(environment === "test" ? ".env.test" : ".env").text());
const organizationId = process.env.OTD_ORGANIZATION_ID ?? "3";

console.log(`[otd-risk] environment=${environment} organizationId=${organizationId}`);

const child = Bun.spawn(
	[
		"node",
		"node_modules/.bin/flue",
		"run",
		"otdRiskAgent",
		"--target",
		"node",
		"--input",
		JSON.stringify({
			message: `Assess all open operations for organizationId ${organizationId}. Return the JSON array and call generateOtdRiskHtml.`,
		}),
	],
	{
		cwd: `${import.meta.dir}/..`,
		env: {
			...process.env,
			...selected,
			OPENROUTER_API_KEY: selected.OPENROUTER_API_KEY ?? live.OPENROUTER_API_KEY ?? "",
			OPENROUTER_MODEL: selected.OPENROUTER_MODEL ?? live.OPENROUTER_MODEL ?? "",
		},
		stdout: "inherit",
		stderr: "inherit",
	},
);

process.exit(await child.exited);
