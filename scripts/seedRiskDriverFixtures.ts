import { getDb } from "../db/client.js";
import { env } from "../env.js";
import { seedRiskDriverFixtures } from "../tools/fixtures/seedRiskDriverFixtures.js";

const allowedDatabases = new Set(["ultron_test", "ultron_staging", "ultron_local", "ultron_dev"]);

const dbName = env.PGDATABASE.toLowerCase();

if (!allowedDatabases.has(dbName) && env.ALLOW_RISK_DRIVER_SEED !== "true") {
	throw new Error(
		`Refusing to seed risk driver fixtures into ${env.PGDATABASE}. ` +
			`Add it to the allowlist or set ALLOW_RISK_DRIVER_SEED=true to override.`,
	);
}

const db = getDb();

const [readOnlyRow] = await db`SHOW default_transaction_read_only`;
if (readOnlyRow?.default_transaction_read_only === "on") {
	throw new Error("Refusing to seed risk driver fixtures: connection is read-only");
}

const ids = await seedRiskDriverFixtures(db);

console.log("Risk driver fixtures seeded successfully.");
console.log(`Organization id: ${ids.organizationId}`);
console.log(
	`Operations: behindPace=${ids.behindPaceOperationId}, unavailability=${ids.unavailabilityOperationId}, upstreamOp10=${ids.upstreamOperation10Id}, upstreamOp20=${ids.upstreamOperation20Id}, healthy=${ids.healthyOperationId}`,
);
await db.end();
