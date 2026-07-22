import { runCycleProfile } from '../tools/runCycleProfile.ts';

const result = await runCycleProfile.run({ input: { organizationId: 3, scheduledOperationId: 1061 } });

await Bun.write("./scripts/runCycleProfileOutput.json", JSON.stringify(result, null, 2));

console.log(`Wrote ${result.history.runs.reduce((sum, r) => sum + r.cycleTimesSec.length, 0)} pieces across ${result.history.runs.length} runs to scripts/runCycleProfileOutput.json`);
