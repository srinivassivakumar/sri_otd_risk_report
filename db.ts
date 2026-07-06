import { SQL } from "bun";

let _sql: SQL | null = null;

export function getSql(): SQL {
	if (!_sql) {
		const url = process.env.DATABASE_URL;
		if (!url) {
			throw new Error("DATABASE_URL environment variable is not set");
		}
		_sql = new SQL(url);
	}
	return _sql;
}
