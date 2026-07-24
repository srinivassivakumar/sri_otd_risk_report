import { endDb } from "../db/client.js";
import { verifyCyientWebParityValues } from "../tools/verifyCyientWebParity.js";

function option(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index < 0 ? undefined : process.argv[index + 1];
}

const organizationId = Number(option("--organization-id") ?? "3");
const scheduledOperationIds = (option("--scheduled-operation-ids") ?? "")
	.split(",")
	.map(Number)
	.filter(Number.isInteger);
if (!Number.isInteger(organizationId) || organizationId < 1 || scheduledOperationIds.length === 0) {
	throw new Error(
		"Usage: bun scripts/verifyCyientWebParity.ts --organization-id 3 --scheduled-operation-ids 1281,1327",
	);
}
try {
	const result = await verifyCyientWebParityValues({ organizationId, scheduledOperationIds });
	console.log(JSON.stringify(result, null, 2));
	if (!result.allMatch) process.exitCode = 1;
} finally {
	await endDb();
}
