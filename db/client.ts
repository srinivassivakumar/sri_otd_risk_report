import postgres from "postgres";
import { env } from "../env.js";

function buildUrl(): string {
	return `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE}`;
}

export type DbClient = postgres.Sql<Record<string, unknown>>;

let _db: DbClient | null = null;

export function getDb(): DbClient {
	if (!_db) {
		_db = postgres(buildUrl(), { transform: { undefined: null } }) as DbClient;
	}
	return _db;
}

if (import.meta.main) {
	const db = getDb();
	try {
		const rows = await db`SELECT 1 as one`;
		console.log(`Smoke OK: SELECT 1 = ${rows[0]?.one}`);
	} finally {
		await db.end();
	}
}
