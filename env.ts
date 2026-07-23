import * as v from "valibot";

export const env = v.parse(
	v.object({
		PGHOST: v.pipe(v.string(), v.minLength(1)),
		PGPORT: v.pipe(v.string(), v.minLength(1)),
		PGUSER: v.pipe(v.string(), v.minLength(1)),
		PGPASSWORD: v.pipe(v.string(), v.minLength(1)),
		PGDATABASE: v.pipe(v.string(), v.minLength(1)),
		PGSSLMODE: v.optional(v.string(), "disable"),
		ALLOW_RISK_DRIVER_SEED: v.optional(v.string(), "false"),
		OPENROUTER_API_KEY: v.optional(v.string(), ""),
		OPENROUTER_MODEL: v.optional(
			v.pipe(v.string(), v.minLength(1)),
			"openrouter/openai/gpt-oss-20b:free",
		),
	}),
	process.env,
);
