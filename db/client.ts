import type { SQL } from "bun";
import { env } from "../env.js";

function buildUrl(): string {
	return `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE}`;
}

let _db: SQL | null = null;

export type SqlClient = SQL;

export function getDb(): SQL {
	if (!_db) {
		_db = new Bun.SQL(buildUrl());
	}
	return _db;
}

export function getClient(): SqlClient {
	return getDb();
}

if (import.meta.main) {
	const db = getDb();
	const rows = await db`SELECT 1 as one`;
	console.log(`Smoke OK: SELECT 1 = ${rows[0]?.one}`);
}
