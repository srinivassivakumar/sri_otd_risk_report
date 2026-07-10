import { getDb } from "../db/client.js";
import { env } from "../env.js";
import { seedOtd19RiskDriverFixtures } from "../tools/fixtures/seed-otd19.js";

const forbiddenDatabases = new Set(["ultron", "ultron_prod", "production", "prod"]);

if (forbiddenDatabases.has(env.PGDATABASE.toLowerCase())) {
	throw new Error(`Refusing to seed OTD-19 fixtures into ${env.PGDATABASE}`);
}

const db = getDb();
const ids = await seedOtd19RiskDriverFixtures(db);

console.log("OTD-19 risk driver fixtures seeded successfully.");
console.log(`Organization id: ${ids.organizationId}`);
console.log(
	`Operations: behindPace=${ids.behindPaceOperationId}, unavailability=${ids.unavailabilityOperationId}, upstreamOp10=${ids.upstreamOperation10Id}, upstreamOp20=${ids.upstreamOperation20Id}, healthy=${ids.healthyOperationId}`,
);
