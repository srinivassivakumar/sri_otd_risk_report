process.env.PGHOST='db.mexotech.app';
process.env.PGPORT='5432';
process.env.PGUSER='mzagent_ro';
process.env.PGPASSWORD='K7#mP9x!Q2vR';
process.env.PGDATABASE='machinezen';
process.env.PGSSLMODE='disable';
process.env.OPENROUTER_API_KEY='sk-fake';
process.env.OPENROUTER_MODEL='gpt-4';

import { runCycleProfile } from '../tools/runCycleProfile.ts';

const result = await runCycleProfile.run({ input: { organizationId: 3, scheduledOperationId: 1061 } });

await Bun.write("./scripts/runCycleProfileOutput.json", JSON.stringify(result, null, 2));

console.log(`Wrote ${result.history.runs.reduce((sum, r) => sum + r.cycleTimesSec.length, 0)} pieces across ${result.history.runs.length} runs to scripts/runCycleProfileOutput.json`);
