import type { SQL } from "bun";

function buildUrl(): string {
	const url = process.env.DATABASE_URL;
	if (url) return url;

	const host = process.env.PGHOST ?? "localhost";
	const port = process.env.PGPORT ?? "5432";
	const user = process.env.PGUSER ?? "postgres";
	const password = process.env.PGPASSWORD ?? "";
	const database = process.env.PGDATABASE ?? "postgres";
	const sslmode = process.env.PGSSLMODE ?? "disable";

	return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}?sslmode=${sslmode}`;
}

let _db: SQL | null = null;

export function getDb(): SQL {
	if (!_db) {
		_db = new Bun.SQL(buildUrl());
	}
	return _db;
}

if (import.meta.main) {
	const db = getDb();
	const rows = await db`SELECT 1 as one`;
	console.log(`Smoke OK: SELECT 1 = ${rows[0]?.one}`);
}
