import { parseEnv } from "./parseEnv.js";

const live = parseEnv(await Bun.file(".env").text());
const test = parseEnv(await Bun.file(".env.test").text());

const child = Bun.spawn(
  ["bunx", "flue", "run", "otdRiskAgent", "--target", "node", "--input", JSON.stringify({
    message: "Assess all open operations for organizationId 1. Return the JSON array and call generateOtdRiskHtml.",
  })],
  {
    cwd: `${import.meta.dir}/..`,
    env: {
      ...process.env,
      ...test,
      OPENROUTER_API_KEY: live.OPENROUTER_API_KEY ?? "",
      OPENROUTER_MODEL: "openrouter/openrouter/free",
    },
    stdout: "inherit",
    stderr: "inherit",
  },
);

process.exit(await child.exited);
